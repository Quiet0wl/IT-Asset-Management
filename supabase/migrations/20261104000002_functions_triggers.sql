create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where user_id = (select auth.uid());
$$;

create or replace function private.actor_label()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(display_name, ''), email, '') from public.profiles where user_id = (select auth.uid());
$$;

revoke all on function private.app_role() from public, anon;
revoke all on function private.actor_label() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.app_role() to authenticated;
grant execute on function private.actor_label() to authenticated;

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
    (actor_id, actor_label, source, action, entity_type, entity_id, entity_label, company_id, employee_id, changes, details)
  select
    (select auth.uid()), coalesce(private.actor_label(), ''), p_source, p_action, p_entity_type, p_entity_id,
    coalesce(p_entity_label, ''), p_company_id, p_employee_id, p_changes, p_details
  where coalesce(current_setting('app.quiet', true), '') <> 'on';
$$;
revoke all on function private.log_activity(text, text, uuid, text, uuid, uuid, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function private.row_diff(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', p_old -> n.key, 'to', n.value)), '{}'::jsonb)
  from jsonb_each(p_new) n
  where n.key not in ('updated_at', 'created_at', 'serial_key', 'intake', 'generated_path', 'signed_path', 'template_path')
    and (p_old -> n.key) is distinct from n.value;
$$;

create or replace function private.entity_type(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table
    when 'companies' then 'company'
    when 'employees' then 'employee'
    when 'items' then 'item'
    when 'custody_forms' then 'custody_form'
    when 'profiles' then 'profile'
    else p_table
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
    when 'custody_forms' then p_row ->> 'number'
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
    v_action := 'deleted';
  else
    diff := private.row_diff(old_row, new_row);
    if diff = '{}'::jsonb then return null; end if;
    if tg_table_name = 'items' and (diff - 'status' - 'condition') = '{}'::jsonb then return null; end if;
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
revoke all on function private.log_row_change() from public, anon, authenticated;

create or replace function private.log_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
  emp public.employees;
  form_number text;
begin
  select * into it from public.items where id = new.item_id;
  select * into emp from public.employees where id = new.employee_id;
  if new.custody_form_id is not null then
    select number into form_number from public.custody_forms where id = new.custody_form_id;
  end if;

  if tg_op = 'INSERT' then
    perform private.log_activity(
      'assigned', 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, emp.id, 'user', null,
      jsonb_build_object('employee', emp.name, 'condition', new.condition_out, 'assigned_on', new.assigned_on, 'custody_number', form_number));
  elsif old.returned_on is null and new.returned_on is not null then
    perform private.log_activity(
      'returned', 'item', it.id, private.row_label('items', to_jsonb(it)), it.company_id, emp.id,
      case when new.return_reason = 'employee_left' then 'system' else 'user' end, null,
      jsonb_build_object('employee', emp.name, 'condition', new.condition_in, 'returned_on', new.returned_on, 'reason', new.return_reason));
  end if;
  return null;
end;
$$;
revoke all on function private.log_assignment() from public, anon, authenticated;

create or replace function private.sync_item_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.items set status = 'assigned', condition = new.condition_out
    where id = new.item_id and status <> 'retired';
  elsif old.returned_on is null and new.returned_on is not null then
    update public.items
    set status = case when exists (select 1 from public.assignments a where a.item_id = new.item_id and a.returned_on is null) then 'assigned' else 'in_stock' end,
        condition = coalesce(new.condition_in, condition)
    where id = new.item_id and status <> 'retired';
  end if;
  return null;
end;
$$;
revoke all on function private.sync_item_status() from public, anon, authenticated;

create or replace function private.on_employee_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.assignments a
  set returned_on = new.left_on,
      return_reason = 'employee_left',
      condition_in = i.condition
  from public.items i
  where i.id = a.item_id and a.employee_id = new.id and a.returned_on is null;
  return null;
end;
$$;
revoke all on function private.on_employee_left() from public, anon, authenticated;

create or replace function private.log_custody_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
  form public.custody_forms;
begin
  select * into it from public.items where id = new.item_id;
  select * into form from public.custody_forms where id = new.custody_form_id;
  perform private.log_activity(
    case new.link_source when 'auto_serial' then 'auto_linked' when 'auto_created' then 'auto_linked' else 'custody_item_linked' end,
    'custody_form', form.id, form.number, form.company_id, form.employee_id,
    case when new.link_source in ('auto_serial', 'auto_created') then 'system' else 'user' end, null,
    jsonb_build_object('item_id', it.id, 'item', private.row_label('items', to_jsonb(it)), 'link_source', new.link_source));
  return null;
end;
$$;
revoke all on function private.log_custody_item() from public, anon, authenticated;

create or replace function private.next_custody_number()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  y smallint := extract(year from current_date);
  n integer;
begin
  insert into public.custody_counters (year, last) values (y, 1)
  on conflict (year) do update set last = public.custody_counters.last + 1
  returning last into n;
  return format('CF-%s-%s', y, lpad(n::text, 4, '0'));
end;
$$;
revoke all on function private.next_custody_number() from public, anon;
grant execute on function private.next_custody_number() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['companies', 'profiles', 'employees', 'items', 'custody_forms'] loop
    execute format('create trigger set_updated_at_%1$s before update on public.%1$I for each row execute function private.set_updated_at()', t);
    execute format('create trigger log_%1$s after insert or update or delete on public.%1$I for each row execute function private.log_row_change()', t);
  end loop;
end;
$$;

create trigger sync_item_status after insert or update of returned_on on public.assignments
  for each row execute function private.sync_item_status();
create trigger log_assignment after insert or update of returned_on on public.assignments
  for each row execute function private.log_assignment();
create trigger on_employee_left after update of status on public.employees
  for each row when (old.status <> 'left' and new.status = 'left') execute function private.on_employee_left();
create trigger log_custody_item after insert on public.custody_items
  for each row execute function private.log_custody_item();
