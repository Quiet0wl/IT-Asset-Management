alter table public.items drop constraint items_status_check;
alter table public.items add constraint items_status_check
  check (status in ('in_stock', 'on_hold', 'assigned', 'pending_return', 'retired'));

alter table public.assignments
  drop constraint assignments_employee_id_fkey,
  alter column employee_id drop not null,
  add constraint assignments_employee_id_fkey foreign key (employee_id) references public.employees (id) on delete set null,
  add column employee_name text not null default '',
  drop constraint assignments_return_reason_check,
  add constraint assignments_return_reason_check
    check (return_reason is null or return_reason in ('manual', 'employee_left', 'transfer', 'cancelled', 'clearance', 'admin_delete'));
update public.assignments a set employee_name = e.name from public.employees e where e.id = a.employee_id;

alter table public.custody_forms
  add column kind                  text not null default 'acknowledgement' check (kind in ('acknowledgement', 'return', 'clearance')),
  add column employee_name         text not null default '',
  add column linked_form_id        uuid references public.custody_forms (id) on delete set null,
  add column superseded_by_form_id uuid references public.custody_forms (id) on delete set null,
  add column from_company_id       uuid references public.companies (id) on delete set null,
  drop constraint custody_forms_employee_id_fkey,
  alter column employee_id drop not null,
  add constraint custody_forms_employee_id_fkey foreign key (employee_id) references public.employees (id) on delete set null;
update public.custody_forms f set employee_name = e.name from public.employees e where e.id = f.employee_id;
create index custody_forms_kind_idx on public.custody_forms (company_id, kind, status);
create index custody_forms_linked_idx on public.custody_forms (linked_form_id) where linked_form_id is not null;

alter table public.custody_items
  add column form_kind           text not null default 'acknowledgement' check (form_kind in ('acknowledgement', 'return', 'clearance')),
  add column line_status         text not null default 'live' check (line_status in ('waiting', 'live', 'released')),
  add column released_on         date,
  add column released_by_form_id uuid references public.custody_forms (id) on delete set null;

create unique index custody_items_one_live_ack on public.custody_items (item_id)
  where form_kind = 'acknowledgement' and line_status = 'live';
create unique index custody_items_one_pending_return on public.custody_items (item_id)
  where form_kind in ('return', 'clearance') and line_status = 'live';

update public.custody_items ci
set line_status = case
      when f.status <> 'void' and exists (select 1 from public.assignments a where a.item_id = ci.item_id and a.returned_on is null and a.employee_id = f.employee_id) then 'live'
      else 'released' end,
    released_on = case
      when f.status = 'void' then f.updated_at::date
      else (select max(a.returned_on) from public.assignments a where a.item_id = ci.item_id and a.employee_id = f.employee_id) end
from public.custody_forms f
where f.id = ci.custody_form_id;
update public.custody_items set released_on = null where line_status = 'live';

update public.items i
set status = case
  when i.status = 'retired' then 'retired'
  when not exists (select 1 from public.assignments a where a.item_id = i.id and a.returned_on is null) then 'in_stock'
  when exists (select 1 from public.custody_items ci join public.custody_forms f on f.id = ci.custody_form_id
               where ci.item_id = i.id and ci.line_status = 'live' and f.status in ('draft', 'generated')) then 'on_hold'
  else 'assigned' end;

alter table public.custody_counters add column series text not null default 'ACK' check (series in ('ACK', 'RT', 'CL'));
alter table public.custody_counters drop constraint custody_counters_pkey;
alter table public.custody_counters add primary key (company_id, series, year);

