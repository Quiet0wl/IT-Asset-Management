select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

create function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_owner from public.profiles p
                   where p.user_id = (select auth.uid()) and not p.must_change_password and p.deleted_at is null), false);
$$;
revoke all on function private.is_owner() from public, anon;
grant execute on function private.is_owner() to authenticated;

create table public.custody_old_numbers (
  form_id uuid primary key references public.custody_forms (id) on delete cascade,
  number  text not null
);
comment on table public.custody_old_numbers is 'The number a document dated before 2027 had before it became N/A. The owner account only.';
insert into public.custody_old_numbers (form_id, number)
select id, original_number from public.custody_forms where original_number is not null;
alter table public.custody_forms drop column original_number;

alter table public.custody_old_numbers enable row level security;
grant select on public.custody_old_numbers to authenticated;
grant select, insert, update, delete on public.custody_old_numbers to service_role;
create policy "old numbers: the owner reads" on public.custody_old_numbers
  for select to authenticated
  using ((select private.is_owner()));

alter table public.custody_forms
  add column deleted_at       timestamptz,
  add column created_by       uuid default auth.uid(),
  add column cancelled_number text;
comment on column public.custody_forms.cancelled_number is 'The number a document had until it was cancelled before its signed copy came; that number is free again.';
create index custody_forms_trash_idx on public.custody_forms (deleted_at) where deleted_at is not null;

drop policy "custody_forms: signed-in users with a role can read" on public.custody_forms;
create policy "custody_forms: read by role" on public.custody_forms
  for select to authenticated
  using (deleted_at is null and (
    ((select private.app_role()) = 'admin' and (
      (select private.is_owner())
      or not (from_import and status in ('draft', 'generated') and issued_on < date '2027-01-01')
      or (created_by = (select auth.uid()) and not imported)))
    or ((select private.app_role()) = 'viewer' and status in ('signed', 'void'))));

drop policy "custody_items: signed-in users with a role can read" on public.custody_items;
create policy "custody_items: read with their document" on public.custody_items
  for select to authenticated
  using (exists (select 1 from public.custody_forms f where f.id = custody_form_id));

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and not p.prosecdef and p.prosrc like '%private.lifecycle_begin()%'
  loop
    execute format('alter function %s security definer', f.signature);
  end loop;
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
     or new.signed_on is distinct from old.signed_on or new.deleted_at is distinct from old.deleted_at
     or new.created_by is distinct from old.created_by or new.cancelled_number is distinct from old.cancelled_number then
    raise exception 'This part of a document cannot be edited.';
  end if;
  return new;
end;
$$;

