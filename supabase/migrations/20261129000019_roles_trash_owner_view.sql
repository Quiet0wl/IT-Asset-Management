select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

create or replace function private.lifecycle_begin()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (select private.app_role()) is distinct from 'admin' then raise exception 'IT users only'; end if;
  perform set_config('app.lifecycle', 'on', true);
end;
$$;

create function private.require_admin()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (select private.app_role()) is distinct from 'admin' then raise exception 'IT users only'; end if;
end;
$$;
revoke all on function private.require_admin() from public, anon;
grant execute on function private.require_admin() to authenticated;

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'viewer', 'procurement_manager', 'procurement'));
alter table public.profiles add column position text not null default '';
alter table public.profiles add column is_owner boolean not null default false;
alter table public.profiles add column deleted_at timestamptz;
create unique index profiles_one_owner on public.profiles (is_owner) where is_owner;

create or replace function private.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where user_id = (select auth.uid()) and not must_change_password and deleted_at is null;
$$;

drop policy "profiles: users update own display name" on public.profiles;
revoke update on public.profiles from authenticated;
drop policy "profiles: users read own, admins read all" on public.profiles;
create policy "profiles: users read own, IT reads all" on public.profiles
  for select to authenticated
  using ((user_id = (select auth.uid()) and deleted_at is null) or (select private.app_role()) = 'admin');

alter table public.employees add column deleted_at timestamptz;
alter table public.items add column deleted_at timestamptz;
alter table public.suppliers add column deleted_at timestamptz;
create index employees_trash_idx on public.employees (deleted_at) where deleted_at is not null;
create index items_trash_idx on public.items (deleted_at) where deleted_at is not null;

drop policy "companies: signed-in users with a role can read" on public.companies;
create policy "companies: every role can read" on public.companies
  for select to authenticated
  using ((select private.app_role()) is not null);

drop policy "suppliers: signed-in users with a role can read" on public.suppliers;
create policy "suppliers: every role can read" on public.suppliers
  for select to authenticated
  using (deleted_at is null and (select private.app_role()) is not null);

drop policy "employees: signed-in users with a role can read" on public.employees;
create policy "employees: IT and Viewer can read" on public.employees
  for select to authenticated
  using (deleted_at is null and (select private.app_role()) in ('admin', 'viewer'));

drop policy "items: signed-in users with a role can read" on public.items;
create policy "items: read by role" on public.items
  for select to authenticated
  using (deleted_at is null and (
    (select private.app_role()) in ('admin', 'viewer')
    or ((select private.app_role()) = 'procurement_manager' and status = 'in_stock')
    or ((select private.app_role()) = 'procurement' and status = 'in_stock' and company_id is null and supplier_id is not null)));

drop policy "activity_log: signed-in users with a role can read" on public.activity_log;
create policy "activity_log: IT can read" on public.activity_log
  for select to authenticated
  using ((select private.app_role()) = 'admin');

alter table public.activity_log add column batch_id bigint references public.activity_log (id) on delete cascade;
create index activity_log_batch_idx on public.activity_log (batch_id) where batch_id is not null;

