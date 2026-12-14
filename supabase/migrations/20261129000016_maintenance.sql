alter table public.items drop constraint items_status_check;
alter table public.items add constraint items_status_check
  check (status in ('in_stock', 'on_hold', 'assigned', 'pending_return', 'maintenance', 'damaged', 'temporary', 'retired'));

alter table public.assignments drop constraint assignments_return_reason_check;
alter table public.assignments add constraint assignments_return_reason_check
  check (return_reason is null or return_reason in ('manual', 'employee_left', 'transfer', 'cancelled', 'clearance', 'admin_delete', 'damaged', 'temporary_returned'));

create table public.maintenance_cases (
  id                uuid primary key default gen_random_uuid(),
  item_id           uuid not null references public.items (id) on delete cascade,
  company_id        uuid not null references public.companies (id) on delete restrict,
  list              text not null default 'repairable' check (list in ('repairable', 'damaged')),
  problem           text not null check (length(trim(problem)) > 0),
  entered_on        date not null default current_date,
  employee_id       uuid references public.employees (id) on delete set null,
  employee_name     text not null default '',
  temporary_item_id uuid references public.items (id) on delete set null,
  quotation_path    text,
  repair_place      text not null default '',
  cost              numeric(12, 2) check (cost is null or cost >= 0),
  repair_approved   boolean not null default false,
  closed_on         date,
  created_at        timestamptz not null default now()
);
comment on column public.maintenance_cases.cost is 'The quoted repair cost, always in Saudi riyal (SAR).';
create unique index maintenance_cases_one_open on public.maintenance_cases (item_id) where closed_on is null;
create index maintenance_cases_item_idx on public.maintenance_cases (item_id);
create index maintenance_cases_company_idx on public.maintenance_cases (company_id, entered_on) where closed_on is null;
create index maintenance_cases_employee_idx on public.maintenance_cases (employee_id) where employee_id is not null;
create index maintenance_cases_temporary_idx on public.maintenance_cases (temporary_item_id) where temporary_item_id is not null;

grant select, insert, update on public.maintenance_cases to authenticated;
alter table public.maintenance_cases enable row level security;
create policy "maintenance_cases: signed-in users with a role can read" on public.maintenance_cases
  for select to authenticated
  using ((select private.app_role()) in ('admin', 'viewer'));
create policy "maintenance_cases: admins can insert" on public.maintenance_cases
  for insert to authenticated
  with check ((select private.app_role()) = 'admin');
create policy "maintenance_cases: admins can update" on public.maintenance_cases
  for update to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');

create or replace function private.guard_maintenance_cases()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.lifecycle_on() then
    raise exception 'Maintenance records change only through the Maintenance page.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_maintenance_cases() from public, anon, authenticated;
create trigger guard_maintenance_cases before insert or update on public.maintenance_cases for each row execute function private.guard_maintenance_cases();