create or replace function private.row_label(p_table text, p_row jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table
    when 'items' then trim(concat_ws(' ', p_row ->> 'name', nullif(p_row ->> 'serial', '')))
    when 'custody_forms' then coalesce(nullif(p_row ->> 'number', 'N/A'), p_row ->> 'cancelled_number', p_row ->> 'number')
    when 'profiles' then coalesce(nullif(p_row ->> 'display_name', ''), p_row ->> 'email')
    else p_row ->> 'name'
  end;
$$;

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
    if tg_table_name in ('employees', 'items', 'suppliers', 'profiles', 'custody_forms') and ((old_row ->> 'deleted_at') is null) <> ((new_row ->> 'deleted_at') is null) then
      perform private.log_activity(case when new_row ->> 'deleted_at' is null then 'restored' else 'trashed' end,
        private.entity_type(tg_table_name), entity_id, private.row_label(tg_table_name, row_data), company_id, employee_id, 'user', null, null);
      return null;
    end if;
    diff := private.row_diff(old_row, new_row);
    if diff = '{}'::jsonb then return null; end if;
    if tg_table_name = 'items' and (diff - 'status' - 'condition' - 'company_id') = '{}'::jsonb then return null; end if;
    if tg_table_name = 'employees' and (diff - 'hr_inactive' - 'hr_inactive_on' - 'hr_kept_at') = '{}'::jsonb then
      if (new_row ->> 'hr_inactive') = (old_row ->> 'hr_inactive') then return null; end if;
      perform private.log_activity(
        case when (new_row ->> 'hr_inactive')::boolean then 'hr_marked_inactive'
             when new_row ->> 'hr_kept_at' is not null and old_row ->> 'hr_kept_at' is null then 'hr_kept_active'
             else 'hr_mark_cleared' end,
        'employee', entity_id, private.row_label(tg_table_name, row_data), company_id, employee_id, 'user', null,
        case when new_row ->> 'hr_inactive_on' is not null then jsonb_build_object('ended_on', new_row ->> 'hr_inactive_on') end);
      return null;
    end if;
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

create table private.free_document_numbers (
  company_id uuid not null references public.companies (id) on delete cascade,
  series     text not null,
  year       smallint not null,
  n          integer not null,
  primary key (company_id, series, year, n)
);
alter table private.free_document_numbers enable row level security;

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
  insert into public.custody_counters (company_id, series, year, last) values (p_company_id, v_series, y, 0)
  on conflict (company_id, series, year) do update set last = public.custody_counters.last
  returning last into n;
  delete from private.free_document_numbers f
  where f.company_id = p_company_id and f.series = v_series and f.year = y
    and f.n = (select min(x.n) from private.free_document_numbers x where x.company_id = p_company_id and x.series = v_series and x.year = y)
  returning f.n into n;
  if not found then
    update public.custody_counters set last = last + 1 where company_id = p_company_id and series = v_series and year = y returning last into n;
  end if;
  return case v_series when 'ACK' then format('%s-%s-%s', v_code, y, lpad(n::text, 4, '0'))
                       else format('%s-%s-%s-%s', v_code, v_series, y, lpad(n::text, 4, '0')) end;
end;
$$;

create function private.release_document_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m text[];
begin
  if new.status = 'void' and old.status in ('draft', 'generated') and new.number <> 'N/A' then
    m := regexp_match(new.number, '-(\d{4})-(\d+)$');
    if m is not null then
      insert into private.free_document_numbers (company_id, series, year, n)
      values (new.company_id, case new.kind when 'return' then 'RT' when 'clearance' then 'CL' when 'legacy' then 'LG' else 'ACK' end, m[1]::smallint, m[2]::integer)
      on conflict do nothing;
    end if;
    new.cancelled_number := new.number;
    new.number := 'N/A';
  end if;
  return new;
end;
$$;
revoke all on function private.release_document_number() from public, anon, authenticated;
create trigger release_document_number before update on public.custody_forms
  for each row execute function private.release_document_number();

create function private.guard_item_serial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := nullif(upper(regexp_replace(coalesce(new.serial, ''), '[^A-Za-z0-9]', '', 'g')), '');
  other public.items;
  v_place text;
begin
  if v_key is null then return new; end if;
  if tg_op = 'UPDATE' and v_key is not distinct from old.serial_key then return new; end if;
  select * into other from public.items i where i.serial_key = v_key and i.id <> new.id order by (i.deleted_at is null) desc, i.created_at limit 1;
  if not found then return new; end if;
  v_place := case
    when other.company_id is not null then (select c.name from public.companies c where c.id = other.company_id)
    when other.supplier_id is not null then 'Unpaid stock'
    else 'the stock with no company' end;
  if other.deleted_at is not null then
    raise exception 'Serial number % already belongs to % in % (deleted: it is in Settings, Recovery).', new.serial, other.name, v_place;
  end if;
  raise exception 'Serial number % already belongs to % in %.', new.serial, other.name, v_place;
end;
$$;
revoke all on function private.guard_item_serial() from public, anon, authenticated;
create trigger guard_item_serial before insert or update of serial on public.items
  for each row execute function private.guard_item_serial();

drop function public.take_back_items(uuid[], date);
create function public.take_back_items(p_item_ids uuid[], p_on date default current_date, p_conditions jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item_id uuid;
  it public.items;
  a public.assignments;
  v_condition text;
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
    if p_conditions is null then
      perform private.settle_condition(v_item_id, p_on);
    else
      v_condition := p_conditions ->> v_item_id::text;
      if v_condition is null or v_condition not in ('new', 'used') then raise exception 'Choose the condition % comes back in', it.name; end if;
      if v_condition = 'new' and it.condition <> 'new' then raise exception '% is Used: it cannot come back New', it.name; end if;
      update public.items set condition = v_condition where id = v_item_id and condition <> v_condition;
    end if;
    perform private.close_assignment(v_item_id, p_on, 'manual');
    perform private.set_item_state(v_item_id, 'in_stock', a.employee_id, a.employee_name, null);
    if a.employee_id is not null then perform private.void_empty_acknowledgements(a.employee_id); end if;
  end loop;
end;
$$;
revoke all on function public.take_back_items(uuid[], date, jsonb) from public, anon;
grant execute on function public.take_back_items(uuid[], date, jsonb) to authenticated;

create or replace function public.maintenance_to_stock(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
begin
  perform private.lifecycle_begin();
  c := private.open_maintenance_case(p_case_id);
  if c.list = 'repairable' then
    select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = c.item_id and a.returned_on is null;
    if found then
      perform private.release_ack_line(c.item_id, current_date, null);
      perform private.close_assignment(c.item_id, current_date, 'manual');
      if v_employee_id is not null then perform private.void_empty_acknowledgements(v_employee_id); end if;
    end if;
  end if;
  update public.items set status = 'in_stock' where id = c.item_id;
  update public.maintenance_cases set closed_on = current_date where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'back_to_stock', v_employee_id, jsonb_build_object('employee', coalesce(v_employee, '')));
  return c;
end;
$$;

create function private.undo_signed(p_form public.custody_forms)
returns void
language plpgsql
set search_path = ''
as $$
declare
  line record;
  it public.items;
  emp public.employees;
  a public.assignments;
begin
  if p_form.from_company_id is not null then
    raise exception 'The signed copy of a company transfer cannot be removed or cancelled: the employee and the items have already moved to the new company.';
  end if;
  if p_form.linked_form_id is not null then
    raise exception 'This document is one half of a transfer made with a return form: its signed copy cannot be removed or cancelled.';
  end if;

  if p_form.kind in ('acknowledgement', 'legacy') then
    if p_form.superseded_by_form_id is not null then
      raise exception 'This acknowledgement was replaced by a company transfer: its signed copy cannot be removed or cancelled.';
    end if;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = p_form.id and ci.line_status = 'live' loop
      select * into it from public.items where id = line.item_id;
      if it.status <> 'assigned' or it.deleted_at is not null then
        raise exception '% has moved on since the signed copy was uploaded (it is %). Settle it first.', it.name, replace(it.status, '_', ' ');
      end if;
      if not p_form.from_import then
        perform private.set_item_state(line.item_id, 'on_hold', p_form.employee_id, p_form.employee_name, p_form.number);
      end if;
    end loop;

  else
    select * into emp from public.employees where id = p_form.employee_id and deleted_at is null;
    if not found then raise exception 'The employee of this document no longer exists'; end if;
    if p_form.kind = 'clearance' then
      if emp.status = 'left' then update public.employees set status = 'active', left_on = null where id = emp.id; end if;
    elsif emp.status <> 'active' then
      raise exception '% is inactive: the items cannot go back to them', emp.name;
    end if;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = p_form.id and ci.released_by_form_id = p_form.id loop
      select * into it from public.items where id = line.item_id;
      if it.status <> 'in_stock' or it.deleted_at is not null or it.company_id is distinct from p_form.company_id then
        raise exception '% has moved on since the signed copy was uploaded (it is %). Settle it first.', it.name,
          case when it.deleted_at is not null then 'deleted' when it.company_id is distinct from p_form.company_id then 'in another stock' else replace(it.status, '_', ' ') end;
      end if;
      select * into a from public.assignments x
      where x.item_id = line.item_id and x.employee_id = p_form.employee_id and x.returned_on = p_form.signed_on and x.return_reason in ('manual', 'clearance')
      order by x.created_at desc limit 1;
      if not found then raise exception 'The record of who held % was not found', it.name; end if;
      update public.assignments x set returned_on = null, return_reason = null, condition_in = null,
        custody_form_id = (select f.id from public.custody_forms f where f.id = x.custody_form_id and f.status <> 'void' and f.deleted_at is null)
      where x.id = a.id;
      update public.custody_items ci set line_status = 'live', released_on = null, released_by_form_id = null
      where ci.item_id = line.item_id and ci.released_by_form_id = p_form.id
        and exists (select 1 from public.custody_forms f where f.id = ci.custody_form_id and (f.id = p_form.id or (f.status <> 'void' and f.deleted_at is null)));
      perform private.set_item_state(line.item_id, 'pending_return', emp.id, emp.name, p_form.number);
    end loop;
  end if;
end;
$$;
revoke all on function private.undo_signed(public.custody_forms) from public, anon, authenticated;

create function private.log_document_event(p_form public.custody_forms, p_action text)
returns void
language sql
set search_path = ''
as $$
  select private.log_activity(p_action, 'custody_form', p_form.id, p_form.number, p_form.company_id, p_form.employee_id, 'user', null, null);
$$;
revoke all on function private.log_document_event(public.custody_forms, text) from public, anon, authenticated;

create function public.unsign_document(p_form_id uuid)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
  v_quiet text := coalesce(current_setting('app.quiet', true), '');
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id and deleted_at is null for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status <> 'signed' then raise exception 'This document has no signed copy'; end if;
  perform private.undo_signed(form);
  perform set_config('app.quiet', 'on', true);
  update public.custody_forms set status = case when generated_path is null then 'draft' else 'generated' end, signed_path = null, signed_on = null
  where id = form.id returning * into form;
  perform set_config('app.quiet', v_quiet, true);
  perform private.log_document_event(form, 'signed_copy_removed');
  return form;
end;
$$;
revoke all on function public.unsign_document(uuid) from public, anon;
grant execute on function public.unsign_document(uuid) to authenticated;

create function public.replace_signed_copy(p_form_id uuid, p_file_path text)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
  v_quiet text := coalesce(current_setting('app.quiet', true), '');
begin
  perform private.lifecycle_begin();
  if coalesce(p_file_path, '') = '' then raise exception 'The new file is missing'; end if;
  select * into form from public.custody_forms where id = p_form_id and deleted_at is null for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status <> 'signed' then raise exception 'This document has no signed copy'; end if;
  perform set_config('app.quiet', 'on', true);
  update public.custody_forms set signed_path = p_file_path where id = form.id returning * into form;
  perform set_config('app.quiet', v_quiet, true);
  perform private.log_document_event(form, 'signed_copy_replaced');
  return form;
end;
$$;
revoke all on function public.replace_signed_copy(uuid, text) from public, anon;
grant execute on function public.replace_signed_copy(uuid, text) to authenticated;

create function private.give_back_to_previous(p_item_id uuid, p_form public.custody_forms, p_since date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  it public.items;
  prev public.assignments;
  emp public.employees;
  old_form public.custody_forms;
begin
  select * into it from public.items where id = p_item_id;
  select * into prev from public.assignments a
  where a.item_id = p_item_id and a.returned_on is not null and a.custody_form_id is distinct from p_form.id
  order by a.created_at desc limit 1;
  if not found or prev.return_reason <> 'transfer' or prev.returned_on <> p_since then
    raise exception '% did not come from a transfer: it can only go back to stock', it.name;
  end if;
  select * into emp from public.employees where id = prev.employee_id;
  if not found or emp.deleted_at is not null or emp.status <> 'active' then
    raise exception 'The previous holder of % is inactive or deleted: it can only go back to stock', it.name;
  end if;
  update public.assignments set returned_on = null, return_reason = null, condition_in = null where id = prev.id;
  if prev.custody_form_id is not null then
    select * into old_form from public.custody_forms where id = prev.custody_form_id;
    if old_form.status = 'void' or old_form.deleted_at is not null then
      update public.assignments set custody_form_id = null where id = prev.id;
    else
      update public.custody_items set line_status = 'live', released_on = null, released_by_form_id = null
      where custody_form_id = old_form.id and item_id = p_item_id;
    end if;
  end if;
  perform private.set_item_state(p_item_id, 'assigned', emp.id, emp.name, p_form.number);
  perform private.log_item_event(p_item_id, 'returned_to_holder', emp.id,
    jsonb_build_object('employee', emp.name, 'from_employee', p_form.employee_name, 'document', p_form.number));
end;
$$;
revoke all on function private.give_back_to_previous(uuid, public.custody_forms, date) from public, anon, authenticated;

drop function public.cancel_document(uuid);
create function public.cancel_document(p_form_id uuid, p_destinations jsonb default null)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
  linked public.custody_forms;
  line record;
  v_destination text;
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id and deleted_at is null for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status = 'void' then return form; end if;
  if form.status = 'signed' then perform private.undo_signed(form); end if;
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
      for line in select ci.item_id, a.assigned_on from public.custody_items ci
                  left join public.assignments a on a.item_id = ci.item_id and a.returned_on is null
                  where ci.custody_form_id = form.id and ci.line_status = 'live' loop
        v_destination := coalesce(p_destinations ->> line.item_id::text, 'stock');
        if v_destination not in ('stock', 'previous') then raise exception 'Unknown destination'; end if;
        perform private.close_assignment(line.item_id, current_date, 'cancelled');
        update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id and item_id = line.item_id;
        if v_destination = 'previous' then
          perform private.give_back_to_previous(line.item_id, form, line.assigned_on);
        else
          perform private.set_item_state(line.item_id, 'in_stock', form.employee_id, form.employee_name, form.number);
        end if;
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
revoke all on function public.cancel_document(uuid, jsonb) from public, anon;
grant execute on function public.cancel_document(uuid, jsonb) to authenticated;

create function public.trash_document(p_form_id uuid, p_destinations jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id and deleted_at is null for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status <> 'void' then perform public.cancel_document(p_form_id, p_destinations); end if;
  update public.custody_forms set deleted_at = now() where id = p_form_id;
end;
$$;
revoke all on function public.trash_document(uuid, jsonb) from public, anon;
grant execute on function public.trash_document(uuid, jsonb) to authenticated;

create table private.company_documents_trash (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  kind         text not null,
  file_path    text not null,
  file_name    text not null,
  content_type text not null,
  size_bytes   bigint not null,
  uploaded_at  timestamptz not null,
  deleted_at   timestamptz not null default now()
);
alter table private.company_documents_trash enable row level security;

create function public.trash_company_document(p_company_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  doc public.company_documents;
begin
  perform private.require_admin();
  delete from public.company_documents where company_id = p_company_id and kind = p_kind returning * into doc;
  if not found then raise exception 'The document was not found. Reload the page.'; end if;
  insert into private.company_documents_trash (company_id, kind, file_path, file_name, content_type, size_bytes, uploaded_at)
  values (doc.company_id, doc.kind, doc.file_path, doc.file_name, doc.content_type, doc.size_bytes, doc.uploaded_at);
  perform private.log_activity('trashed', 'company_document', doc.company_id, doc.kind, doc.company_id, null, 'user', null, jsonb_build_object('file', doc.file_name));
end;
$$;
revoke all on function public.trash_company_document(uuid, text) from public, anon;
grant execute on function public.trash_company_document(uuid, text) to authenticated;

create or replace function public.trash_restore(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit timestamptz := now() - interval '30 days';
  doc private.company_documents_trash;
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
  elsif p_kind = 'document' then
    perform set_config('app.lifecycle', 'on', true);
    update public.custody_forms set deleted_at = null where id = p_id and deleted_at > v_limit;
  elsif p_kind = 'company_document' then
    select * into doc from private.company_documents_trash where id = p_id and deleted_at > v_limit;
    if found then
      if exists (select 1 from public.company_documents c where c.company_id = doc.company_id and c.kind = doc.kind) then
        raise exception 'This company has a newer document of this kind. Delete that one first, then restore this one.';
      end if;
      insert into public.company_documents (company_id, kind, file_path, file_name, content_type, size_bytes, uploaded_at)
      values (doc.company_id, doc.kind, doc.file_path, doc.file_name, doc.content_type, doc.size_bytes, doc.uploaded_at);
      perform private.log_activity('restored', 'company_document', doc.company_id, doc.kind, doc.company_id, null, 'user', null, jsonb_build_object('file', doc.file_name));
      delete from private.company_documents_trash where id = p_id;
    end if;
  else
    raise exception 'Unknown kind of record';
  end if;
  if not found then raise exception 'This is no longer in the Trash'; end if;
end;
$$;

create or replace function public.trash_list()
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
    union all
    select 'document', f.id, coalesce(nullif(f.number, 'N/A'), f.cancelled_number, to_char(f.issued_on, 'DD/MM/YYYY')), f.employee_name, f.company_id, f.deleted_at
    from public.custody_forms f where f.deleted_at > now() - interval '30 days'
    union all
    select 'company_document', d.id, d.kind, d.file_name, d.company_id, d.deleted_at
    from private.company_documents_trash d where d.deleted_at > now() - interval '30 days'
    order by 6 desc;
end;
$$;

drop function public.trash_purge();
create function public.trash_purge()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit timestamptz := now() - interval '30 days';
  n integer := 0;
  c integer;
  v_files jsonb;
begin
  perform private.lifecycle_begin();
  perform set_config('app.quiet', 'on', true);
  select coalesce(jsonb_agg(jsonb_build_object('bucket', x.bucket, 'path', x.path)), '[]'::jsonb) into v_files from (
    select 'custody' as bucket, f.generated_path as path from public.custody_forms f where f.deleted_at <= v_limit and f.generated_path is not null
    union all
    select 'custody', f.signed_path from public.custody_forms f where f.deleted_at <= v_limit and f.signed_path is not null
    union all
    select 'company-documents', d.file_path from private.company_documents_trash d where d.deleted_at <= v_limit
  ) x;
  delete from public.employees where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  delete from public.items where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  delete from public.suppliers s where s.deleted_at <= v_limit and not exists (select 1 from public.items i where i.supplier_id = s.id);
  get diagnostics c = row_count; n := n + c;
  delete from public.custody_forms where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  delete from private.company_documents_trash where deleted_at <= v_limit;
  get diagnostics c = row_count; n := n + c;
  return jsonb_build_object('removed', n, 'files', v_files);
end;
$$;
revoke all on function public.trash_purge() from public, anon;
grant execute on function public.trash_purge() to authenticated;

create or replace function public.dynamics_sync_apply(p_active jsonb, p_ended jsonb, p_actor uuid, p_company text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  emp public.employees;
  v_batch bigint;
  v_source text := case when p_actor is null then 'system' else 'user' end;
  v_trash integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_details jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('nukhbawi.dynamics_sync')) then
    raise exception 'Another sync is running. Try again in a minute.';
  end if;
  if jsonb_typeof(p_active) is distinct from 'array' or jsonb_array_length(p_active) = 0 then
    raise exception 'Dynamics returned no employee of %, so nothing was changed.', coalesce(p_company, 'the 11 companies');
  end if;

  if p_company is not null and (
    not exists (select 1 from public.companies c where lower(c.name) = lower(p_company))
    or exists (select 1 from jsonb_to_recordset(p_active) as a(company text) where lower(a.company) is distinct from lower(p_company))
  ) then
    raise exception 'A sync of % can only bring in employees of %.', p_company, p_company;
  end if;

  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform set_config('app.source', v_source, true);
  insert into public.activity_log (actor_id, actor_label, source, action, entity_type, entity_label, details)
  values (p_actor, coalesce(private.actor_label(), ''), v_source, 'synced', 'sync', '', '{}'::jsonb)
  returning id into v_batch;
  perform set_config('app.batch_id', v_batch::text, true);

  for r in select * from private.sync_rows(p_active) loop
    select * into emp from public.employees where company_id = r.company_id and employee_number = r.employee_number;
    if not found then
      insert into public.employees (company_id, employee_number, name, email, phone, position, department, department_number, job, manager_name, manager_number, joined_on)
      values (r.company_id, r.employee_number, r.name, coalesce(r.email, ''), coalesce(r.phone, ''), coalesce(r.position, ''), coalesce(r.department, ''),
              coalesce(r.department_number, ''), coalesce(r.job, ''), coalesce(r.manager_name, ''), coalesce(r.manager_number, ''), r.joined_on);
    elsif emp.deleted_at is not null then
      v_trash := v_trash + 1;
      v_skipped := v_skipped || jsonb_build_object('name', r.name, 'employee_number', r.employee_number,
        'company', (select c.name from public.companies c where c.id = r.company_id), 'reason', 'It is in Recovery: deleted in the site.');
    else
      update public.employees e
      set name = r.name, email = coalesce(r.email, ''), phone = coalesce(r.phone, ''), position = coalesce(r.position, ''),
          department = coalesce(r.department, ''), department_number = coalesce(r.department_number, ''), job = coalesce(r.job, ''),
          manager_name = coalesce(r.manager_name, ''), manager_number = coalesce(r.manager_number, ''), joined_on = r.joined_on
      where e.id = emp.id
        and (e.name, e.email, e.phone, e.position, e.department, e.department_number, e.job, e.manager_name, e.manager_number, e.joined_on)
            is distinct from
            (r.name, coalesce(r.email, ''), coalesce(r.phone, ''), coalesce(r.position, ''), coalesce(r.department, ''),
             coalesce(r.department_number, ''), coalesce(r.job, ''), coalesce(r.manager_name, ''), coalesce(r.manager_number, ''), r.joined_on);
      if emp.hr_inactive or emp.hr_kept_at is not null then
        update public.employees set hr_inactive = false, hr_inactive_on = null, hr_kept_at = null where id = emp.id;
      end if;
    end if;
  end loop;

  update public.employees e
  set hr_inactive = true,
      hr_inactive_on = (
        select max(x.ended_on)
        from jsonb_to_recordset(coalesce(p_ended, '[]'::jsonb)) as x(company text, employee_number text, ended_on date)
        join public.companies c on lower(c.name) = lower(x.company)
        where c.id = e.company_id and x.employee_number = e.employee_number)
  where e.status = 'active' and e.deleted_at is null and e.employee_number <> '' and not e.hr_inactive and e.hr_kept_at is null
    and e.company_id in (select s.company_id from private.sync_rows(p_active) s)
    and not exists (select 1 from private.sync_rows(p_active) s where s.company_id = e.company_id and s.employee_number = e.employee_number);

  select v_skipped || coalesce(jsonb_agg(jsonb_build_object('name', coalesce(x.name, ''), 'employee_number', x.employee_number,
    'company', c.name, 'reason', 'Its employment has ended.') order by c.name, x.employee_number), '[]'::jsonb)
  into v_skipped
  from jsonb_to_recordset(coalesce(p_ended, '[]'::jsonb)) as x(company text, employee_number text, ended_on date, name text)
  join public.companies c on lower(c.name) = lower(x.company)
  where not exists (select 1 from public.employees e where e.company_id = c.id and e.employee_number = x.employee_number);

  select jsonb_build_object(
    'added', count(*) filter (where entity_type = 'employee' and action = 'created'),
    'updated', count(*) filter (where entity_type = 'employee' and action = 'updated'),
    'marked', count(*) filter (where action = 'hr_marked_inactive'),
    'cleared', count(*) filter (where action = 'hr_mark_cleared'),
    'in_trash', v_trash,
    'read', jsonb_array_length(p_active),
    'company', p_company)
  into v_details
  from public.activity_log where batch_id = v_batch;
  update public.activity_log set occurred_at = now(), details = v_details where id = v_batch;
  return v_details || jsonb_build_object('skipped', v_skipped);
end;
$$;

grant execute on all functions in schema private to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
