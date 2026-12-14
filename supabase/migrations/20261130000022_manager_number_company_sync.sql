select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

alter table public.employees add column manager_number text not null default '';
comment on column public.employees.manager_number is 'The personnel number of the employee''s manager, from Dynamics.';

drop function private.sync_rows(jsonb);
create function private.sync_rows(p_active jsonb)
returns table (company_id uuid, employee_number text, name text, email text, phone text, "position" text, department text,
               department_number text, job text, manager_name text, manager_number text, joined_on date)
language sql
stable
set search_path = ''
as $$
  select c.id, a.employee_number, a.name, a.email, a.phone, a."position", a.department, a.department_number, a.job, a.manager_name, a.manager_number, a.joined_on
  from jsonb_to_recordset(p_active) as a(company text, employee_number text, name text, email text, phone text, "position" text,
    department text, department_number text, job text, manager_name text, manager_number text, joined_on date)
  join public.companies c on lower(c.name) = lower(a.company)
  where coalesce(a.employee_number, '') <> '' and coalesce(trim(a.name), '') <> '';
$$;
revoke all on function private.sync_rows(jsonb) from public, anon, authenticated;

drop function public.dynamics_sync_apply(jsonb, jsonb, uuid);
create function public.dynamics_sync_apply(p_active jsonb, p_ended jsonb, p_actor uuid, p_company text default null)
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
  return v_details;
end;
$$;
revoke all on function public.dynamics_sync_apply(jsonb, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.dynamics_sync_apply(jsonb, jsonb, uuid, text) to service_role;
grant execute on all functions in schema private to service_role;

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
