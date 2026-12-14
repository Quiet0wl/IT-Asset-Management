select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

alter table public.custody_forms add column imported boolean not null default false;
comment on column public.custody_forms.imported is 'The document came from the Full import (set by import_legacy_document).';

update public.custody_forms f set imported = true
where f.intake is null
  and ((f.origin = 'uploaded' and f.source_file is not null)
       or exists (select 1 from public.custody_items ci join public.items i on i.id = ci.item_id
                  where ci.custody_form_id = f.id and i.source = 'import' and i.created_at = f.created_at));

create or replace function public.import_legacy_document(
  p_company_id uuid,
  p_employee_number text,
  p_issued_on date,
  p_signed boolean,
  p_source_file text,
  p_file_path text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  line jsonb;
  it public.items;
  v_item_id uuid;
  v_created boolean;
  v_form_created boolean := false;
  v_items_created integer := 0;
  v_linked integer := 0;
  v_existing integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_imported boolean := not p_signed and p_issued_on < date '2027-01-01';
  v_state text := case when p_signed or p_issued_on < date '2027-01-01' then 'assigned' else 'on_hold' end;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where company_id = p_company_id and employee_number = p_employee_number;
  if not found then raise exception 'Employee % was not found in this company', p_employee_number; end if;

  if p_signed then
    if coalesce(p_source_file, '') = '' then raise exception 'A signed document needs its file name'; end if;
    select * into form from public.custody_forms where source_file = p_source_file;
  else
    select * into form from public.custody_forms
    where employee_id = emp.id and kind = 'legacy' and issued_on = p_issued_on and origin = 'generated' and status in ('draft', 'generated')
    order by created_at limit 1;
  end if;

  if form.id is null then
    insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, signed_path, signed_on, source_file, from_import, imported)
    values (p_company_id, emp.id, private.next_document_number(p_company_id, 'legacy', p_issued_on), 'legacy',
            case when p_signed then 'signed' else 'draft' end, case when p_signed then 'uploaded' else 'generated' end, p_issued_on,
            case when p_signed then p_file_path end, case when p_signed then p_issued_on end, case when p_signed then p_source_file end, v_imported, true)
    returning * into form;
    v_form_created := true;
  end if;

  for line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select o_item_id, o_created into v_item_id, v_created
    from private.import_item(p_company_id, line -> 'item', coalesce((line ->> 'ordinal')::integer, 1), emp.id, p_issued_on);
    if v_item_id is null then v_existing := v_existing + 1; continue; end if;
    if v_created then v_items_created := v_items_created + 1; end if;

    if exists (select 1 from public.custody_items where custody_form_id = form.id and item_id = v_item_id) then
      v_existing := v_existing + 1;
      continue;
    end if;
    select * into it from public.items where id = v_item_id;
    if it.status <> 'in_stock' or it.company_id is distinct from p_company_id then
      v_skipped := v_skipped || jsonb_build_object('item', private.row_label('items', to_jsonb(it)),
        'reason', case when it.company_id is distinct from p_company_id then 'the serial already exists in another company' else 'the item is already ' || replace(it.status, '_', ' ') end);
      continue;
    end if;

    insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
    values (form.id, v_item_id, 'manual', case when line ->> 'ack_condition' = 'new' then 'new' else 'used' end, 'live');
    perform private.open_assignment(v_item_id, emp.id, p_issued_on, form.id);
    perform private.set_item_state(v_item_id, v_state, emp.id, emp.name, form.number);
    v_linked := v_linked + 1;
  end loop;

  if not p_signed and (select count(*) from public.custody_items where custody_form_id = form.id and line_status = 'live') > 5 then
    raise exception 'A legacy acknowledgement holds at most five items (% on %)', p_employee_number, p_issued_on;
  end if;

  return jsonb_build_object('form_id', form.id, 'number', form.number, 'form_created', v_form_created, 'items_created', v_items_created,
                            'items_linked', v_linked, 'items_existing', v_existing, 'skipped', v_skipped);
end;
$$;

create table public.company_documents (
  company_id   uuid not null references public.companies (id) on delete cascade,
  kind         text not null check (kind in ('commercial_registration', 'vat_certificate', 'national_address')),
  file_path    text not null,
  file_name    text not null,
  content_type text not null,
  size_bytes   bigint not null check (size_bytes >= 0),
  uploaded_at  timestamptz not null default now(),
  uploaded_by  uuid default auth.uid(),
  primary key (company_id, kind)
);
comment on table public.company_documents is 'Each company''s Commercial Registration, VAT Certificate and National Address. IT users only.';

grant select, insert, update, delete on public.company_documents to authenticated;
grant select, insert, update, delete on public.company_documents to service_role;
alter table public.company_documents enable row level security;
create policy "company documents: IT reads" on public.company_documents
  for select to authenticated
  using ((select private.app_role()) = 'admin');
create policy "company documents: IT adds" on public.company_documents
  for insert to authenticated
  with check ((select private.app_role()) = 'admin');
create policy "company documents: IT replaces" on public.company_documents
  for update to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');
create policy "company documents: IT deletes" on public.company_documents
  for delete to authenticated
  using ((select private.app_role()) = 'admin');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-documents', 'company-documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "company documents files: IT reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'company-documents' and (select private.app_role()) = 'admin');
create policy "company documents files: IT uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'company-documents' and (select private.app_role()) = 'admin');
create policy "company documents files: IT replaces" on storage.objects
  for update to authenticated
  using (bucket_id = 'company-documents' and (select private.app_role()) = 'admin')
  with check (bucket_id = 'company-documents' and (select private.app_role()) = 'admin');
create policy "company documents files: IT deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'company-documents' and (select private.app_role()) = 'admin');

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
