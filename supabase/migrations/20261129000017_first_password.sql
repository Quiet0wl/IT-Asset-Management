alter table public.profiles add column must_change_password boolean not null default false;
comment on column public.profiles.must_change_password is
  'Set when an administrator adds the user with a default password; cleared by the admin-users edge function once the user has chosen their own.';

create or replace function private.app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where user_id = (select auth.uid()) and not must_change_password;
$$;