drop function private.next_custody_number(uuid);
create or replace function private.next_document_number(p_company_id uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  y smallint := extract(year from current_date);
  v_series text := case p_kind when 'return' then 'RT' when 'clearance' then 'CL' else 'ACK' end;
  v_code text;
  n integer;
begin
  select code into v_code from public.companies where id = p_company_id;
  if v_code is null then raise exception 'Company not found'; end if;
  insert into public.custody_counters (company_id, series, year, last) values (p_company_id, v_series, y, 1)
  on conflict (company_id, series, year) do update set last = public.custody_counters.last + 1
  returning last into n;
  return case v_series when 'ACK' then format('%s-%s-%s', v_code, y, lpad(n::text, 4, '0'))
                       else format('%s-%s-%s-%s', v_code, v_series, y, lpad(n::text, 4, '0')) end;
end;
$$;
revoke all on function private.next_document_number(uuid, text) from public, anon;
grant execute on function private.next_document_number(uuid, text) to authenticated;

create or replace function private.lifecycle_on()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('app.lifecycle', true), '') = 'on';
$$;

create or replace function private.lifecycle_begin()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (select private.app_role()) <> 'admin' then raise exception 'Administrators only'; end if;
  perform set_config('app.lifecycle', 'on', true);
end;
$$;
revoke all on function private.lifecycle_on() from public, anon;
revoke all on function private.lifecycle_begin() from public, anon;
grant execute on function private.lifecycle_on() to authenticated;
grant execute on function private.lifecycle_begin() to authenticated;

create or replace function private.guard_items()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status not in ('in_stock', 'retired') then
      raise exception 'Items linked to an employee cannot be deleted. Return them through a signed document first.';
    end if;
    return old;
  end if;
  if not private.lifecycle_on() then
    if new.status is distinct from old.status then
      raise exception 'The state of an item changes only through custody documents.';
    end if;
    if new.company_id is distinct from old.company_id then
      raise exception 'Items move between companies only through a company transfer.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.guard_lifecycle_rows()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.lifecycle_on() then
    raise exception 'Who holds an item changes only through custody documents.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create or replace function private.guard_custody_forms()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.lifecycle_on() then return new; end if;
  if new.status is distinct from old.status and not (old.status = 'draft' and new.status = 'generated') then
    raise exception 'A document is signed or cancelled only through its own actions.';
  end if;
  if new.employee_id is distinct from old.employee_id or new.company_id is distinct from old.company_id or new.kind <> old.kind
     or new.number <> old.number or new.linked_form_id is distinct from old.linked_form_id
     or new.superseded_by_form_id is distinct from old.superseded_by_form_id or new.signed_path is distinct from old.signed_path
     or new.signed_on is distinct from old.signed_on then
    raise exception 'This part of a document cannot be edited.';
  end if;
  return new;
end;
$$;

create or replace function private.employee_is_busy(p_employee_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.assignments where employee_id = p_employee_id and returned_on is null)
      or exists (select 1 from public.custody_forms f join public.custody_items ci on ci.custody_form_id = f.id
                 where f.employee_id = p_employee_id and ci.line_status in ('waiting', 'live') and f.status in ('draft', 'generated'));
$$;

create or replace function private.guard_employees()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.lifecycle_on() then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if private.employee_is_busy(old.id) then
      raise exception 'This employee holds items or has pending documents. Finish them first, or use the administrator delete.';
    end if;
    return old;
  end if;
  if new.status = 'left' and old.status <> 'left' and private.employee_is_busy(old.id) then
    raise exception 'An employee who holds items leaves only through a signed clearance.';
  end if;
  if new.company_id is distinct from old.company_id then
    raise exception 'Employees move between companies only through a company transfer.';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_items() from public, anon, authenticated;
revoke all on function private.guard_lifecycle_rows() from public, anon, authenticated;
revoke all on function private.guard_custody_forms() from public, anon, authenticated;
revoke all on function private.guard_employees() from public, anon, authenticated;
revoke all on function private.employee_is_busy(uuid) from public, anon;
grant execute on function private.employee_is_busy(uuid) to authenticated;

drop trigger sync_item_status on public.assignments;
drop trigger log_assignment on public.assignments;
drop trigger on_employee_left on public.employees;
drop function private.sync_item_status();
drop function private.log_assignment();
drop function private.on_employee_left();

