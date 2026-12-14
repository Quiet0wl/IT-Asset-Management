select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

create table public.role_permissions (
  role  text not null check (role in ('admin', 'viewer', 'procurement_manager', 'procurement')),
  key   text not null,
  level text not null check (level in ('hidden', 'view', 'edit')),
  primary key (role, key)
);
comment on table public.role_permissions is 'What each role sees (view) and changes (edit). The owner account has everything. Set on the Permissions page.';

insert into public.role_permissions (role, key, level)
select r.role, k.key, case substr(replace(r.levels, ' ', ''), k.n::int, 1) when 'E' then 'edit' when 'V' then 'view' else 'hidden' end
from (values
  ('admin',               'E   EEE        EEE       E   EEV     VV      EE    V   EEEE      EVVVEE        EEEVVEE'),
  ('viewer',              'V   VVV        VVV       V   VVV     VV      VV    -   ----      V-VVV-        VV-VVV-'),
  ('procurement_manager', '-   ---        V-V       -   ---     V-      --    -   --V-      ------        VV-----'),
  ('procurement',         '-   ---        --V       -   ---     --      --    -   --V-      ------        VV-----')
) as r(role, levels)
cross join unnest(array[
  'overview',
  'employees.list', 'employees.departments', 'employees.inactive',
  'inventory.stock', 'inventory.assigned', 'inventory.unpaid',
  'acknowledgements',
  'maintenance', 'maintenance.companies', 'maintenance.spending',
  'reports.stock', 'reports.employees',
  'files.company', 'files.it',
  'activity',
  'settings.users', 'settings.recovery', 'settings.suppliers', 'settings.permissions',
  'employee.basic', 'employee.national_id', 'employee.contact', 'employee.items', 'employee.documents', 'employee.actions',
  'item.details', 'item.notes', 'item.it_notes', 'item.holders', 'item.maintenance', 'item.documents', 'item.actions'
]) with ordinality as k(key, n);

create function private.my_levels()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_owner() then (select jsonb_object_agg(k.key, 'edit') from (select distinct key from public.role_permissions) k)
    else coalesce((select jsonb_object_agg(rp.key, rp.level) from public.role_permissions rp where rp.role = private.app_role()), '{}'::jsonb)
  end;
$$;

create function private.seen_keys()
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(l.key), '{}') from jsonb_each_text(private.my_levels()) l where l.value <> 'hidden';
$$;

create function private.edit_keys()
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(l.key), '{}') from jsonb_each_text(private.my_levels()) l where l.value = 'edit';
$$;

