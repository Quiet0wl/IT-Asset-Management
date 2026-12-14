create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;

create table public.companies (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique check (length(trim(name)) between 1 and 80),
  color         text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order    smallint not null default 0,
  template_path text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text not null default '',
  display_name text not null default '',
  role         text not null check (role in ('admin', 'viewer')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.employees (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete restrict,
  name        text not null check (length(trim(name)) > 0),
  email       text not null default '',
  phone       text not null default '',
  national_id text not null default '',
  department  text not null default '',
  position    text not null default '',
  status      text not null default 'active' check (status in ('active', 'left')),
  joined_on   date,
  left_on     date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint employees_left_needs_date check (status <> 'left' or left_on is not null)
);
create index employees_company_idx on public.employees (company_id, status, name);

create table public.items (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete restrict,
  kind       text not null check (kind in ('device', 'accessory')),
  category   text not null default '',
  name       text not null check (length(trim(name)) > 0),
  brand      text not null default '',
  model      text not null default '',
  serial     text check (serial is null or length(trim(serial)) > 0),
  serial_key text generated always as (nullif(upper(regexp_replace(serial, '[^A-Za-z0-9]', '', 'g')), '')) stored,
  specs      text not null default '',
  condition  text not null default 'good' check (condition in ('new', 'good', 'damaged')),
  status     text not null default 'in_stock' check (status in ('in_stock', 'assigned', 'retired')),
  source     text not null default 'manual' check (source in ('manual', 'import', 'intake')),
  notes      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index items_serial_key_unique on public.items (company_id, serial_key) where serial_key is not null;
create index items_serial_key_idx on public.items (serial_key) where serial_key is not null;
create index items_company_idx on public.items (company_id, kind, status);

create table public.custody_counters (
  year smallint primary key,
  last integer not null default 0
);

create table public.custody_forms (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies (id) on delete restrict,
  employee_id    uuid not null references public.employees (id) on delete restrict,
  number         text not null unique,
  status         text not null default 'draft' check (status in ('draft', 'generated', 'signed', 'void')),
  origin         text not null check (origin in ('generated', 'uploaded')),
  issued_on      date not null default current_date,
  generated_path text,
  signed_path    text,
  signed_on      date,
  needs_review   boolean not null default false,
  intake         jsonb,
  notes          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index custody_forms_company_idx on public.custody_forms (company_id, status, issued_on desc);
create index custody_forms_employee_idx on public.custody_forms (employee_id);

create table public.assignments (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references public.items (id) on delete cascade,
  employee_id     uuid not null references public.employees (id) on delete restrict,
  custody_form_id uuid references public.custody_forms (id) on delete set null,
  assigned_on     date not null default current_date,
  returned_on     date,
  condition_out   text not null check (condition_out in ('new', 'good', 'damaged')),
  condition_in    text check (condition_in is null or condition_in in ('new', 'good', 'damaged')),
  return_reason   text check (return_reason is null or return_reason in ('manual', 'employee_left', 'transfer')),
  created_at      timestamptz not null default now(),
  constraint assignments_return_fields check ((returned_on is null) = (return_reason is null))
);
create unique index assignments_open_item_unique on public.assignments (item_id) where returned_on is null;
create index assignments_employee_idx on public.assignments (employee_id, returned_on);
create index assignments_item_idx on public.assignments (item_id, assigned_on desc);
create index assignments_custody_idx on public.assignments (custody_form_id);

create table public.custody_items (
  custody_form_id uuid not null references public.custody_forms (id) on delete cascade,
  item_id         uuid not null references public.items (id) on delete cascade,
  link_source     text not null default 'manual' check (link_source in ('manual', 'auto_serial', 'auto_created', 'possible_match')),
  created_at      timestamptz not null default now(),
  primary key (custody_form_id, item_id)
);
create index custody_items_item_idx on public.custody_items (item_id);

create table public.activity_log (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  actor_id     uuid,
  actor_label  text not null default '',
  source       text not null default 'user' check (source in ('user', 'system')),
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  entity_label text not null default '',
  company_id   uuid references public.companies (id) on delete set null,
  employee_id  uuid,
  changes      jsonb,
  details      jsonb
);
create index activity_log_company_time_idx on public.activity_log (company_id, occurred_at desc);
create index activity_log_time_idx on public.activity_log (occurred_at desc);
create index activity_log_entity_idx on public.activity_log (entity_type, entity_id);
create index activity_log_employee_idx on public.activity_log (employee_id) where employee_id is not null;
create index activity_log_actor_idx on public.activity_log (actor_id) where actor_id is not null;