create table private.import_batches (
  actor_id   uuid primary key,
  batch_id   bigint not null references public.activity_log (id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table private.import_batches enable row level security;

create or replace function private.log_activity(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_entity_label text,
  p_company_id uuid,
  p_employee_id uuid default null,
  p_source text default 'user',
  p_changes jsonb default null,
  p_details jsonb default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity_log
    (actor_id, actor_label, source, action, entity_type, entity_id, entity_label, company_id, employee_id, changes, details, batch_id)
  select
    (select auth.uid()), coalesce(private.actor_label(), ''), p_source, p_action, p_entity_type, p_entity_id,
    coalesce(p_entity_label, ''), p_company_id, p_employee_id, p_changes, p_details,
    (select b.batch_id from private.import_batches b where b.actor_id = (select auth.uid()) and b.started_at > now() - interval '6 hours')
  where coalesce(current_setting('app.quiet', true), '') <> 'on';
$$;

create function private.batch_counts(p_batch bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'employees', count(*) filter (where entity_type = 'employee' and action = 'created'),
    'employees_updated', count(*) filter (where entity_type = 'employee' and action = 'updated'),
    'items', count(*) filter (where entity_type = 'item' and action in ('created', 'auto_created')),
    'documents', count(*) filter (where entity_type = 'custody_form' and action = 'created'))
  from public.activity_log where batch_id = p_batch;
$$;
revoke all on function private.batch_counts(bigint) from public, anon, authenticated;

create function public.import_begin()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform private.require_admin();
  delete from private.import_batches where actor_id = (select auth.uid());
  insert into public.activity_log (actor_id, actor_label, source, action, entity_type, entity_label, details)
  values ((select auth.uid()), coalesce(private.actor_label(), ''), 'user', 'imported', 'import', '', '{}'::jsonb)
  returning id into v_id;
  insert into private.import_batches (actor_id, batch_id) values ((select auth.uid()), v_id);
  return v_id;
end;
$$;

create function public.import_finish(p_batch bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from private.import_batches where actor_id = (select auth.uid()) and batch_id = p_batch;
  if not exists (select 1 from public.activity_log where batch_id = p_batch) then
    delete from public.activity_log where id = p_batch and action = 'imported' and actor_id = (select auth.uid());
  else
    update public.activity_log set occurred_at = now(), details = private.batch_counts(p_batch)
    where id = p_batch and action = 'imported' and actor_id = (select auth.uid());
  end if;
end;
$$;
revoke all on function public.import_begin() from public, anon;
revoke all on function public.import_finish(bigint) from public, anon;
grant execute on function public.import_begin() to authenticated;
grant execute on function public.import_finish(bigint) to authenticated;

create function private.log_item_event(p_item_id uuid, p_action text, p_employee_id uuid, p_details jsonb)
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
  perform private.log_activity(p_action, 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, p_employee_id, 'user', null, p_details);
end;
$$;
revoke all on function private.log_item_event(uuid, text, uuid, jsonb) from public, anon;
grant execute on function private.log_item_event(uuid, text, uuid, jsonb) to authenticated;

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
    if tg_table_name in ('employees', 'items', 'suppliers', 'profiles') and ((old_row ->> 'deleted_at') is null) <> ((new_row ->> 'deleted_at') is null) then
      perform private.log_activity(case when new_row ->> 'deleted_at' is null then 'restored' else 'trashed' end,
        private.entity_type(tg_table_name), entity_id, private.row_label(tg_table_name, row_data), company_id, employee_id, 'user', null, null);
      return null;
    end if;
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

alter table public.custody_forms add column original_number text;
comment on column public.custody_forms.original_number is 'The number a document dated before 2027 had before it was replaced with N/A.';
alter table public.custody_forms drop constraint custody_forms_number_key;
alter table public.custody_forms add column from_import boolean not null default false;
create unique index custody_forms_number_unique on public.custody_forms (number) where number <> 'N/A';

create or replace function private.next_document_number(p_company_id uuid, p_kind text, p_on date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series text := case p_kind when 'return' then 'RT' when 'clearance' then 'CL' when 'legacy' then 'LG' else 'ACK' end;
  y smallint := extract(year from p_on);
  v_code text;
  n integer;
begin
  if p_on is null then raise exception 'A document needs its issue date'; end if;
  if p_on < date '2027-01-01' then return 'N/A'; end if;
  select code into v_code from public.companies where id = p_company_id;
  if v_code is null then raise exception 'Company not found'; end if;
  insert into public.custody_counters (company_id, series, year, last) values (p_company_id, v_series, y, 1)
  on conflict (company_id, series, year) do update set last = public.custody_counters.last + 1
  returning last into n;
  return case v_series when 'ACK' then format('%s-%s-%s', v_code, y, lpad(n::text, 4, '0'))
                       else format('%s-%s-%s-%s', v_code, v_series, y, lpad(n::text, 4, '0')) end;
end;
$$;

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
  if it.status = p_status then return; end if;
  update public.items set status = p_status where id = p_item_id;
  perform private.log_activity(
    'state_changed', 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, p_employee_id, 'user',
    jsonb_build_object('status', jsonb_build_object('from', it.status, 'to', p_status)),
    jsonb_build_object('employee', p_employee_name, 'document', p_document, 'admin_delete', p_admin));
end;
$$;

create function private.void_empty_acknowledgements(p_employee_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.custody_forms f set status = 'void'
  where f.employee_id = p_employee_id and f.status in ('draft', 'generated') and f.kind in ('acknowledgement', 'legacy')
    and not exists (select 1 from public.custody_items ci where ci.custody_form_id = f.id and ci.line_status in ('live', 'waiting'));
$$;
revoke all on function private.void_empty_acknowledgements(uuid) from public, anon;
grant execute on function private.void_empty_acknowledgements(uuid) to authenticated;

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
  v_held integer;
  v_kind text := private.acknowledgement_kind(p_issued_on);
begin
  perform private.lifecycle_begin();
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if v_kind = 'legacy' and array_length(item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', array_length(item_ids, 1); end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;
  select count(*) into v_held from public.items where id = any(item_ids) and status = 'assigned';
  if v_held > 0 and v_held < array_length(item_ids, 1) then
    raise exception 'Items the employee already holds get an acknowledgement of their own, separate from a hand-over';
  end if;
  if v_held = 0 then perform private.assert_no_pending(p_employee_id, 'create an acknowledgement'); end if;

  select string_agg(name, ', ') into bad from public.items
  where id = any(item_ids) and not (
    (status = 'in_stock' and (company_id is not null or supplier_id is not null))
    or (status = 'temporary' and exists (select 1 from public.assignments a where a.item_id = items.id and a.returned_on is null and a.employee_id = p_employee_id))
    or (status = 'assigned' and exists (select 1 from public.assignments a where a.item_id = items.id and a.returned_on is null and a.employee_id = p_employee_id and a.custody_form_id is null)));
  if bad is not null then raise exception 'Not in stock, or without a company: %', bad; end if;
  select string_agg(i.name, ', ') into bad from public.items i
  where i.id = any(item_ids) and i.company_id is distinct from emp.company_id and i.serial_key is not null
    and exists (select 1 from public.items o where o.company_id = emp.company_id and o.serial_key = i.serial_key);
  if bad is not null then raise exception 'The company of the employee already has an item with the same serial number: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, from_import)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), v_held > 0)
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
    if not form.from_import then perform private.set_item_state(v_item_id, 'on_hold', emp.id, emp.name, form.number); end if;
  end loop;
  return form;
end;
$$;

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
  from_emp public.employees;
  v_item_id uuid;
  v_kind text := private.acknowledgement_kind(p_issued_on);
begin
  perform private.lifecycle_begin();
  if array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if v_kind = 'legacy' and array_length(p_item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', array_length(p_item_ids, 1); end if;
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

  if exists (select 1 from public.items where id = any(p_item_ids) and status <> 'assigned') then
    raise exception 'Only assigned items can be transferred';
  end if;
  select * into from_emp from public.employees where id = holder;
  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (to_emp.company_id, p_to_employee_id, private.next_document_number(to_emp.company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into ack;
  foreach v_item_id in array p_item_ids loop
    perform private.release_ack_line(v_item_id, p_issued_on, null);
    perform private.settle_condition(v_item_id, p_issued_on);
    perform private.close_assignment(v_item_id, p_issued_on, 'transfer');
    insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
    select ack.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'live' from public.items where id = v_item_id;
    perform private.open_assignment(v_item_id, p_to_employee_id, p_issued_on, ack.id);
    perform private.log_item_event(v_item_id, 'transferred', p_to_employee_id,
      jsonb_build_object('from_employee', from_emp.name, 'employee', to_emp.name, 'document', ack.number));
    perform private.set_item_state(v_item_id, 'on_hold', to_emp.id, to_emp.name, ack.number);
  end loop;
  perform private.void_empty_acknowledgements(holder);
  return next ack;
end;
$$;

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

  if form.kind in ('acknowledgement', 'legacy') and form.from_company_id is not null then
    update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id;
  elsif form.kind in ('acknowledgement', 'legacy') then
    if form.from_import then
      update public.assignments a set custody_form_id = null
      from public.custody_items ci
      where ci.custody_form_id = form.id and ci.line_status = 'live' and a.item_id = ci.item_id and a.returned_on is null;
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id and line_status = 'live';
    elsif linked.id is not null and linked.status <> 'signed' then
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

create or replace function public.import_legacy_document(
  p_company_id uuid,
  p_employee_number text,
  p_issued_on date,
  p_signed boolean,
  p_source_file text,
  p_file_path text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  line jsonb;
  it public.items;
  v_item_id uuid;
  v_created boolean;
  v_form_created boolean := false;
  v_items_created integer := 0;
  v_linked integer := 0;
  v_existing integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_imported boolean := not p_signed and p_issued_on < date '2027-01-01';
  v_state text := case when p_signed or p_issued_on < date '2027-01-01' then 'assigned' else 'on_hold' end;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where company_id = p_company_id and employee_number = p_employee_number;
  if not found then raise exception 'Employee % was not found in this company', p_employee_number; end if;

  if p_signed then
    if coalesce(p_source_file, '') = '' then raise exception 'A signed document needs its file name'; end if;
    select * into form from public.custody_forms where source_file = p_source_file;
  else
    select * into form from public.custody_forms
    where employee_id = emp.id and kind = 'legacy' and issued_on = p_issued_on and origin = 'generated' and status in ('draft', 'generated')
    order by created_at limit 1;
  end if;

  if form.id is null then
    insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, signed_path, signed_on, source_file, from_import)
    values (p_company_id, emp.id, private.next_document_number(p_company_id, 'legacy', p_issued_on), 'legacy',
            case when p_signed then 'signed' else 'draft' end, case when p_signed then 'uploaded' else 'generated' end, p_issued_on,
            case when p_signed then p_file_path end, case when p_signed then p_issued_on end, case when p_signed then p_source_file end, v_imported)
    returning * into form;
    v_form_created := true;
  end if;

  for line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select o_item_id, o_created into v_item_id, v_created
    from private.import_item(p_company_id, line -> 'item', coalesce((line ->> 'ordinal')::integer, 1), emp.id, p_issued_on);
    if v_item_id is null then v_existing := v_existing + 1; continue; end if;
    if v_created then v_items_created := v_items_created + 1; end if;

    if exists (select 1 from public.custody_items where custody_form_id = form.id and item_id = v_item_id) then
      v_existing := v_existing + 1;
      continue;
    end if;
    select * into it from public.items where id = v_item_id;
    if it.status <> 'in_stock' or it.company_id is distinct from p_company_id then
      v_skipped := v_skipped || jsonb_build_object('item', private.row_label('items', to_jsonb(it)),
        'reason', case when it.company_id is distinct from p_company_id then 'the serial already exists in another company' else 'the item is already ' || replace(it.status, '_', ' ') end);
      continue;
    end if;

    insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
    values (form.id, v_item_id, 'manual', case when line ->> 'ack_condition' = 'new' then 'new' else 'used' end, 'live');
    perform private.open_assignment(v_item_id, emp.id, p_issued_on, form.id);
    perform private.set_item_state(v_item_id, v_state, emp.id, emp.name, form.number);
    v_linked := v_linked + 1;
  end loop;

  if not p_signed and (select count(*) from public.custody_items where custody_form_id = form.id and line_status = 'live') > 5 then
    raise exception 'A legacy acknowledgement holds at most five items (% on %)', p_employee_number, p_issued_on;
  end if;

  return jsonb_build_object('form_id', form.id, 'number', form.number, 'form_created', v_form_created, 'items_created', v_items_created,
                            'items_linked', v_linked, 'items_existing', v_existing, 'skipped', v_skipped);
end;
$$;

create function public.take_back_items(p_item_ids uuid[], p_on date default current_date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item_id uuid;
  it public.items;
  a public.assignments;
begin
  perform private.lifecycle_begin();
  if array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  foreach v_item_id in array p_item_ids loop
    select * into it from public.items where id = v_item_id for update;
    if not found then raise exception 'Item not found'; end if;
    select * into a from public.assignments where item_id = v_item_id and returned_on is null;
    if not found then raise exception '% is not held by anyone', it.name; end if;
    if it.status = 'pending_return' then
      raise exception 'A return form is pending for %. Upload its signed copy or cancel it first.', it.name;
    elsif it.status not in ('assigned', 'on_hold') then
      raise exception '% is % and cannot be taken back here', it.name, replace(it.status, '_', ' ');
    end if;
    perform private.release_ack_line(v_item_id, p_on, null);
    perform private.settle_condition(v_item_id, p_on);
    perform private.close_assignment(v_item_id, p_on, 'manual');
    perform private.set_item_state(v_item_id, 'in_stock', a.employee_id, a.employee_name, null);
    if a.employee_id is not null then perform private.void_empty_acknowledgements(a.employee_id); end if;
  end loop;
end;
$$;
revoke all on function public.take_back_items(uuid[], date) from public, anon;
grant execute on function public.take_back_items(uuid[], date) to authenticated;

create function private.release_employee(p_emp public.employees, p_on date, p_reason text, p_admin boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  line record;
  f record;
begin
  for f in select * from public.custody_forms where employee_id = p_emp.id and status in ('draft', 'generated') loop
    update public.custody_items set line_status = 'released', released_on = p_on where custody_form_id = f.id and line_status <> 'released';
    update public.custody_forms set status = 'void' where id = f.id;
    if f.linked_form_id is not null then
      update public.custody_items set line_status = 'released', released_on = p_on where custody_form_id = f.linked_form_id and line_status <> 'released';
      update public.custody_forms set status = 'void' where id = f.linked_form_id and status in ('draft', 'generated');
    end if;
  end loop;
  for line in select a.item_id from public.assignments a where a.employee_id = p_emp.id and a.returned_on is null loop
    perform private.release_ack_line(line.item_id, p_on, null);
    perform private.settle_condition(line.item_id, p_on);
    perform private.close_assignment(line.item_id, p_on, p_reason);
    if (select status from public.items where id = line.item_id) <> 'maintenance' then
      perform private.set_item_state(line.item_id, 'in_stock', p_emp.id, p_emp.name, null, p_admin);
    end if;
  end loop;
end;
$$;
revoke all on function private.release_employee(public.employees, date, text, boolean) from public, anon, authenticated;

create function public.deactivate_employee(p_employee_id uuid, p_on date default current_date)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id and deleted_at is null for update;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status = 'left' then raise exception 'This employee is already inactive'; end if;
  perform private.release_employee(emp, coalesce(p_on, current_date), 'employee_left', false);
  update public.employees set status = 'left', left_on = coalesce(p_on, current_date) where id = emp.id returning * into emp;
  return emp;
end;
$$;
revoke all on function public.deactivate_employee(uuid, date) from public, anon;
grant execute on function public.deactivate_employee(uuid, date) to authenticated;

create or replace function public.admin_delete_employee(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id and deleted_at is null for update;
  if not found then raise exception 'Employee not found'; end if;
  perform private.release_employee(emp, current_date, 'admin_delete', true);
  update public.employees set deleted_at = now() where id = emp.id;
end;
$$;

create function public.trash_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.require_admin();
  select * into it from public.items where id = p_item_id and deleted_at is null for update;
  if not found then raise exception 'Item not found'; end if;
  if it.status not in ('in_stock', 'retired') then
    raise exception 'An item that is with an employee or in maintenance cannot be deleted. Take it back to stock first.';
  end if;
  update public.items set deleted_at = now() where id = it.id;
end;
$$;

create function public.trash_supplier(p_supplier_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if exists (select 1 from public.items where supplier_id = p_supplier_id) then
    raise exception 'Items still name this supplier, so it cannot be deleted';
  end if;
  update public.suppliers set deleted_at = now() where id = p_supplier_id and deleted_at is null;
  if not found then raise exception 'Supplier not found'; end if;
end;
$$;

create function public.trash_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles;
begin
  perform private.require_admin();
  select * into target from public.profiles where user_id = p_user_id and deleted_at is null for update;
  if not found then raise exception 'User not found'; end if;
  if target.user_id = (select auth.uid()) then raise exception 'You cannot remove your own account'; end if;
  if target.is_owner then raise exception 'The owner account cannot be removed'; end if;
  update public.profiles set deleted_at = now() where user_id = p_user_id;
end;
$$;

create function public.trash_restore(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit timestamptz := now() - interval '30 days';
begin
  perform private.require_admin();
  if p_kind = 'employee' then
    update public.employees set deleted_at = null where id = p_id and deleted_at > v_limit;
  elsif p_kind = 'item' then
    update public.items set deleted_at = null where id = p_id and deleted_at > v_limit;
  elsif p_kind = 'supplier' then
    update public.suppliers set deleted_at = null where id = p_id and deleted_at > v_limit;
  elsif p_kind = 'user' then
    update public.profiles set deleted_at = null where user_id = p_id and deleted_at > v_limit;
  else
    raise exception 'Unknown kind of record';
  end if;
  if not found then raise exception 'This is no longer in the Trash'; end if;
end;
$$;

create function public.trash_list()
returns table (kind text, id uuid, label text, detail text, company_id uuid, deleted_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select 'employee', e.id, e.name, e.employee_number, e.company_id, e.deleted_at
    from public.employees e where e.deleted_at > now() - interval '30 days'
    union all
    select 'item', i.id, i.name, coalesce(i.serial, ''), i.company_id, i.deleted_at
    from public.items i where i.deleted_at > now() - interval '30 days'
    union all
    select 'supplier', s.id, s.name, '', null::uuid, s.deleted_at
    from public.suppliers s where s.deleted_at > now() - interval '30 days'
    union all
    select 'user', p.user_id, coalesce(nullif(p.display_name, ''), p.email), p.email, null::uuid, p.deleted_at
    from public.profiles p where p.deleted_at > now() - interval '30 days'
    order by 6 desc;
end;
$$;

create function public.trash_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit timestamptz := now() - interval '30 days';
  n integer := 0;
  c integer;
begin
  perform private.lifecycle_begin();
  perform set_config('app.quiet', 'on', true);
  delete from public.employees where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  delete from public.items where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  delete from public.suppliers s where s.deleted_at <= v_limit and not exists (select 1 from public.items i where i.supplier_id = s.id);
  get diagnostics c = row_count; n := n + c;
  return n;
end;
$$;

revoke all on function public.trash_item(uuid) from public, anon;
revoke all on function public.trash_supplier(uuid) from public, anon;
revoke all on function public.trash_user(uuid) from public, anon;
revoke all on function public.trash_restore(text, uuid) from public, anon;
revoke all on function public.trash_list() from public, anon;
revoke all on function public.trash_purge() from public, anon;
grant execute on function public.trash_item(uuid) to authenticated;
grant execute on function public.trash_supplier(uuid) to authenticated;
grant execute on function public.trash_user(uuid) to authenticated;
grant execute on function public.trash_restore(text, uuid) to authenticated;
grant execute on function public.trash_list() to authenticated;
grant execute on function public.trash_purge() to authenticated;

update public.custody_forms set original_number = number, number = 'N/A'
where issued_on < date '2027-01-01' and number <> 'N/A';

update public.custody_forms set from_import = true
where kind in ('acknowledgement', 'legacy') and status in ('draft', 'generated') and issued_on < date '2027-01-01'
  and linked_form_id is null and from_company_id is null;

update public.items i set status = 'assigned', company_id = f.company_id
from public.custody_items ci join public.custody_forms f on f.id = ci.custody_form_id
where ci.item_id = i.id and ci.line_status = 'live' and f.from_import and i.status = 'on_hold';

grant execute on all functions in schema private to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