create function private.can_view(p_keys text[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.seen_keys() && p_keys;
$$;

create function private.can_edit(p_keys text[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.edit_keys() && p_keys;
$$;

create function private.require_edit(p_keys text[])
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.can_edit(p_keys) then raise exception 'You cannot do this.'; end if;
end;
$$;

create function private.lifecycle_begin(p_keys text[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.require_edit(p_keys);
  perform set_config('app.lifecycle', 'on', true);
end;
$$;

revoke all on function private.my_levels() from public, anon;
revoke all on function private.seen_keys() from public, anon;
revoke all on function private.edit_keys() from public, anon;
revoke all on function private.can_view(text[]) from public, anon;
revoke all on function private.can_edit(text[]) from public, anon;
revoke all on function private.require_edit(text[]) from public, anon;
revoke all on function private.lifecycle_begin(text[]) from public, anon;
grant execute on function private.my_levels() to authenticated;
grant execute on function private.seen_keys() to authenticated;
grant execute on function private.edit_keys() to authenticated;
grant execute on function private.can_view(text[]) to authenticated;
grant execute on function private.can_edit(text[]) to authenticated;
grant execute on function private.require_edit(text[]) to authenticated;
grant execute on function private.lifecycle_begin(text[]) to authenticated;

create function public.my_permissions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.my_levels();
$$;
revoke all on function public.my_permissions() from public, anon;
grant execute on function public.my_permissions() to authenticated;

alter table public.role_permissions enable row level security;
grant select, update (level) on public.role_permissions to authenticated;
grant select, insert, update, delete on public.role_permissions to service_role;
create policy "role permissions: read on the Permissions page" on public.role_permissions
  for select to authenticated
  using ((select private.is_owner()) or (role <> 'admin' and (select private.can_view(array['settings.permissions']))));
create policy "role permissions: changed on the Permissions page" on public.role_permissions
  for update to authenticated
  using ((select private.is_owner()) or (role <> 'admin' and (select private.can_edit(array['settings.permissions']))))
  with check ((select private.is_owner()) or (role <> 'admin' and (select private.can_edit(array['settings.permissions']))));

create function private.item_row_visible(p_status text, p_company_id uuid, p_supplier_id uuid, p_seen text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_status in ('assigned', 'on_hold', 'pending_return', 'temporary') then p_seen && array['inventory.assigned', 'employee.items', 'item.holders']
    when p_status in ('maintenance', 'damaged') then p_seen && array['maintenance', 'item.maintenance']
    when p_company_id is null and p_supplier_id is not null then p_seen && array['inventory.unpaid']
    else p_seen && array['inventory.stock']
  end;
$$;
revoke all on function private.item_row_visible(text, uuid, uuid, text[]) from public, anon;
grant execute on function private.item_row_visible(text, uuid, uuid, text[]) to authenticated;

create function private.employee_keys()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['employees.list', 'employees.departments', 'employees.inactive', 'employee.basic', 'employee.national_id',
               'employee.contact', 'employee.items', 'employee.documents', 'employee.actions', 'inventory.assigned', 'item.holders',
               'acknowledgements', 'maintenance', 'reports.employees'];
$$;
revoke all on function private.employee_keys() from public, anon;
grant execute on function private.employee_keys() to authenticated;

create function private.seen_employee(p_row public.employees, p_seen text[] default private.seen_keys())
returns public.employees
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (p_seen && array['employee.basic']) then
    p_row.employee_number := ''; p_row.position := ''; p_row.position_ar := ''; p_row.job := '';
    p_row.department := ''; p_row.department_number := ''; p_row.manager_name := ''; p_row.manager_number := '';
  end if;
  if not (p_seen && array['employee.national_id']) then p_row.national_id := ''; end if;
  if not (p_seen && array['employee.contact']) then p_row.phone := ''; p_row.email := ''; end if;
  return p_row;
end;
$$;

create function private.seen_item(p_row public.items, p_seen text[] default private.seen_keys())
returns public.items
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (p_seen && array['item.details']) then
    p_row.category := ''; p_row.brand := ''; p_row.model := ''; p_row.serial := null; p_row.serial_key := null;
    p_row.specs := ''; p_row.rating := ''; p_row.color := '';
  end if;
  if not (p_seen && array['item.notes']) then p_row.notes := ''; end if;
  return p_row;
end;
$$;
revoke all on function private.seen_employee(public.employees, text[]) from public, anon;
revoke all on function private.seen_item(public.items, text[]) from public, anon;
grant execute on function private.seen_employee(public.employees, text[]) to authenticated;
grant execute on function private.seen_item(public.items, text[]) to authenticated;

revoke select on public.employees from authenticated;
grant select (id, company_id, name, department, position, status, joined_on, left_on, created_at, updated_at, employee_number,
              manager_name, position_ar, department_number, job, deleted_at, hr_inactive, hr_inactive_on, hr_kept_at, manager_number)
  on public.employees to authenticated;

drop policy "employees: IT and Viewer can read" on public.employees;
create policy "employees: read by permission" on public.employees
  for select to authenticated
  using (deleted_at is null and (select private.can_view(private.employee_keys())));
drop policy "employees: admins can insert" on public.employees;
create policy "employees: added from the Employees list" on public.employees
  for insert to authenticated
  with check ((select private.can_edit(array['employees.list'])));
drop policy "employees: admins can update" on public.employees;
create policy "employees: changed by permission" on public.employees
  for update to authenticated
  using (deleted_at is null and (select private.can_edit(array['employee.actions', 'employee.basic', 'employee.national_id', 'employee.contact'])))
  with check ((select private.can_edit(array['employee.actions', 'employee.basic', 'employee.national_id', 'employee.contact'])));

create function private.employees_seen_rows()
returns setof public.employees
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_seen text[];
begin
  if private.app_role() is null then return; end if;
  v_seen := private.seen_keys();
  if not (v_seen && private.employee_keys()) then return; end if;
  return query
    select s.* from public.employees e cross join lateral private.seen_employee(e, v_seen) s where e.deleted_at is null;
end;
$$;
revoke all on function private.employees_seen_rows() from public, anon;
grant execute on function private.employees_seen_rows() to authenticated;

create function public.employees_seen()
returns setof public.employees
language sql
stable
set search_path = ''
as $$
  select * from private.employees_seen_rows();
$$;
comment on function public.employees_seen() is 'The employees as the signed-in user may read them: each part the user does not see is empty.';
revoke all on function public.employees_seen() from public, anon;
grant execute on function public.employees_seen() to authenticated;

create function private.guard_employee_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_edit text[];
begin
  if current_user <> 'authenticated' then return new; end if;
  v_edit := private.edit_keys();
  if (new.name, new.employee_number, new.department, new.department_number, new.position, new.position_ar, new.job, new.manager_name, new.manager_number, new.joined_on)
     is distinct from (old.name, old.employee_number, old.department, old.department_number, old.position, old.position_ar, old.job, old.manager_name, old.manager_number, old.joined_on)
     and not (v_edit && array['employee.basic']) then
    raise exception 'You cannot change the basic data of an employee.';
  end if;
  if new.national_id is distinct from old.national_id and not (v_edit && array['employee.national_id']) then
    raise exception 'You cannot change the National ID.';
  end if;
  if (new.phone, new.email) is distinct from (old.phone, old.email) and not (v_edit && array['employee.contact']) then
    raise exception 'You cannot change the phone or the email.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_employee_columns() from public, anon, authenticated;
create trigger guard_employee_columns before update on public.employees for each row execute function private.guard_employee_columns();

revoke select on public.items from authenticated;
grant select (id, company_id, kind, category, name, brand, model, serial, serial_key, specs, condition, status, source,
              created_at, updated_at, rating, color, supplier_id, deleted_at)
  on public.items to authenticated;

drop policy "items: read by role" on public.items;
create policy "items: read by permission" on public.items
  for select to authenticated
  using (deleted_at is null and private.item_row_visible(status, company_id, supplier_id, (select private.seen_keys())));
drop policy "items: admins can insert" on public.items;
create policy "items: added to a list the user changes" on public.items
  for insert to authenticated
  with check ((company_id is not null and (select private.can_edit(array['inventory.stock'])))
              or (company_id is null and supplier_id is not null and (select private.can_edit(array['inventory.unpaid']))));
drop policy "items: admins can update" on public.items;
create policy "items: changed by permission" on public.items
  for update to authenticated
  using (deleted_at is null and (select private.can_edit(array['item.details', 'item.notes', 'inventory.unpaid'])))
  with check ((select private.can_edit(array['item.details', 'item.notes', 'inventory.unpaid'])));

create function private.items_seen_rows()
returns setof public.items
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_seen text[];
begin
  if private.app_role() is null then return; end if;
  v_seen := private.seen_keys();
  return query
    select s.* from public.items i cross join lateral private.seen_item(i, v_seen) s
    where i.deleted_at is null and private.item_row_visible(i.status, i.company_id, i.supplier_id, v_seen);
end;
$$;
revoke all on function private.items_seen_rows() from public, anon;
grant execute on function private.items_seen_rows() to authenticated;

create function public.items_seen()
returns setof public.items
language sql
stable
set search_path = ''
as $$
  select * from private.items_seen_rows();
$$;
comment on function public.items_seen() is 'The items as the signed-in user may read them: only the lists the user sees, each part the user does not see empty.';
revoke all on function public.items_seen() from public, anon;
grant execute on function public.items_seen() to authenticated;

create function private.guard_item_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_edit text[];
begin
  if current_user <> 'authenticated' then return new; end if;
  v_edit := private.edit_keys();
  if (new.kind, new.category, new.name, new.brand, new.model, new.serial, new.specs, new.condition, new.rating, new.color)
     is distinct from (old.kind, old.category, old.name, old.brand, old.model, old.serial, old.specs, old.condition, old.rating, old.color)
     and not (v_edit && array['item.details']) then
    raise exception 'You cannot change the details of an item.';
  end if;
  if new.notes is distinct from old.notes and not (v_edit && array['item.notes']) then
    raise exception 'You cannot change the notes of an item.';
  end if;
  if new.supplier_id is distinct from old.supplier_id
     and not (v_edit && array['inventory.unpaid'] and old.company_id is null and new.company_id is null) then
    raise exception 'You cannot change the supplier of an item.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_item_columns() from public, anon, authenticated;
create trigger guard_item_columns before update on public.items for each row execute function private.guard_item_columns();

drop policy "assignments: signed-in users with a role can read" on public.assignments;
create policy "assignments: read by permission" on public.assignments
  for select to authenticated
  using ((select private.can_view(array['inventory.assigned', 'employee.items', 'item.holders', 'maintenance', 'item.maintenance']))
         or ((select private.can_view(array['inventory.unpaid']))
             and exists (select 1 from public.items i where i.id = item_id and i.company_id is null and i.supplier_id is not null)));

drop policy "custody_forms: read by role" on public.custody_forms;
create policy "custody_forms: read by permission" on public.custody_forms
  for select to authenticated
  using (deleted_at is null
    and (select private.can_view(array['acknowledgements', 'employee.documents', 'item.documents']))
    and ((select private.is_owner())
      or not (from_import and status in ('draft', 'generated') and issued_on < date '2027-01-01')
      or (created_by = (select auth.uid()) and not imported)));
drop policy "custody_forms: admins can update" on public.custody_forms;
create policy "custody_forms: changed by permission" on public.custody_forms
  for update to authenticated
  using ((select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid'])))
  with check ((select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid'])));

drop policy "maintenance_cases: signed-in users with a role can read" on public.maintenance_cases;
create policy "maintenance_cases: read by permission" on public.maintenance_cases
  for select to authenticated
  using ((select private.can_view(array['maintenance', 'item.maintenance', 'maintenance.spending'])));

drop policy "activity_log: IT can read" on public.activity_log;
create policy "activity_log: read by permission" on public.activity_log
  for select to authenticated
  using ((select private.can_view(array['activity'])));

drop policy "profiles: users read own, IT reads all" on public.profiles;
create policy "profiles: users read own, Users page reads all" on public.profiles
  for select to authenticated
  using ((user_id = (select auth.uid()) and deleted_at is null) or (select private.can_view(array['settings.users'])));

drop policy "item it notes: IT users only" on public.item_it_notes;
create policy "item it notes: read by permission" on public.item_it_notes
  for select to authenticated
  using ((select private.can_view(array['item.it_notes'])));
create policy "item it notes: added by permission" on public.item_it_notes
  for insert to authenticated
  with check ((select private.can_edit(array['item.it_notes'])));
create policy "item it notes: changed by permission" on public.item_it_notes
  for update to authenticated
  using ((select private.can_edit(array['item.it_notes'])))
  with check ((select private.can_edit(array['item.it_notes'])));
create policy "item it notes: removed by permission" on public.item_it_notes
  for delete to authenticated
  using ((select private.can_edit(array['item.it_notes'])));

drop policy "suppliers: every role can read" on public.suppliers;
create policy "suppliers: read by permission" on public.suppliers
  for select to authenticated
  using (deleted_at is null and (select private.can_view(array['settings.suppliers', 'inventory.unpaid'])));
drop policy "suppliers: admins can insert" on public.suppliers;
create policy "suppliers: added by permission" on public.suppliers
  for insert to authenticated
  with check ((select private.can_edit(array['settings.suppliers', 'inventory.unpaid'])));
drop policy "suppliers: admins can update" on public.suppliers;
create policy "suppliers: changed on the Suppliers page" on public.suppliers
  for update to authenticated
  using ((select private.can_edit(array['settings.suppliers'])))
  with check ((select private.can_edit(array['settings.suppliers'])));

drop policy "app files: signed-in users with a role can read" on storage.objects;
create policy "app files: read by permission" on storage.objects
  for select to authenticated
  using ((bucket_id = 'branding' and (select private.app_role()) is not null)
    or (bucket_id = 'custody' and name like '%/maintenance/%' and (select private.can_view(array['maintenance', 'item.maintenance', 'maintenance.spending'])))
    or (bucket_id = 'custody' and name not like '%/maintenance/%' and (select private.can_view(array['acknowledgements', 'employee.documents', 'item.documents']))));
drop policy "app files: admins can upload" on storage.objects;
create policy "app files: uploaded by permission" on storage.objects
  for insert to authenticated
  with check ((bucket_id = 'branding' and (select private.app_role()) = 'admin')
    or (bucket_id = 'custody' and name like '%/maintenance/%' and (select private.can_edit(array['maintenance'])))
    or (bucket_id = 'custody' and name not like '%/maintenance/%'
        and (select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid']))));
drop policy "app files: admins can replace" on storage.objects;
create policy "app files: replaced by permission" on storage.objects
  for update to authenticated
  using ((bucket_id = 'branding' and (select private.app_role()) = 'admin')
    or (bucket_id = 'custody' and name like '%/maintenance/%' and (select private.can_edit(array['maintenance'])))
    or (bucket_id = 'custody' and name not like '%/maintenance/%'
        and (select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid']))))
  with check ((bucket_id = 'branding' and (select private.app_role()) = 'admin')
    or (bucket_id = 'custody' and name like '%/maintenance/%' and (select private.can_edit(array['maintenance'])))
    or (bucket_id = 'custody' and name not like '%/maintenance/%'
        and (select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid']))));
drop policy "app files: admins can delete" on storage.objects;
create policy "app files: removed by permission" on storage.objects
  for delete to authenticated
  using ((bucket_id = 'branding' and (select private.app_role()) = 'admin')
    or (bucket_id = 'custody' and name like '%/maintenance/%' and (select private.can_edit(array['maintenance'])))
    or (bucket_id = 'custody' and name not like '%/maintenance/%'
        and (select private.can_edit(array['acknowledgements', 'employee.documents', 'item.documents', 'employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid']))));

drop policy "company documents files: IT reads" on storage.objects;
create policy "files: read by permission" on storage.objects
  for select to authenticated
  using (bucket_id = 'company-documents' and (
    (name like 'it/%' and (select private.can_view(array['files.it'])))
    or (name not like 'it/%' and (select private.can_view(array['files.company'])))));
drop policy "company documents files: IT uploads" on storage.objects;
create policy "files: uploaded by permission" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'company-documents' and (
    (name like 'it/%' and (select private.can_edit(array['files.it'])))
    or (name not like 'it/%' and (select private.can_edit(array['files.company'])))));
drop policy "company documents files: IT replaces" on storage.objects;
create policy "files: replaced by permission" on storage.objects
  for update to authenticated
  using (bucket_id = 'company-documents' and (
    (name like 'it/%' and (select private.can_edit(array['files.it'])))
    or (name not like 'it/%' and (select private.can_edit(array['files.company'])))))
  with check (bucket_id = 'company-documents' and (
    (name like 'it/%' and (select private.can_edit(array['files.it'])))
    or (name not like 'it/%' and (select private.can_edit(array['files.company'])))));
drop policy "company documents files: IT deletes" on storage.objects;
create policy "files: removed by permission" on storage.objects
  for delete to authenticated
  using (bucket_id = 'company-documents' and (
    (name like 'it/%' and (select private.can_edit(array['files.it'])))
    or (name not like 'it/%' and (select private.can_edit(array['files.company'])))));

drop policy "company documents: IT reads" on public.company_documents;
create policy "company documents: read by permission" on public.company_documents
  for select to authenticated
  using ((select private.can_view(array['files.company'])));
drop policy "company documents: IT adds" on public.company_documents;
create policy "company documents: added by permission" on public.company_documents
  for insert to authenticated
  with check ((select private.can_edit(array['files.company'])));
drop policy "company documents: IT replaces" on public.company_documents;
create policy "company documents: replaced by permission" on public.company_documents
  for update to authenticated
  using ((select private.can_edit(array['files.company'])))
  with check ((select private.can_edit(array['files.company'])));
drop policy "company documents: IT deletes" on public.company_documents;
create policy "company documents: removed by permission" on public.company_documents
  for delete to authenticated
  using ((select private.can_edit(array['files.company'])));

create table public.it_documents (
  kind         text primary key check (kind in ('it_policy', 'it_sla')),
  file_path    text not null,
  file_name    text not null,
  content_type text not null,
  size_bytes   bigint not null check (size_bytes >= 0),
  uploaded_at  timestamptz not null default now(),
  uploaded_by  uuid default auth.uid()
);
comment on table public.it_documents is 'The IT policy and the IT SLA of the IT department, in the bucket company-documents under it/.';
alter table public.it_documents enable row level security;
grant select, insert, update on public.it_documents to authenticated;
grant select, insert, update, delete on public.it_documents to service_role;
create policy "it documents: read by permission" on public.it_documents
  for select to authenticated
  using ((select private.can_view(array['files.it'])));
create policy "it documents: added by permission" on public.it_documents
  for insert to authenticated
  with check ((select private.can_edit(array['files.it'])));
create policy "it documents: replaced by permission" on public.it_documents
  for update to authenticated
  using ((select private.can_edit(array['files.it'])))
  with check ((select private.can_edit(array['files.it'])));

create table public.maintenance_companies (
  id         uuid primary key default gen_random_uuid(),
  name_en    text not null check (length(trim(name_en)) > 0),
  name_ar    text not null default '',
  mobile     text not null default '',
  email      text not null default '',
  created_at timestamptz not null default now()
);
comment on table public.maintenance_companies is 'The companies devices are sent to for repair.';
alter table public.maintenance_companies enable row level security;
grant select, insert, update on public.maintenance_companies to authenticated;
grant select, insert, update, delete on public.maintenance_companies to service_role;
create policy "maintenance companies: read by permission" on public.maintenance_companies
  for select to authenticated
  using ((select private.can_view(array['maintenance', 'maintenance.companies', 'maintenance.spending', 'item.maintenance'])));
create policy "maintenance companies: added by permission" on public.maintenance_companies
  for insert to authenticated
  with check ((select private.can_edit(array['maintenance.companies'])));
create policy "maintenance companies: changed by permission" on public.maintenance_companies
  for update to authenticated
  using ((select private.can_edit(array['maintenance.companies'])))
  with check ((select private.can_edit(array['maintenance.companies'])));

insert into public.maintenance_companies (name_en, name_ar, mobile, email)
values ('Circuit Corner Repairs', 'ركن الدوائر للصيانة', '+966500000000', 'repairs@circuit.example.com');

alter table public.maintenance_cases
  add column maintenance_company_id uuid references public.maintenance_companies (id) on delete restrict,
  add column returned_on            date,
  add column invoice_path           text,
  add column invoice_cost           numeric(12, 2) check (invoice_cost is null or invoice_cost >= 0),
  add column paid_by                text check (paid_by is null or paid_by in ('company', 'employee'));
comment on column public.maintenance_cases.invoice_cost is 'The repair invoice, always in Saudi riyal (SAR).';
create index maintenance_cases_maintenance_company_idx on public.maintenance_cases (maintenance_company_id) where maintenance_company_id is not null;
create index maintenance_cases_invoiced_idx on public.maintenance_cases (company_id) where invoice_path is not null;

drop function public.maintenance_enter(uuid, text, uuid);
create function public.maintenance_enter(p_item_id uuid, p_problem text, p_maintenance_company_id uuid, p_temporary_item_id uuid default null)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
  tmp public.items;
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
begin
  perform private.lifecycle_begin(array['maintenance', 'employee.actions', 'item.actions', 'inventory.stock']);
  if length(trim(coalesce(p_problem, ''))) = 0 then raise exception 'Describe the problem'; end if;
  if not exists (select 1 from public.maintenance_companies where id = p_maintenance_company_id) then raise exception 'Choose the maintenance company'; end if;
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
  insert into public.maintenance_cases (item_id, company_id, problem, employee_id, employee_name, temporary_item_id, maintenance_company_id)
  values (it.id, it.company_id, trim(p_problem), v_employee_id, coalesce(v_employee, ''), p_temporary_item_id, p_maintenance_company_id)
  returning * into c;

  perform private.log_maintenance(it.id, 'entered', v_employee_id, jsonb_build_object(
    'problem', c.problem, 'maintenance_company', (select m.name_en from public.maintenance_companies m where m.id = c.maintenance_company_id), 'employee', c.employee_name, 'temporary', case when tmp.id is not null then private.row_label('items', to_jsonb(tmp)) end));
  if tmp.id is not null then
    perform private.log_maintenance(tmp.id, 'temporary_given', v_employee_id, jsonb_build_object('employee', c.employee_name, 'instead_of', private.row_label('items', to_jsonb(it))));
  end if;
  return c;
end;
$$;
revoke all on function public.maintenance_enter(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.maintenance_enter(uuid, text, uuid, uuid) to authenticated;

drop function public.maintenance_quotation(uuid, text, text, numeric);
create function public.maintenance_quotation(p_case_id uuid, p_file_path text, p_cost numeric)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin(array['maintenance']);
  c := private.open_maintenance_case(p_case_id);
  if coalesce(p_file_path, '') = '' then raise exception 'Choose the quotation file'; end if;
  if p_cost is null or p_cost < 0 then raise exception 'Enter the cost'; end if;
  update public.maintenance_cases set quotation_path = p_file_path, cost = p_cost
  where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'quotation', c.employee_id, jsonb_build_object('cost', c.cost));
  return c;
end;
$$;
revoke all on function public.maintenance_quotation(uuid, text, numeric) from public, anon;
grant execute on function public.maintenance_quotation(uuid, text, numeric) to authenticated;

create or replace function public.maintenance_approve_repair(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin(array['maintenance']);
  c := private.open_maintenance_case(p_case_id);
  if c.list <> 'repairable' then raise exception 'Move the device to the Repairable list first'; end if;
  if c.quotation_path is null then raise exception 'Upload the quotation first'; end if;
  update public.maintenance_cases set repair_approved = true where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'repair_approved', c.employee_id, jsonb_build_object('maintenance_company', (select m.name_en from public.maintenance_companies m where m.id = c.maintenance_company_id), 'cost', c.cost));
  return c;
end;
$$;

drop function public.maintenance_repaired(uuid);
create function public.maintenance_came_back(p_case_id uuid)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.maintenance_cases;
begin
  perform private.lifecycle_begin(array['maintenance']);
  c := private.open_maintenance_case(p_case_id);
  if c.list <> 'repairable' then raise exception 'Only a device on the Repairable list comes back repaired'; end if;
  if c.returned_on is not null then raise exception 'This device already came back'; end if;
  update public.maintenance_cases set returned_on = current_date where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'came_back', c.employee_id, jsonb_build_object('employee', c.employee_name));
  return c;
end;
$$;
revoke all on function public.maintenance_came_back(uuid) from public, anon;
grant execute on function public.maintenance_came_back(uuid) to authenticated;

create function public.maintenance_invoice(p_case_id uuid, p_file_path text, p_cost numeric, p_paid_by text)
returns public.maintenance_cases
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.maintenance_cases;
  v_employee_id uuid;
  v_employee text;
  v_held boolean;
begin
  perform private.lifecycle_begin(array['maintenance']);
  c := private.open_maintenance_case(p_case_id);
  if c.returned_on is null then raise exception 'Mark the device as came back first'; end if;
  if coalesce(p_file_path, '') = '' then raise exception 'Choose the invoice file'; end if;
  if p_cost is null or p_cost < 0 then raise exception 'Enter the amount of the invoice'; end if;
  if p_paid_by is null or p_paid_by not in ('company', 'employee') then raise exception 'Choose who paid'; end if;
  if p_paid_by = 'employee' and c.employee_id is null then raise exception 'This device was in stock: only the company can have paid'; end if;
  select a.employee_id, a.employee_name into v_employee_id, v_employee from public.assignments a where a.item_id = c.item_id and a.returned_on is null;
  v_held := found;
  update public.items set status = case when v_held then 'assigned' else 'in_stock' end where id = c.item_id;
  if c.temporary_item_id is not null and exists (select 1 from public.items where id = c.temporary_item_id and status = 'temporary') then
    perform private.release_temporary(c.temporary_item_id);
  end if;
  update public.maintenance_cases set invoice_path = p_file_path, invoice_cost = p_cost, paid_by = p_paid_by, closed_on = current_date
  where id = c.id returning * into c;
  perform private.log_maintenance(c.item_id, 'invoice', v_employee_id, jsonb_build_object(
    'employee', coalesce(v_employee, ''), 'cost', c.invoice_cost, 'paid_by', c.paid_by));
  return c;
end;
$$;
revoke all on function public.maintenance_invoice(uuid, text, numeric, text) from public, anon;
grant execute on function public.maintenance_invoice(uuid, text, numeric, text) to authenticated;

alter table public.custody_items
  add column chosen_condition text check (chosen_condition is null or chosen_condition in ('new', 'used'));

drop function public.create_return(uuid, uuid[], date, text, text);
create function public.create_return(
  p_employee_id uuid,
  p_item_ids uuid[],
  p_issued_on date default current_date,
  p_notes text default '',
  p_kind text default 'return',
  p_conditions jsonb default null
)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  item_ids uuid[] := p_item_ids;
  bad text;
  v_item_id uuid;
begin
  perform private.lifecycle_begin(array['employee.actions', 'item.actions']);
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
  if p_conditions is not null then
    select string_agg(i.name, ', ') into bad from public.items i
    where i.id = any(item_ids) and (coalesce(p_conditions ->> i.id::text, '') not in ('new', 'used')
      or (p_conditions ->> i.id::text = 'new' and i.condition <> 'new'));
    if bad is not null then raise exception 'Choose the condition each item comes back in (a Used item cannot come back New): %', bad; end if;
  end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, p_kind, p_issued_on), p_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status, chosen_condition)
  select form.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'live', p_conditions ->> id::text from public.items where id = any(item_ids);

  foreach v_item_id in array item_ids loop
    perform private.set_item_state(v_item_id, 'pending_return', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;
revoke all on function public.create_return(uuid, uuid[], date, text, text, jsonb) from public, anon;
grant execute on function public.create_return(uuid, uuid[], date, text, text, jsonb) to authenticated;

create or replace function public.sign_document(
  p_form_id uuid,
  p_file_path text,
  p_signed_on date default current_date
)
returns public.custody_forms
language plpgsql
security definer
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
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'item.documents']);
  select * into form from public.custody_forms where id = p_form_id for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status = 'signed' then raise exception 'The signed copy of % is already uploaded', form.number; end if;
  if form.status = 'void' then raise exception '% was cancelled', form.number; end if;
  if p_signed_on < form.issued_on then
    raise exception 'The signature date cannot be earlier than the issue date of % (%)', form.number, to_char(form.issued_on, 'DD/MM/YYYY');
  end if;
  select * into emp from public.employees where id = form.employee_id;
  if not found then raise exception 'The employee of this document no longer exists'; end if;

  update public.custody_forms set status = 'signed', signed_path = p_file_path, signed_on = p_signed_on where id = form.id returning * into form;

  if form.kind in ('acknowledgement', 'legacy') and form.from_company_id is not null then
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'waiting' loop
      select ci.custody_form_id into old_ack from public.custody_items ci where ci.item_id = line.item_id and ci.form_kind in ('acknowledgement', 'legacy') and ci.line_status = 'live';
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
      if old_ack is not null then update public.custody_forms set superseded_by_form_id = form.id where id = old_ack; end if;
      perform private.close_assignment(line.item_id, p_signed_on, 'transfer');
      update public.items set company_id = form.company_id where id = line.item_id;
      perform private.open_assignment(line.item_id, emp.id, p_signed_on, form.id);
      update public.custody_items set line_status = 'live' where custody_form_id = form.id and item_id = line.item_id;
      perform private.log_company_move(line.item_id, emp.id, emp.name, form.number, form.from_company_id, form.company_id);
    end loop;
    update public.employees set company_id = form.company_id where id = emp.id;

  elsif form.kind in ('acknowledgement', 'legacy') then
    if form.linked_form_id is not null then
      select * into linked from public.custody_forms where id = form.linked_form_id;
      if linked.status <> 'signed' then raise exception 'Upload the signed return % before the acknowledgement', linked.number; end if;
    end if;
    for line in select ci.item_id, i.company_id from public.custody_items ci join public.items i on i.id = ci.item_id
                where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      if line.company_id is distinct from form.company_id then
        update public.items set company_id = form.company_id where id = line.item_id;
        perform private.log_company_move(line.item_id, emp.id, emp.name, form.number, line.company_id, form.company_id, 'acknowledgement');
      end if;
      perform private.set_item_state(line.item_id, 'assigned', emp.id, emp.name, form.number);
    end loop;

  else
    if form.linked_form_id is not null then select * into linked from public.custody_forms where id = form.linked_form_id; end if;
    v_reason := case when linked.id is not null then 'transfer' when form.kind = 'clearance' then 'clearance' else 'manual' end;
    for line in select ci.item_id, ci.chosen_condition from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
      if line.chosen_condition is null then
        perform private.settle_condition(line.item_id, p_signed_on);
      else
        update public.items set condition = line.chosen_condition where id = line.item_id and condition <> line.chosen_condition;
      end if;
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

insert into public.suppliers (name)
select s.name from (values
  ('Northgate Devices - شركة البوابة الشمالية للأجهزة'),
  ('Blue Dune Supplies - مؤسسة الكثبان الزرقاء للتوريدات')
) as s(name)
where not exists (select 1 from public.suppliers x where x.deleted_at is null and lower(split_part(x.name, ' - ', 1)) = lower(split_part(s.name, ' - ', 1)));

create or replace function public.admin_delete_employee(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.lifecycle_begin(array['employee.actions']);
  select * into emp from public.employees where id = p_employee_id and deleted_at is null for update;
  if not found then raise exception 'Employee not found'; end if;
  perform private.release_employee(emp, current_date, 'admin_delete', true);
  update public.employees set deleted_at = now() where id = emp.id;
end;
$$;

create or replace function public.cancel_document(p_form_id uuid, p_destinations jsonb default null)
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
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'item.documents']);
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

create or replace function public.create_company_transfer(
  p_employee_id uuid,
  p_to_company_id uuid,
  p_issued_on date default current_date,
  p_notes text default ''
)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  v_kind text := private.acknowledgement_kind(p_issued_on);
  v_count integer;
begin
  perform private.lifecycle_begin(array['employee.actions']);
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

create or replace function public.create_custody_form(
  p_employee_id uuid,
  p_items jsonb,
  p_issued_on date default current_date,
  p_notes text default ''
)
returns public.custody_forms
language plpgsql
security definer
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
  perform private.lifecycle_begin(array['employee.actions', 'item.actions', 'inventory.stock', 'inventory.unpaid']);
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
security definer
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
  perform private.lifecycle_begin(array['employee.actions', 'item.actions']);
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

create or replace function public.deactivate_employee(p_employee_id uuid, p_on date default current_date)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.lifecycle_begin(array['employee.actions']);
  select * into emp from public.employees where id = p_employee_id and deleted_at is null for update;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status = 'left' then raise exception 'This employee is already inactive'; end if;
  perform private.release_employee(emp, coalesce(p_on, current_date), 'employee_left', false);
  update public.employees set status = 'left', left_on = coalesce(p_on, current_date) where id = emp.id returning * into emp;
  return private.seen_employee(emp);
end;
$$;

create or replace function public.hr_approve_inactive(p_employee_id uuid, p_on date default current_date)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.lifecycle_begin(array['employees.inactive']);
  select * into emp from public.employees where id = p_employee_id and deleted_at is null for update;
  if not found then raise exception 'Employee not found'; end if;
  if not emp.hr_inactive then raise exception 'This employee is not marked inactive from HR'; end if;
  if emp.status = 'left' then raise exception 'This employee is already inactive'; end if;
  perform private.release_employee(emp, coalesce(p_on, current_date), 'employee_left', false);
  update public.employees set status = 'left', left_on = coalesce(p_on, current_date), hr_inactive = false, hr_inactive_on = null
  where id = emp.id returning * into emp;
  return private.seen_employee(emp);
end;
$$;

create or replace function public.hr_keep_active(p_employee_id uuid)
returns public.employees
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
begin
  perform private.require_edit(array['employees.inactive']);
  update public.employees set hr_inactive = false, hr_inactive_on = null, hr_kept_at = now()
  where id = p_employee_id and hr_inactive and deleted_at is null
  returning * into emp;
  if not found then raise exception 'This employee is not marked inactive from HR'; end if;
  return private.seen_employee(emp);
end;
$$;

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
security definer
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
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'employee.actions']);
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;

  insert into public.custody_forms
    (company_id, employee_id, number, kind, status, origin, issued_on, generated_path, signed_path, signed_on, needs_review, intake, notes)
  values
    (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, 'acknowledgement', p_issued_on), 'acknowledgement',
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
        'used',
        'intake')
      returning id into v_item_id;
      v_link := 'auto_created';
    else
      v_item_id := (line ->> 'item_id')::uuid;
      v_link := coalesce(line ->> 'link_source', 'manual');
    end if;

    select * into it from public.items where id = v_item_id;
    if not found then raise exception 'Item not found'; end if;
    if it.company_id is distinct from emp.company_id then raise exception 'Item % belongs to another company', it.name; end if;
    if it.status not in ('in_stock', 'assigned') then raise exception 'Item % is not free: it is % ', it.name, replace(it.status, '_', ' '); end if;

    select employee_id into holder from public.assignments where item_id = v_item_id and returned_on is null;
    if holder is not null and holder <> p_employee_id then raise exception 'Item % is held by another employee', it.name; end if;
    if exists (select 1 from public.custody_items where item_id = v_item_id and form_kind in ('acknowledgement', 'legacy') and line_status = 'live') then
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

create or replace function public.maintenance_move(p_case_id uuid, p_list text)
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
  perform private.lifecycle_begin(array['maintenance']);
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
  perform private.lifecycle_begin(array['maintenance']);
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

create or replace function public.replace_signed_copy(p_form_id uuid, p_file_path text)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
  v_quiet text := coalesce(current_setting('app.quiet', true), '');
begin
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'item.documents']);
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

create or replace function public.retire_item(p_item_id uuid, p_retired boolean)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.lifecycle_begin(array['item.actions']);
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if p_retired and it.status <> 'in_stock' then raise exception 'Only items in stock can be retired'; end if;
  if not p_retired and it.status <> 'retired' then raise exception 'Item % is not retired', it.name; end if;
  perform private.set_item_state(p_item_id, case when p_retired then 'retired' else 'in_stock' end, null, '', null);
  select * into it from public.items where id = p_item_id;
  return private.seen_item(it);
end;
$$;

create or replace function public.return_temporary_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.lifecycle_begin(array['maintenance']);
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.status <> 'temporary' then raise exception 'Item % is not a temporary device', it.name; end if;
  perform private.release_temporary(it.id);
  select * into it from public.items where id = p_item_id;
  return private.seen_item(it);
end;
$$;

create or replace function public.return_to_unpaid_stock(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
  v_company_id uuid;
  v_company text;
  v_employee_id uuid;
  v_employee text;
  v_from date;
  v_to date;
  v_note text;
begin
  perform private.lifecycle_begin(array['item.actions']);
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.supplier_id is null then raise exception 'Item % did not come from Unpaid stock', it.name; end if;
  if it.company_id is null then raise exception 'Item % is already in Unpaid stock', it.name; end if;
  if it.status <> 'in_stock' then raise exception 'Only an item in stock can go back to Unpaid stock'; end if;

  v_company_id := it.company_id;
  select name into v_company from public.companies where id = v_company_id;
  select a.employee_id, a.employee_name, a.assigned_on, a.returned_on into v_employee_id, v_employee, v_from, v_to
  from public.assignments a
  where a.item_id = it.id and a.returned_on is not null and a.return_reason <> 'cancelled'
  order by a.assigned_on desc, a.created_at desc limit 1;

  v_note := 'Back in Unpaid stock on ' || to_char(current_date, 'DD/MM/YYYY') || ': it went to ' || v_company
    || coalesce(', held by ' || v_employee || ' from ' || to_char(v_from, 'DD/MM/YYYY') || ' to ' || to_char(v_to, 'DD/MM/YYYY'), '')
    || ', and came back.';
  update public.items set company_id = null, condition = 'new', notes = trim(both E'\n' from notes || E'\n' || v_note)
  where id = it.id returning * into it;
  perform private.log_company_move(it.id, v_employee_id, coalesce(v_employee, ''), null, v_company_id, null, 'back_to_unpaid_stock');
  return private.seen_item(it);
end;
$$;

create or replace function public.set_item_company(p_item_id uuid, p_company_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.lifecycle_begin(array['item.actions']);
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.company_id is not null then raise exception 'Item % already belongs to a company', it.name; end if;
  if it.supplier_id is not null then raise exception 'Item % is in Unpaid stock: it joins a company when an acknowledgement for it is signed', it.name; end if;
  if not exists (select 1 from public.companies where id = p_company_id) then raise exception 'Company not found'; end if;
  if it.serial_key is not null and exists (select 1 from public.items where company_id = p_company_id and serial_key = it.serial_key) then
    raise exception 'An item with this serial number already exists in that company';
  end if;
  update public.items set company_id = p_company_id where id = p_item_id returning * into it;
  return private.seen_item(it);
end;
$$;

create or replace function public.take_back_items(p_item_ids uuid[], p_on date default current_date, p_conditions jsonb default null)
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
  perform private.lifecycle_begin(array['employee.actions', 'item.actions']);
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

create or replace function public.trash_company_document(p_company_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  doc public.company_documents;
begin
  perform private.require_edit(array['files.company']);
  delete from public.company_documents where company_id = p_company_id and kind = p_kind returning * into doc;
  if not found then raise exception 'The document was not found. Reload the page.'; end if;
  insert into private.company_documents_trash (company_id, kind, file_path, file_name, content_type, size_bytes, uploaded_at)
  values (doc.company_id, doc.kind, doc.file_path, doc.file_name, doc.content_type, doc.size_bytes, doc.uploaded_at);
  perform private.log_activity('trashed', 'company_document', doc.company_id, doc.kind, doc.company_id, null, 'user', null, jsonb_build_object('file', doc.file_name));
end;
$$;

create or replace function public.trash_document(p_form_id uuid, p_destinations jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
begin
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'item.documents']);
  select * into form from public.custody_forms where id = p_form_id and deleted_at is null for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status <> 'void' then perform public.cancel_document(p_form_id, p_destinations); end if;
  update public.custody_forms set deleted_at = now() where id = p_form_id;
end;
$$;

create or replace function public.trash_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.require_edit(array['item.actions']);
  select * into it from public.items where id = p_item_id and deleted_at is null for update;
  if not found then raise exception 'Item not found'; end if;
  if it.status not in ('in_stock', 'retired') then
    raise exception 'An item that is with an employee or in maintenance cannot be deleted. Take it back to stock first.';
  end if;
  update public.items set deleted_at = now() where id = it.id;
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
  perform private.require_edit(array['settings.recovery']);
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

create or replace function public.trash_purge()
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
  perform private.lifecycle_begin(array['settings.recovery']);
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
  perform private.require_edit(array['settings.recovery']);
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

create or replace function public.trash_supplier(p_supplier_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_edit(array['settings.suppliers']);
  if exists (select 1 from public.items where supplier_id = p_supplier_id) then
    raise exception 'Items still name this supplier, so it cannot be deleted';
  end if;
  update public.suppliers set deleted_at = now() where id = p_supplier_id and deleted_at is null;
  if not found then raise exception 'Supplier not found'; end if;
end;
$$;

create or replace function public.trash_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles;
begin
  perform private.require_edit(array['settings.users']);
  select * into target from public.profiles where user_id = p_user_id and deleted_at is null for update;
  if not found then raise exception 'User not found'; end if;
  if target.user_id = (select auth.uid()) then raise exception 'You cannot remove your own account'; end if;
  if target.is_owner then raise exception 'The owner account cannot be removed'; end if;
  if target.role = 'admin' and private.app_role() is distinct from 'admin' then raise exception 'You cannot do this.'; end if;
  update public.profiles set deleted_at = now() where user_id = p_user_id;
end;
$$;

create or replace function public.unsign_document(p_form_id uuid)
returns public.custody_forms
language plpgsql
security definer
set search_path = ''
as $$
declare
  form public.custody_forms;
  v_quiet text := coalesce(current_setting('app.quiet', true), '');
begin
  perform private.lifecycle_begin(array['acknowledgements', 'employee.documents', 'item.documents']);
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

create or replace function public.import_employees(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_id uuid;
  v_created integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  n integer;
begin
  if (select private.app_role()) <> 'admin' then raise exception 'Administrators only'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select id into v_id from public.employees
    where company_id = (r ->> 'company_id')::uuid and employee_number = r ->> 'employee_number';
    if v_id is null then
      insert into public.employees (company_id, employee_number, name, email, phone, national_id, position, position_ar, department_number, department, job, joined_on, manager_name)
      values ((r ->> 'company_id')::uuid, r ->> 'employee_number', r ->> 'name', coalesce(r ->> 'email', ''), coalesce(r ->> 'phone', ''),
              coalesce(r ->> 'national_id', ''), coalesce(r ->> 'position', ''), coalesce(r ->> 'position_ar', ''), coalesce(r ->> 'department_number', ''),
              coalesce(r ->> 'department', ''), coalesce(r ->> 'job', ''), nullif(r ->> 'joined_on', '')::date, coalesce(r ->> 'manager_name', ''));
      v_created := v_created + 1;
    else
      update public.employees e
      set name = r ->> 'name', email = coalesce(r ->> 'email', ''), phone = coalesce(r ->> 'phone', ''), national_id = coalesce(r ->> 'national_id', ''),
          position = coalesce(r ->> 'position', ''), position_ar = coalesce(r ->> 'position_ar', ''), department_number = coalesce(r ->> 'department_number', ''),
          department = coalesce(r ->> 'department', ''), job = coalesce(r ->> 'job', ''), joined_on = nullif(r ->> 'joined_on', '')::date,
          manager_name = coalesce(r ->> 'manager_name', '')
      where e.id = v_id
        and (e.name, e.email, e.phone, e.national_id, e.position, e.position_ar, e.department_number, e.department, e.job, e.joined_on, e.manager_name)
            is distinct from
            (r ->> 'name', coalesce(r ->> 'email', ''), coalesce(r ->> 'phone', ''), coalesce(r ->> 'national_id', ''), coalesce(r ->> 'position', ''),
             coalesce(r ->> 'position_ar', ''), coalesce(r ->> 'department_number', ''), coalesce(r ->> 'department', ''), coalesce(r ->> 'job', ''),
             nullif(r ->> 'joined_on', '')::date, coalesce(r ->> 'manager_name', ''));
      get diagnostics n = row_count;
      if n > 0 then v_updated := v_updated + 1; else v_unchanged := v_unchanged + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged);
end;
$$;

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
