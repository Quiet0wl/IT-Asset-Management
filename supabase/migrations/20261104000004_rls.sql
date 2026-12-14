revoke all on all tables in schema public from anon;
grant select, insert, update, delete on
  public.companies, public.employees, public.items, public.assignments,
  public.custody_forms, public.custody_items
to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.activity_log to authenticated;
grant select, insert, update on public.custody_counters to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['companies', 'employees', 'items', 'assignments', 'custody_forms', 'custody_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$
      create policy "%1$s: signed-in users with a role can read" on public.%1$I
        for select to authenticated
        using ((select private.app_role()) in ('admin', 'viewer'))
    $p$, t);
    execute format($p$
      create policy "%1$s: admins can insert" on public.%1$I
        for insert to authenticated
        with check ((select private.app_role()) = 'admin')
    $p$, t);
    execute format($p$
      create policy "%1$s: admins can update" on public.%1$I
        for update to authenticated
        using ((select private.app_role()) = 'admin')
        with check ((select private.app_role()) = 'admin')
    $p$, t);
    execute format($p$
      create policy "%1$s: admins can delete" on public.%1$I
        for delete to authenticated
        using ((select private.app_role()) = 'admin')
    $p$, t);
  end loop;
end;
$$;

alter table public.custody_counters enable row level security;
create policy "custody_counters: admins only" on public.custody_counters
  for all to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');

alter table public.profiles enable row level security;
create policy "profiles: users read own, admins read all" on public.profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.app_role()) = 'admin');
create policy "profiles: users update own display name" on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and role = (select private.app_role()));

alter table public.activity_log enable row level security;
create policy "activity_log: signed-in users with a role can read" on public.activity_log
  for select to authenticated
  using ((select private.app_role()) in ('admin', 'viewer'));