create or replace function private.log_maintenance(p_item_id uuid, p_step text, p_employee_id uuid, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  select * into it from public.items where id = p_item_id;
  if not found then raise exception 'Item not found'; end if;
  perform private.log_activity(
    'maintenance', 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, p_employee_id, 'user', null,
    jsonb_build_object('step', p_step) || coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function private.log_maintenance(uuid, text, uuid, jsonb) from public, anon;
grant execute on function private.log_maintenance(uuid, text, uuid, jsonb) to authenticated;

create or replace function private.open_maintenance_case(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  select * into c from public.maintenance_cases where id = p_case_id for update;
  if not found then raise exception 'Maintenance record not found'; end if;
  if c.closed_on is not null then raise exception 'This device already left maintenance'; end if;
  return c;
end;
$$;
revoke all on function private.open_maintenance_case(uuid) from public, anon;
grant execute on function private.open_maintenance_case(uuid) to authenticated;

create or replace function private.release_temporary(p_item_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_employee_id uuid;
  v_employee text;
begin
  select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = p_item_id and a.returned_on is null;
  perform private.close_assignment(p_item_id, current_date, 'temporary_returned');
  update public.items set status = 'in_stock' where id = p_item_id;
  perform private.log_maintenance(p_item_id, 'temporary_returned', v_employee_id, jsonb_build_object('employee', coalesce(v_employee, '')));
end;
$$;
revoke all on function private.release_temporary(uuid) from public, anon;
grant execute on function private.release_temporary(uuid) to authenticated;

create or replace function private.assert_no_maintenance(p_employee_id uuid, p_action text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
             where a.employee_id = p_employee_id and i.status in ('maintenance', 'temporary')) then
    raise exception 'Cannot % while a device of this employee is in maintenance or a temporary device is with them. Settle it on the Maintenance page first.', p_action;
  end if;
end;
$$;
revoke all on function private.assert_no_maintenance(uuid, text) from public, anon;
grant execute on function private.assert_no_maintenance(uuid, text) to authenticated;

create or replace function public.maintenance_enter(p_item_id uuid, p_problem text, p_temporary_item_id uuid default null)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  it public.items;
  tmp public.items;
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
begin
  perform private.lifecycle_begin();
  if length(trim(coalesce(p_problem, ''))) = 0 then raise exception 'Describe the problem'; end if;
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.company_id is null then raise exception 'Only an item of a company goes to maintenance'; end if;
  if it.status not in ('in_stock', 'assigned') then
    raise exception 'Only an item in stock or assigned to an employee can go to maintenance: % is %', it.name, replace(it.status, '_', ' ');
  end if;
  select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = it.id and a.returned_on is null;

  if p_temporary_item_id is not null then
    if v_employee_id is null then raise exception 'Only a device held by an employee is replaced by a temporary one'; end if;
    select * into tmp from public.items where id = p_temporary_item_id for update;
    if not found or tmp.status <> 'in_stock' or tmp.company_id is distinct from it.company_id then
      raise exception 'The temporary device must be in the stock of the same company';
    end if;
    perform private.open_assignment(tmp.id, v_employee_id, current_date, null);
    update public.items set status = 'temporary' where id = tmp.id;
  end if;

  update public.items set status = 'maintenance' where id = it.id;
  insert into public.maintenance_cases (item_id, company_id, problem, employee_id, employee_name, temporary_item_id)
  values (it.id, it.company_id, trim(p_problem), v_employee_id, coalesce(v_employee, ''), p_temporary_item_id)
  returning * into c;

  perform private.log_maintenance(it.id, 'entered', v_employee_id, jsonb_build_object(
    'problem', c.problem, 'employee', c.employee_name, 'temporary', case when tmp.id is not null then private.row_label('items', to_jsonb(tmp)) end));
  if tmp.id is not null then
    perform private.log_maintenance(tmp.id, 'temporary_given', v_employee_id, jsonb_build_object('employee', c.employee_name, 'instead_of', private.row_label('items', to_jsonb(it))));
  end if;
  return c;
end;
$$;
revoke all on function public.maintenance_enter(uuid, text, uuid) from public, anon;
grant execute on function public.maintenance_enter(uuid, text, uuid) to authenticated;

create or replace function public.maintenance_quotation(p_case_id uuid, p_file_path text, p_repair_place text, p_cost numeric)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if coalesce(p_file_path, '') = '' then raise exception 'Choose the quotation file'; end if;
  if length(trim(coalesce(p_repair_place, ''))) = 0 then raise exception 'Enter the repair place'; end if;
  if p_cost is null or p_cost < 0 then raise exception 'Enter the cost'; end if;
  update public.maintenance_cases set quotation_path = p_file_path, repair_place = trim(p_repair_place), cost = p_cost
  where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'quotation', c.employee_id, jsonb_build_object('repair_place', c.repair_place, 'cost', c.cost));
  return c;
end;
$$;
revoke all on function public.maintenance_quotation(uuid, text, text, numeric) from public, anon;
grant execute on function public.maintenance_quotation(uuid, text, text, numeric) to authenticated;

create or replace function public.maintenance_approve_repair(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if c.list <> 'repairable' then raise exception 'Move the device to the Repairable list first'; end if;
  if c.quotation_path is null then raise exception 'Upload the quotation first'; end if;
  update public.maintenance_cases set repair_approved = true where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'repair_approved', c.employee_id, jsonb_build_object('repair_place', c.repair_place, 'cost', c.cost));
  return c;
end;
$$;
revoke all on function public.maintenance_approve_repair(uuid) from public, anon;
grant execute on function public.maintenance_approve_repair(uuid) to authenticated;

create or replace function public.maintenance_move(p_case_id uuid, p_list text)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if p_list not in ('repairable', 'damaged') then raise exception 'Unknown list'; end if;
  if c.list = p_list then raise exception 'The device is already on that list'; end if;

  if p_list = 'damaged' then
    select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = c.item_id and a.returned_on is null;
    if found then
      perform private.release_ack_line(c.item_id, current_date, null);
      perform private.close_assignment(c.item_id, current_date, 'damaged');
    end if;
    update public.items set status = 'damaged' where id = c.item_id;
    update public.maintenance_cases set list = 'damaged', repair_approved = false where id = c.id returning * into c;
    perform private.log_maintenance(c.item_id, 'moved_to_damaged', v_employee_id, jsonb_build_object('employee', coalesce(v_employee, '')));
  else
    update public.items set status = 'maintenance' where id = c.item_id;
    update public.maintenance_cases set list = 'repairable' where id = c.id returning * into c;
    perform private.log_maintenance(c.item_id, 'moved_to_repairable', null, '{}'::jsonb);
  end if;
  return c;
end;
$$;
revoke all on function public.maintenance_move(uuid, text) from public, anon;
grant execute on function public.maintenance_move(uuid, text) to authenticated;

create or replace function public.maintenance_repaired(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
  v_held boolean;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if c.list <> 'repairable' then raise exception 'Only a device on the Repairable list can be marked repaired'; end if;
  select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = c.item_id and a.returned_on is null;
  v_held := found;
  update public.items set status = case when v_held then 'assigned' else 'in_stock' end where id = c.item_id;
  if c.temporary_item_id is not null and exists (select 1 from public.items where id = c.temporary_item_id and status = 'temporary') then
    perform private.release_temporary(c.temporary_item_id);
  end if;
  update public.maintenance_cases set closed_on = current_date where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'repaired', v_employee_id, jsonb_build_object('employee', coalesce(v_employee, '')));
  return c;
end;
$$;
revoke all on function public.maintenance_repaired(uuid) from public, anon;
grant execute on function public.maintenance_repaired(uuid) to authenticated;

create or replace function public.maintenance_to_stock(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if c.list <> 'damaged' then raise exception 'Only a device on the Damaged list goes back to stock this way'; end if;
  update public.items set status = 'in_stock' where id = c.item_id;
  update public.maintenance_cases set closed_on = current_date where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'back_to_stock', null, '{}'::jsonb);
  return c;
end;
$$;
revoke all on function public.maintenance_to_stock(uuid) from public, anon;
grant execute on function public.maintenance_to_stock(uuid) to authenticated;

create or replace function public.return_temporary_item(p_item_id uuid)
returns public.items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.lifecycle_begin();
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.status <> 'temporary' then raise exception 'Item % is not a temporary device', it.name; end if;
  perform private.release_temporary(it.id);
  select * into it from public.items where id = p_item_id;
  return it;
end;
$$;
revoke all on function public.return_temporary_item(uuid) from public, anon;
grant execute on function public.return_temporary_item(uuid) to authenticated;

create or replace function public.create_custody_form(
  p_employee_id uuid,
  p_items jsonb,
  p_issued_on date default current_date,
  p_notes text default ''
)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  item_ids uuid[];
  bad text;
  v_item_id uuid;
  v_kind text := private.acknowledgement_kind(p_issued_on);
begin
  perform private.lifecycle_begin();
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if v_kind = 'legacy' and array_length(item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', array_length(item_ids, 1); end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;
  perform private.assert_no_pending(p_employee_id, 'create an acknowledgement');

  select string_agg(name, ', ') into bad from public.items
  where id = any(item_ids) and not (
    (status = 'in_stock' and (company_id is not null or supplier_id is not null))
    or (status = 'temporary' and exists (select 1 from public.assignments a where a.item_id = items.id and a.returned_on is null and a.employee_id = p_employee_id)));
  if bad is not null then raise exception 'Not in stock, or without a company: %', bad; end if;
  select string_agg(i.name, ', ') into bad from public.items i
  where i.id = any(item_ids) and i.company_id is distinct from emp.company_id and i.serial_key is not null
    and exists (select 1 from public.items o where o.company_id = emp.company_id and o.serial_key = i.serial_key);
  if bad is not null then raise exception 'The company of the employee already has an item with the same serial number: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, (e ->> 'item_id')::uuid, 'manual', case when e ->> 'condition' = 'new' then 'new' else 'used' end, 'live'
  from jsonb_array_elements(p_items) e;

  foreach v_item_id in array item_ids loop
    if exists (select 1 from public.assignments where item_id = v_item_id and returned_on is null) then
      update public.assignments set custody_form_id = form.id where item_id = v_item_id and returned_on is null;
    else
      perform private.open_assignment(v_item_id, p_employee_id, p_issued_on, form.id);
    end if;
    perform private.set_item_state(v_item_id, 'on_hold', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;

create or replace function public.create_return(
  p_employee_id uuid,
  p_item_ids uuid[],
  p_issued_on date default current_date,
  p_notes text default '',
  p_kind text default 'return'
)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  item_ids uuid[] := p_item_ids;
  bad text;
  v_item_id uuid;
begin
  perform private.lifecycle_begin();
  if p_kind not in ('return', 'clearance') then raise exception 'Unknown document kind'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if exists (select 1 from public.custody_forms f where f.employee_id = p_employee_id and f.from_company_id is not null and f.status in ('draft', 'generated')) then
    raise exception 'A company transfer is pending for this employee. Upload its signed copy or cancel it first.';
  end if;

  if p_kind = 'clearance' then
    perform private.assert_no_pending(p_employee_id, 'generate a clearance');
    perform private.assert_no_maintenance(p_employee_id, 'generate a clearance');
    item_ids := array(select a.item_id from public.assignments a where a.employee_id = p_employee_id and a.returned_on is null);
    if array_length(item_ids, 1) is null then raise exception 'This employee holds nothing: no clearance is needed'; end if;
  elsif array_length(item_ids, 1) is null then
    raise exception 'Pick at least one item';
  end if;

  select string_agg(i.name, ', ') into bad
  from public.items i left join public.assignments a on a.item_id = i.id and a.returned_on is null
  where i.id = any(item_ids) and (i.status <> 'assigned' or a.employee_id is distinct from p_employee_id);
  if bad is not null then raise exception 'Only items assigned to this employee can be returned: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, p_kind, p_issued_on), p_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'live' from public.items where id = any(item_ids);

  foreach v_item_id in array item_ids loop
    perform private.set_item_state(v_item_id, 'pending_return', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;

create or replace function public.create_company_transfer(
  p_employee_id uuid,
  p_to_company_id uuid,
  p_issued_on date default current_date,
  p_notes text default ''
)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  v_kind text := private.acknowledgement_kind(p_issued_on);
  v_count integer;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if p_to_company_id = emp.company_id then raise exception 'Choose a different company'; end if;
  if not exists (select 1 from public.companies where id = p_to_company_id) then raise exception 'Company not found'; end if;
  perform private.assert_no_pending(p_employee_id, 'transfer to another company');
  perform private.assert_no_maintenance(p_employee_id, 'transfer to another company');
  select count(*) into v_count from public.assignments where employee_id = p_employee_id and returned_on is null;
  if v_count = 0 then raise exception 'This employee holds no assigned items'; end if;
  if v_kind = 'legacy' and v_count > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', v_count; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, from_company_id)
  values (p_to_company_id, p_employee_id, private.next_document_number(p_to_company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), emp.company_id)
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, i.id, 'manual', case when i.condition = 'new' then 'new' else 'used' end, 'waiting'
  from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
  where a.employee_id = p_employee_id;
  return form;
end;
$$;

create or replace function public.admin_delete_employee(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
  line record;
  f record;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id for update;
  if not found then raise exception 'Employee not found'; end if;

  for f in select * from public.custody_forms where employee_id = emp.id and status in ('draft', 'generated') loop
    update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = f.id and line_status <> 'released';
    update public.custody_forms set status = 'void' where id = f.id;
    if f.linked_form_id is not null then
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = f.linked_form_id and line_status <> 'released';
      update public.custody_forms set status = 'void' where id = f.linked_form_id and status in ('draft', 'generated');
    end if;
  end loop;

  for line in select a.item_id from public.assignments a where a.employee_id = emp.id and a.returned_on is null loop
    perform private.release_ack_line(line.item_id, current_date, null);
    perform private.settle_condition(line.item_id, current_date);
    perform private.close_assignment(line.item_id, current_date, 'admin_delete');
    if (select status from public.items where id = line.item_id) <> 'maintenance' then
      perform private.set_item_state(line.item_id, 'in_stock', emp.id, emp.name, null, true);
    end if;
  end loop;

  perform private.log_activity('admin_delete', 'employee', emp.id, emp.name, emp.company_id, emp.id, 'user', null,
    jsonb_build_object('employee', emp.name, 'admin_delete', true));
  delete from public.employees where id = emp.id;
end;
$$;
