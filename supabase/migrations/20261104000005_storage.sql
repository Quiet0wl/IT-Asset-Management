insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('custody', 'custody', false, 15728640,
   array['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create policy "custody files: signed-in users with a role can read" on storage.objects
  for select to authenticated
  using (bucket_id = 'custody' and (select private.app_role()) in ('admin', 'viewer'));

create policy "custody files: admins can upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'custody' and (select private.app_role()) = 'admin');

create policy "custody files: admins can replace" on storage.objects
  for update to authenticated
  using (bucket_id = 'custody' and (select private.app_role()) = 'admin')
  with check (bucket_id = 'custody' and (select private.app_role()) = 'admin');

create policy "custody files: admins can delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'custody' and (select private.app_role()) = 'admin');
