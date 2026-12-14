select set_config('app.quiet', 'on', false);

alter table public.companies
  add column code        text,
  add column logo_path   text,
  add column header_text text not null default '',
  add column legal_name  text not null default '',
  add column address     text not null default '';

update public.companies set code = left(upper(regexp_replace(name, '[^A-Za-z0-9]', '', 'g')), 10);

alter table public.companies
  alter column code set not null,
  add constraint companies_code_format check (code ~ '^[A-Z0-9]{2,10}$'),
  add constraint companies_code_unique unique (code),
  drop column template_path;

update public.companies
set header_text = 'Nukhbawi Group', logo_path = 'builtin/nukhbawi.png'
where name = 'Nukhbawi';

alter table public.employees
  add column employee_number text not null default '',
  add column manager_name    text not null default '';
create unique index employees_number_unique on public.employees (company_id, employee_number) where employee_number <> '';

alter table public.custody_items
  add column condition text not null default 'used' check (condition in ('new', 'used'));

drop function private.next_custody_number();
drop table public.custody_counters;

create table public.custody_counters (
  company_id uuid not null references public.companies (id) on delete cascade,
  year       smallint not null,
  last       integer not null default 0,
  primary key (company_id, year)
);
grant select, insert, update on public.custody_counters to authenticated;
alter table public.custody_counters enable row level security;
create policy "custody_counters: admins only" on public.custody_counters
  for all to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');

create or replace function private.next_custody_number(p_company_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  y smallint := extract(year from current_date);
  v_code text;
  n integer;
begin
  select code into v_code from public.companies where id = p_company_id;
  if v_code is null then raise exception 'Company not found'; end if;
  insert into public.custody_counters (company_id, year, last) values (p_company_id, y, 1)
  on conflict (company_id, year) do update set last = public.custody_counters.last + 1
  returning last into n;
  return format('%s-%s-%s', v_code, y, lpad(n::text, 4, '0'));
end;
$$;
revoke all on function private.next_custody_number(uuid) from public, anon;
grant execute on function private.next_custody_number(uuid) to authenticated;

create or replace function private.row_diff(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', p_old -> n.key, 'to', n.value)), '{}'::jsonb)
  from jsonb_each(p_new) n
  where n.key not in ('updated_at', 'created_at', 'serial_key', 'intake', 'generated_path', 'signed_path', 'logo_path')
    and (p_old -> n.key) is distinct from n.value;
$$;

drop function public.create_custody_form(uuid, uuid[], date, text);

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
  held_by_other text;
  to_assign uuid[];
begin
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;

  select string_agg(i.name, ', ') into held_by_other
  from public.items i
  join public.assignments a on a.item_id = i.id and a.returned_on is null
  where i.id = any(item_ids) and a.employee_id <> p_employee_id;
  if held_by_other is not null then raise exception 'Held by another employee: %', held_by_other; end if;

  insert into public.custody_forms (company_id, employee_id, number, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_custody_number(emp.company_id), 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition)
  select form.id, (e ->> 'item_id')::uuid, 'manual', case when e ->> 'condition' = 'new' then 'new' else 'used' end
  from jsonb_array_elements(p_items) e
  join public.items i on i.id = (e ->> 'item_id')::uuid and i.company_id = emp.company_id;

  update public.assignments set custody_form_id = form.id
  where item_id = any(item_ids) and employee_id = p_employee_id and returned_on is null;

  select array_agg(id) into to_assign from public.items where id = any(item_ids) and status = 'in_stock';
  if to_assign is not null then
    insert into public.assignments (item_id, employee_id, assigned_on, condition_out, custody_form_id)
    select id, p_employee_id, p_issued_on, condition, form.id from public.items where id = any(to_assign);
  end if;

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
begin
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;

  insert into public.custody_forms
    (company_id, employee_id, number, status, origin, issued_on, generated_path, signed_path, signed_on, needs_review, intake, notes)
  values
    (emp.company_id, p_employee_id, private.next_custody_number(emp.company_id),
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

    insert into public.custody_items (custody_form_id, item_id, link_source, condition)
    values (form.id, v_item_id, v_link, case when it.condition = 'new' then 'new' else 'used' end);

    select employee_id into holder from public.assignments where item_id = v_item_id and returned_on is null;
    if holder = p_employee_id then
      update public.assignments set custody_form_id = form.id where item_id = v_item_id and returned_on is null;
    elsif holder is not null then
      if coalesce((line ->> 'transfer')::boolean, false) then
        perform public.return_items(array[v_item_id], it.condition, p_issued_on, 'transfer');
        perform public.assign_items(array[v_item_id], p_employee_id, it.condition, p_issued_on, form.id);
      else
        raise exception 'Item % is held by another employee', it.name;
      end if;
    elsif it.status = 'in_stock' then
      perform public.assign_items(array[v_item_id], p_employee_id, it.condition, p_issued_on, form.id);
    end if;
  end loop;

  return form;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', false, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml'])
on conflict (id) do nothing;

drop policy "custody files: signed-in users with a role can read" on storage.objects;
drop policy "custody files: admins can upload" on storage.objects;
drop policy "custody files: admins can replace" on storage.objects;
drop policy "custody files: admins can delete" on storage.objects;

create policy "app files: signed-in users with a role can read" on storage.objects
  for select to authenticated
  using (bucket_id in ('custody', 'branding') and (select private.app_role()) in ('admin', 'viewer'));

create policy "app files: admins can upload" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('custody', 'branding') and (select private.app_role()) = 'admin');

create policy "app files: admins can replace" on storage.objects
  for update to authenticated
  using (bucket_id in ('custody', 'branding') and (select private.app_role()) = 'admin')
  with check (bucket_id in ('custody', 'branding') and (select private.app_role()) = 'admin');

create policy "app files: admins can delete" on storage.objects
  for delete to authenticated
  using (bucket_id in ('custody', 'branding') and (select private.app_role()) = 'admin');

select set_config('app.quiet', 'off', false);