create trigger guard_items before update or delete on public.items for each row execute function private.guard_items();
create trigger guard_assignments before insert or update or delete on public.assignments for each row execute function private.guard_lifecycle_rows();
create trigger guard_custody_items before insert or update or delete on public.custody_items for each row execute function private.guard_lifecycle_rows();
create trigger guard_custody_forms before update on public.custody_forms for each row execute function private.guard_custody_forms();
create trigger guard_employees before update or delete on public.employees for each row execute function private.guard_employees();

create or replace function private.snapshot_employee_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.employee_id is not null then
    select name into new.employee_name from public.employees where id = new.employee_id;
  end if;
  return new;
end;
$$;
revoke all on function private.snapshot_employee_name() from public, anon, authenticated;
create trigger snapshot_form_employee before insert on public.custody_forms for each row execute function private.snapshot_employee_name();
create trigger snapshot_assignment_employee before insert on public.assignments for each row execute function private.snapshot_employee_name();

create or replace function private.set_line_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select kind into new.form_kind from public.custody_forms where id = new.custody_form_id;
  return new;
end;
$$;
revoke all on function private.set_line_kind() from public, anon, authenticated;
create trigger set_line_kind before insert on public.custody_items for each row execute function private.set_line_kind();

create or replace function private.set_item_state(
  p_item_id uuid,
  p_status text,
  p_employee_id uuid,
  p_employee_name text,
  p_document text,
  p_admin boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  update public.items set status = p_status where id = p_item_id;
  perform private.log_activity(
    'state_changed', 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, p_employee_id, 'user',
    jsonb_build_object('status', jsonb_build_object('from', it.status, 'to', p_status)),
    jsonb_build_object('employee', p_employee_name, 'document', p_document, 'admin_delete', p_admin));
end;
$$;
revoke all on function private.set_item_state(uuid, text, uuid, text, text, boolean) from public, anon;
grant execute on function private.set_item_state(uuid, text, uuid, text, text, boolean) to authenticated;

create or replace function private.close_assignment(p_item_id uuid, p_on date, p_reason text)
returns void
language sql
set search_path = ''
as $$
  update public.assignments a set returned_on = p_on, return_reason = p_reason, condition_in = i.condition
  from public.items i where i.id = a.item_id and a.item_id = p_item_id and a.returned_on is null;
$$;

create or replace function private.open_assignment(p_item_id uuid, p_employee_id uuid, p_on date, p_form_id uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.assignments (item_id, employee_id, assigned_on, condition_out, custody_form_id)
  select id, p_employee_id, p_on, condition, p_form_id from public.items where id = p_item_id;
$$;

create or replace function private.release_ack_line(p_item_id uuid, p_on date, p_by_form_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.custody_items set line_status = 'released', released_on = p_on, released_by_form_id = p_by_form_id
  where item_id = p_item_id and form_kind = 'acknowledgement' and line_status = 'live';
$$;

revoke all on function private.close_assignment(uuid, date, text) from public, anon;
revoke all on function private.open_assignment(uuid, uuid, date, uuid) from public, anon;
revoke all on function private.release_ack_line(uuid, date, uuid) from public, anon;
grant execute on function private.close_assignment(uuid, date, text) to authenticated;
grant execute on function private.open_assignment(uuid, uuid, date, uuid) to authenticated;
grant execute on function private.release_ack_line(uuid, date, uuid) to authenticated;

create or replace function private.assert_no_pending(p_employee_id uuid, p_action text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
             where a.employee_id = p_employee_id and i.status = 'on_hold') then
    raise exception 'Cannot % while an acknowledgement is awaiting its signed copy. Upload it or cancel it first.', p_action;
  end if;
  if exists (select 1 from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
             where a.employee_id = p_employee_id and i.status = 'pending_return') then
    raise exception 'Cannot % while a return is pending. Upload its signed copy or cancel it first.', p_action;
  end if;
  if exists (select 1 from public.custody_forms f where f.employee_id = p_employee_id and f.from_company_id is not null and f.status in ('draft', 'generated')) then
    raise exception 'Cannot % while a company transfer is pending. Upload its signed copy or cancel it first.', p_action;
  end if;
end;
$$;
revoke all on function private.assert_no_pending(uuid, text) from public, anon;
grant execute on function private.assert_no_pending(uuid, text) to authenticated;

drop function public.transfer_items(uuid[], uuid, text, date);
drop function public.assign_items(uuid[], uuid, text, date, uuid);
drop function public.return_items(uuid[], text, date, text);

drop function public.create_custody_form(uuid, jsonb, date, text);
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
begin
  perform private.lifecycle_begin();
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;
  perform private.assert_no_pending(p_employee_id, 'create an acknowledgement');

  select string_agg(name, ', ') into bad from public.items where id = any(item_ids) and (status <> 'in_stock' or company_id <> emp.company_id);
  if bad is not null then raise exception 'Not in stock: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, 'acknowledgement'), 'acknowledgement', 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, (e ->> 'item_id')::uuid, 'manual', case when e ->> 'condition' = 'new' then 'new' else 'used' end, 'live'
  from jsonb_array_elements(p_items) e;

  foreach v_item_id in array item_ids loop
    perform private.open_assignment(v_item_id, p_employee_id, p_issued_on, form.id);
    perform private.set_item_state(v_item_id, 'on_hold', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;
revoke all on function public.create_custody_form(uuid, jsonb, date, text) from public, anon;
grant execute on function public.create_custody_form(uuid, jsonb, date, text) to authenticated;

create or replace function public.intake_custody(
  p_employee_id uuid,
  p_issued_on date,
  p_signed boolean,
  p_file_path text,
  p_lines jsonb,
  p_intake jsonb default null,
  p_needs_review boolean default false,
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
  line jsonb;
  v_item_id uuid;
  v_link text;
  holder uuid;
  it public.items;
  v_state text := case when p_signed then 'assigned' else 'on_hold' end;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;

  insert into public.custody_forms
    (company_id, employee_id, number, kind, status, origin, issued_on, generated_path, signed_path, signed_on, needs_review, intake, notes)
  values
    (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, 'acknowledgement'), 'acknowledgement',
     case when p_signed then 'signed' else 'generated' end, 'uploaded', p_issued_on,
     case when p_signed then null else p_file_path end,
     case when p_signed then p_file_path else null end,
     case when p_signed then p_issued_on else null end,
     p_needs_review, p_intake, coalesce(p_notes, ''))
  returning * into form;

  for line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    continue when line ->> 'action' = 'skip';

    if line ->> 'action' = 'create' then
      insert into public.items (company_id, kind, category, name, brand, model, serial, specs, condition, source)
      values (
        emp.company_id,
        coalesce(line #>> '{new_item,kind}', 'device'),
        coalesce(line #>> '{new_item,category}', ''),
        coalesce(nullif(line #>> '{new_item,name}', ''), 'Device from acknowledgement'),
        coalesce(line #>> '{new_item,brand}', ''),
        coalesce(line #>> '{new_item,model}', ''),
        nullif(trim(coalesce(line #>> '{new_item,serial}', '')), ''),
        coalesce(line #>> '{new_item,specs}', ''),
        coalesce(line #>> '{new_item,condition}', 'good'),
        'intake')
      returning id into v_item_id;
      v_link := 'auto_created';
    else
      v_item_id := (line ->> 'item_id')::uuid;
      v_link := coalesce(line ->> 'link_source', 'manual');
    end if;

    select * into it from public.items where id = v_item_id;
    if not found then raise exception 'Item not found'; end if;
    if it.company_id <> emp.company_id then raise exception 'Item % belongs to another company', it.name; end if;
    if it.status not in ('in_stock', 'assigned') then raise exception 'Item % is not free: it is % ', it.name, replace(it.status, '_', ' '); end if;

    select employee_id into holder from public.assignments where item_id = v_item_id and returned_on is null;
    if holder is not null and holder <> p_employee_id then raise exception 'Item % is held by another employee', it.name; end if;
    if exists (select 1 from public.custody_items where item_id = v_item_id and form_kind = 'acknowledgement' and line_status = 'live') then
      raise exception 'Item % is already on an open acknowledgement', it.name;
    end if;

    insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
    values (form.id, v_item_id, v_link, case when it.condition = 'new' then 'new' else 'used' end, 'live');

    if holder is null then
      perform private.open_assignment(v_item_id, p_employee_id, p_issued_on, form.id);
    else
      update public.assignments set custody_form_id = form.id where item_id = v_item_id and returned_on is null;
    end if;
    if it.status <> v_state then perform private.set_item_state(v_item_id, v_state, emp.id, emp.name, form.number); end if;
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
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, p_kind), p_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'live' from public.items where id = any(item_ids);

  foreach v_item_id in array item_ids loop
    perform private.set_item_state(v_item_id, 'pending_return', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;
revoke all on function public.create_return(uuid, uuid[], date, text, text) from public, anon;
grant execute on function public.create_return(uuid, uuid[], date, text, text) to authenticated;

create or replace function public.create_transfer(
  p_item_ids uuid[],
  p_to_employee_id uuid,
  p_issued_on date default current_date,
  p_notes text default ''
)
returns setof public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  holder uuid;
  to_emp public.employees;
  ret public.custody_forms;
  ack public.custody_forms;
begin
  perform private.lifecycle_begin();
  if array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  select * into to_emp from public.employees where id = p_to_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if to_emp.status <> 'active' then raise exception 'Cannot transfer items to an employee who has left'; end if;

  select min(a.employee_id::text)::uuid into holder from public.assignments a where a.item_id = any(p_item_ids) and a.returned_on is null;
  if holder is null then raise exception 'These items are not assigned to anyone'; end if;
  if (select count(distinct a.employee_id) from public.assignments a where a.item_id = any(p_item_ids) and a.returned_on is null) > 1 then
    raise exception 'Transfer items of one employee at a time';
  end if;
  if holder = p_to_employee_id then raise exception 'The items are already with this employee'; end if;
  if exists (select 1 from public.items where id = any(p_item_ids) and company_id <> to_emp.company_id) then
    raise exception 'Items move to another company through a company transfer';
  end if;

  ret := public.create_return(holder, p_item_ids, p_issued_on, p_notes, 'return');

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, linked_form_id)
  values (to_emp.company_id, p_to_employee_id, private.next_document_number(to_emp.company_id, 'acknowledgement'), 'acknowledgement', 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), ret.id)
  returning * into ack;
  update public.custody_forms set linked_form_id = ack.id where id = ret.id returning * into ret;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select ack.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'waiting' from public.items where id = any(p_item_ids);

  return next ret;
  return next ack;
end;
$$;
revoke all on function public.create_transfer(uuid[], uuid, date, text) from public, anon;
grant execute on function public.create_transfer(uuid[], uuid, date, text) to authenticated;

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
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if p_to_company_id = emp.company_id then raise exception 'Choose a different company'; end if;
  if not exists (select 1 from public.companies where id = p_to_company_id) then raise exception 'Company not found'; end if;
  perform private.assert_no_pending(p_employee_id, 'transfer to another company');
  if not exists (select 1 from public.assignments where employee_id = p_employee_id and returned_on is null) then
    raise exception 'This employee holds no assigned items';
  end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, from_company_id)
  values (p_to_company_id, p_employee_id, private.next_document_number(p_to_company_id, 'acknowledgement'), 'acknowledgement', 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), emp.company_id)
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, i.id, 'manual', case when i.condition = 'new' then 'new' else 'used' end, 'waiting'
  from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
  where a.employee_id = p_employee_id;
  return form;
end;
$$;
revoke all on function public.create_company_transfer(uuid, uuid, date, text) from public, anon;
grant execute on function public.create_company_transfer(uuid, uuid, date, text) to authenticated;

create or replace function public.sign_document(
  p_form_id uuid,
  p_file_path text,
  p_signed_on date default current_date
)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  form public.custody_forms;
  linked public.custody_forms;
  emp public.employees;
  line record;
  old_ack uuid;
  v_reason text;
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status = 'signed' then raise exception 'The signed copy of % is already uploaded', form.number; end if;
  if form.status = 'void' then raise exception '% was cancelled', form.number; end if;
  select * into emp from public.employees where id = form.employee_id;
  if not found then raise exception 'The employee of this document no longer exists'; end if;

  update public.custody_forms set status = 'signed', signed_path = p_file_path, signed_on = p_signed_on where id = form.id returning * into form;

  if form.kind = 'acknowledgement' and form.from_company_id is not null then
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'waiting' loop
      select ci.custody_form_id into old_ack from public.custody_items ci where ci.item_id = line.item_id and ci.form_kind = 'acknowledgement' and ci.line_status = 'live';
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
      if old_ack is not null then update public.custody_forms set superseded_by_form_id = form.id where id = old_ack; end if;
      perform private.close_assignment(line.item_id, p_signed_on, 'transfer');
      update public.items set company_id = form.company_id where id = line.item_id;
      perform private.open_assignment(line.item_id, emp.id, p_signed_on, form.id);
      update public.custody_items set line_status = 'live' where custody_form_id = form.id and item_id = line.item_id;
      perform private.set_item_state(line.item_id, 'assigned', emp.id, emp.name, form.number);
    end loop;
    update public.employees set company_id = form.company_id where id = emp.id;

  elsif form.kind = 'acknowledgement' then
    if form.linked_form_id is not null then
      select * into linked from public.custody_forms where id = form.linked_form_id;
      if linked.status <> 'signed' then raise exception 'Upload the signed return % before the acknowledgement', linked.number; end if;
    end if;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.set_item_state(line.item_id, 'assigned', emp.id, emp.name, form.number);
    end loop;

  else
    if form.linked_form_id is not null then select * into linked from public.custody_forms where id = form.linked_form_id; end if;
    v_reason := case when linked.id is not null then 'transfer' when form.kind = 'clearance' then 'clearance' else 'manual' end;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
      perform private.close_assignment(line.item_id, p_signed_on, v_reason);
      update public.custody_items set line_status = 'released', released_on = p_signed_on, released_by_form_id = form.id
      where custody_form_id = form.id and item_id = line.item_id;
      if linked.id is not null then
        perform private.open_assignment(line.item_id, linked.employee_id, p_signed_on, linked.id);
        update public.custody_items set line_status = 'live' where custody_form_id = linked.id and item_id = line.item_id;
        perform private.set_item_state(line.item_id, 'on_hold', linked.employee_id, linked.employee_name, linked.number);
      else
        perform private.set_item_state(line.item_id, 'in_stock', emp.id, emp.name, form.number);
      end if;
    end loop;
    if form.kind = 'clearance' then
      update public.employees set status = 'left', left_on = p_signed_on where id = emp.id;
    end if;
  end if;
  return form;
end;
$$;
revoke all on function public.sign_document(uuid, text, date) from public, anon;
grant execute on function public.sign_document(uuid, text, date) to authenticated;

create or replace function public.cancel_document(p_form_id uuid)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  form public.custody_forms;
  linked public.custody_forms;
  line record;
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status = 'signed' then raise exception 'A signed document cannot be cancelled'; end if;
  if form.status = 'void' then return form; end if;
  if form.linked_form_id is not null then select * into linked from public.custody_forms where id = form.linked_form_id; end if;

  if form.kind = 'acknowledgement' and form.from_company_id is not null then
    update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id;
  elsif form.kind = 'acknowledgement' then
    if linked.id is not null and linked.status <> 'signed' then
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id;
      perform public.cancel_document(linked.id);
    else
      for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
        perform private.close_assignment(line.item_id, current_date, 'cancelled');
        update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id and item_id = line.item_id;
        perform private.set_item_state(line.item_id, 'in_stock', form.employee_id, form.employee_name, form.number);
      end loop;
    end if;
  else
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id and item_id = line.item_id;
      perform private.set_item_state(line.item_id, 'assigned', form.employee_id, form.employee_name, form.number);
    end loop;
    if linked.id is not null and linked.status in ('draft', 'generated') then
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = linked.id;
      update public.custody_forms set status = 'void' where id = linked.id;
    end if;
  end if;
  update public.custody_forms set status = 'void' where id = form.id returning * into form;
  return form;
end;
$$;
revoke all on function public.cancel_document(uuid) from public, anon;
grant execute on function public.cancel_document(uuid) to authenticated;

create or replace function public.retire_item(p_item_id uuid, p_retired boolean)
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
  if p_retired and it.status <> 'in_stock' then raise exception 'Only items in stock can be retired'; end if;
  if not p_retired and it.status <> 'retired' then raise exception 'Item % is not retired', it.name; end if;
  perform private.set_item_state(p_item_id, case when p_retired then 'retired' else 'in_stock' end, null, '', null);
  select * into it from public.items where id = p_item_id;
  return it;
end;
$$;
revoke all on function public.retire_item(uuid, boolean) from public, anon;
grant execute on function public.retire_item(uuid, boolean) to authenticated;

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
    perform private.close_assignment(line.item_id, current_date, 'admin_delete');
    perform private.set_item_state(line.item_id, 'in_stock', emp.id, emp.name, null, true);
  end loop;

  perform private.log_activity('admin_delete', 'employee', emp.id, emp.name, emp.company_id, emp.id, 'user', null,
    jsonb_build_object('employee', emp.name, 'admin_delete', true));
  delete from public.employees where id = emp.id;
end;
$$;
revoke all on function public.admin_delete_employee(uuid) from public, anon;
grant execute on function public.admin_delete_employee(uuid) to authenticated;

create or replace function private.log_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  entity_id uuid := coalesce(row_data ->> 'id', row_data ->> 'user_id')::uuid;
  company_id uuid := case when tg_table_name = 'companies' then entity_id else (row_data ->> 'company_id')::uuid end;
  employee_id uuid := case
    when tg_table_name = 'employees' then entity_id
    when tg_table_name = 'custody_forms' then (row_data ->> 'employee_id')::uuid
  end;
  diff jsonb;
  v_action text;
  v_source text := 'user';
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
    if tg_table_name = 'items' and new_row ->> 'source' = 'intake' then
      v_action := 'auto_created';
      v_source := 'system';
    end if;
  elsif tg_op = 'DELETE' then
    if tg_table_name = 'employees' and private.lifecycle_on() then return null; end if;
    v_action := 'deleted';
  else
    diff := private.row_diff(old_row, new_row);
    if diff = '{}'::jsonb then return null; end if;
    if tg_table_name = 'items' and (diff - 'status' - 'condition' - 'company_id') = '{}'::jsonb then return null; end if;
    v_action := 'updated';
    if tg_table_name = 'employees' and old_row ->> 'status' <> 'left' and new_row ->> 'status' = 'left' then
      v_action := 'employee_left';
    elsif tg_table_name = 'employees' and old_row ->> 'status' = 'left' and new_row ->> 'status' = 'active' then
      v_action := 'employee_reactivated';
    elsif tg_table_name = 'items' and old_row ->> 'kind' <> new_row ->> 'kind' then
      v_action := 'kind_changed';
    elsif tg_table_name = 'custody_forms' and old_row ->> 'status' <> new_row ->> 'status' then
      v_action := 'custody_' || (new_row ->> 'status');
    end if;
  end if;

  perform private.log_activity(
    v_action,
    private.entity_type(tg_table_name),
    entity_id,
    private.row_label(tg_table_name, row_data),
    company_id,
    employee_id,
    v_source,
    diff,
    case when tg_op = 'DELETE' then old_row else null end
  );
  return null;
end;
$$;

create or replace function private.row_diff(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', p_old -> n.key, 'to', n.value)), '{}'::jsonb)
  from jsonb_each(p_new) n
  where n.key not in ('updated_at', 'created_at', 'serial_key', 'intake', 'generated_path', 'signed_path', 'logo_path', 'employee_name')
    and (p_old -> n.key) is distinct from n.value;
$$;
