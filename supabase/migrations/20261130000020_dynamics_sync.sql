select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

alter table public.employees
  add column hr_inactive boolean not null default false,
  add column hr_inactive_on date,
  add column hr_kept_at timestamptz;
create index employees_hr_inactive_idx on public.employees (company_id) where hr_inactive;

create or replace function private.actor_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.uid()), nullif(current_setting('app.actor_id', true), '')::uuid);
$$;
revoke all on function private.actor_id() from public, anon;
grant execute on function private.actor_id() to authenticated;

create or replace function private.actor_label()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(display_name, ''), email, '') from public.profiles where user_id = private.actor_id();
$$;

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
    private.actor_id(), coalesce(private.actor_label(), ''), coalesce(nullif(current_setting('app.source', true), ''), p_source), p_action,
    p_entity_type, p_entity_id, coalesce(p_entity_label, ''), p_company_id, p_employee_id, p_changes, p_details,
    coalesce(nullif(current_setting('app.batch_id', true), '')::bigint,
      (select b.batch_id from private.import_batches b where b.actor_id = (select auth.uid()) and b.started_at > now() - interval '6 hours'))
  where coalesce(current_setting('app.quiet', true), '') <> 'on';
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
    if tg_table_name in ('employees', 'items', 'suppliers', 'profiles') and ((old_row ->> 'deleted_at') is null) <> ((new_row ->> 'deleted_at') is null) then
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

create function private.sync_rows(p_active jsonb)
returns table (company_id uuid, employee_number text, name text, email text, phone text, "position" text, department text,
               department_number text, job text, manager_name text, joined_on date)
language sql
stable
set search_path = ''
as $$
  select c.id, a.employee_number, a.name, a.email, a.phone, a."position", a.department, a.department_number, a.job, a.manager_name, a.joined_on
  from jsonb_to_recordset(p_active) as a(company text, employee_number text, name text, email text, phone text, "position" text,
    department text, department_number text, job text, manager_name text, joined_on date)
  join public.companies c on lower(c.name) = lower(a.company)
  where coalesce(a.employee_number, '') <> '' and coalesce(trim(a.name), '') <> '';
$$;
revoke all on function private.sync_rows(jsonb) from public, anon, authenticated;

create function public.dynamics_sync_apply(p_active jsonb, p_ended jsonb, p_actor uuid)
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
  v_details jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('nukhbawi.dynamics_sync')) then
    raise exception 'Another sync is running. Try again in a minute.';
  end if;
  if jsonb_typeof(p_active) is distinct from 'array' or jsonb_array_length(p_active) = 0 then
    raise exception 'Dynamics returned no employee of the 11 companies, so nothing was changed.';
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
      insert into public.employees (company_id, employee_number, name, email, phone, position, department, department_number, job, manager_name, joined_on)
      values (r.company_id, r.employee_number, r.name, coalesce(r.email, ''), coalesce(r.phone, ''), coalesce(r.position, ''), coalesce(r.department, ''),
              coalesce(r.department_number, ''), coalesce(r.job, ''), coalesce(r.manager_name, ''), r.joined_on);
    elsif emp.deleted_at is not null then
      v_trash := v_trash + 1;
    else
      update public.employees e
      set name = r.name, email = coalesce(r.email, ''), phone = coalesce(r.phone, ''), position = coalesce(r.position, ''),
          department = coalesce(r.department, ''), department_number = coalesce(r.department_number, ''), job = coalesce(r.job, ''),
          manager_name = coalesce(r.manager_name, ''), joined_on = r.joined_on
      where e.id = emp.id
        and (e.name, e.email, e.phone, e.position, e.department, e.department_number, e.job, e.manager_name, e.joined_on)
            is distinct from
            (r.name, coalesce(r.email, ''), coalesce(r.phone, ''), coalesce(r.position, ''), coalesce(r.department, ''),
             coalesce(r.department_number, ''), coalesce(r.job, ''), coalesce(r.manager_name, ''), r.joined_on);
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

  select jsonb_build_object(
    'added', count(*) filter (where entity_type = 'employee' and action = 'created'),
    'updated', count(*) filter (where entity_type = 'employee' and action = 'updated'),
    'marked', count(*) filter (where action = 'hr_marked_inactive'),
    'cleared', count(*) filter (where action = 'hr_mark_cleared'),
    'in_trash', v_trash,
    'read', jsonb_array_length(p_active))
  into v_details
  from public.activity_log where batch_id = v_batch;
  update public.activity_log set occurred_at = now(), details = v_details where id = v_batch;
  return v_details;
end;
$$;

create function public.dynamics_sync_failed(p_reason text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  insert into public.activity_log (actor_id, actor_label, source, action, entity_type, entity_label, details)
  values (p_actor, coalesce(private.actor_label(), ''), case when p_actor is null then 'system' else 'user' end, 'sync_failed', 'sync', '',
          jsonb_build_object('reason', left(coalesce(p_reason, ''), 1000)));
end;
$$;

create function public.dynamics_sync_key_valid(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_key, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'dynamics_sync_key' and decrypted_secret = p_key);
$$;

revoke all on function public.dynamics_sync_apply(jsonb, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.dynamics_sync_failed(text, uuid) from public, anon, authenticated;
revoke all on function public.dynamics_sync_key_valid(text) from public, anon, authenticated;
grant execute on function public.dynamics_sync_apply(jsonb, jsonb, uuid) to service_role;
grant execute on function public.dynamics_sync_failed(text, uuid) to service_role;
grant execute on function public.dynamics_sync_key_valid(text) to service_role;

create function public.hr_approve_inactive(p_employee_id uuid, p_on date default current_date)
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
  if not emp.hr_inactive then raise exception 'This employee is not marked inactive from HR'; end if;
  if emp.status = 'left' then raise exception 'This employee is already inactive'; end if;
  perform private.release_employee(emp, coalesce(p_on, current_date), 'employee_left', false);
  update public.employees set status = 'left', left_on = coalesce(p_on, current_date), hr_inactive = false, hr_inactive_on = null
  where id = emp.id returning * into emp;
  return emp;
end;
$$;

create function public.hr_keep_active(p_employee_id uuid)
returns public.employees
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.require_admin();
  update public.employees set hr_inactive = false, hr_inactive_on = null, hr_kept_at = now()
  where id = p_employee_id and hr_inactive and deleted_at is null
  returning * into emp;
  if not found then raise exception 'This employee is not marked inactive from HR'; end if;
  return emp;
end;
$$;

revoke all on function public.hr_approve_inactive(uuid, date) from public, anon;
revoke all on function public.hr_keep_active(uuid) from public, anon;
grant execute on function public.hr_approve_inactive(uuid, date) to authenticated;
grant execute on function public.hr_keep_active(uuid) to authenticated;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'dynamics_sync_key') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'dynamics_sync_key',
      'Sent by the daily Dynamics sync to the dynamics-sync edge function');
  end if;
end;
$$;

select cron.schedule('dynamics-employee-sync', '0 9 * * *', $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/dynamics-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'dynamics_sync_key')),
    body := '{"scheduled": true}'::jsonb
  );
$cron$);

grant execute on all functions in schema private to service_role;

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
