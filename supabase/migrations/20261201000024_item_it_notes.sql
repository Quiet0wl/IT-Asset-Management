select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

create table public.item_it_notes (
  item_id uuid primary key references public.items(id) on delete cascade,
  notes text not null constraint item_it_notes_notes_length check (char_length(notes) between 1 and 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users(id) on delete set null
);
comment on table public.item_it_notes is 'The IT team''s note on an item (IT users only); an item with no note has no row.';
create index item_it_notes_updated_by_idx on public.item_it_notes (updated_by);

create trigger set_updated_at_item_it_notes before update on public.item_it_notes for each row execute function private.set_updated_at();

alter table public.item_it_notes enable row level security;
revoke all on public.item_it_notes from anon, authenticated;
grant select, insert, update, delete on public.item_it_notes to authenticated;
create policy "item it notes: IT users only" on public.item_it_notes for all to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
