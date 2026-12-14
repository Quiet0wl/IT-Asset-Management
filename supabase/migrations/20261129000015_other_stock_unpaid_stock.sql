create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
create unique index suppliers_name_unique on public.suppliers (lower(trim(name)));

grant select, insert, update, delete on public.suppliers to authenticated;
alter table public.suppliers enable row level security;
create policy "suppliers: signed-in users with a role can read" on public.suppliers
  for select to authenticated
  using ((select private.app_role()) in ('admin', 'viewer'));
create policy "suppliers: admins can insert" on public.suppliers
  for insert to authenticated
  with check ((select private.app_role()) = 'admin');
create policy "suppliers: admins can update" on public.suppliers
  for update to authenticated
  using ((select private.app_role()) = 'admin')
  with check ((select private.app_role()) = 'admin');
create policy "suppliers: admins can delete" on public.suppliers
  for delete to authenticated
  using ((select private.app_role()) = 'admin');

create or replace function private.entity_type(p_table text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_table
    when 'companies' then 'company'
    when 'employees' then 'employee'
    when 'items' then 'item'
    when 'custody_forms' then 'custody_form'
    when 'profiles' then 'profile'
    when 'suppliers' then 'supplier'
    else p_table
  end;
$$;
create trigger log_suppliers after insert or update or delete on public.suppliers for each row execute function private.log_row_change();

alter table public.items drop constraint items_condition_check;
alter table public.assignments drop constraint assignments_condition_out_check;
alter table public.assignments drop constraint assignments_condition_in_check;

alter table public.items disable trigger user;
update public.items set condition = 'used' where condition <> 'used';
alter table public.items enable trigger user;

alter table public.assignments disable trigger user;
update public.assignments set condition_out = 'used' where condition_out in ('good', 'damaged');
update public.assignments set condition_in = 'used' where condition_in in ('good', 'damaged');
alter table public.assignments enable trigger user;

alter table public.items alter column condition set default 'used';
alter table public.items add constraint items_condition_check check (condition in ('new', 'used'));
alter table public.assignments add constraint assignments_condition_out_check check (condition_out in ('new', 'used'));
alter table public.assignments add constraint assignments_condition_in_check check (condition_in is null or condition_in in ('new', 'used'));

alter table public.items add column supplier_id uuid references public.suppliers (id) on delete restrict;
create index items_supplier_idx on public.items (supplier_id) where supplier_id is not null;

alter table public.items drop constraint items_company_required;
alter table public.items add constraint items_company_required
  check (company_id is not null or status = 'in_stock' or (supplier_id is not null and status = 'on_hold'));
alter table public.items add constraint items_new_came_from_unpaid_stock check (condition <> 'new' or supplier_id is not null);
alter table public.items add constraint items_unpaid_stock_is_new check (company_id is not null or supplier_id is null or condition = 'new');

comment on column public.items.supplier_id is 'Set for an item that entered through Unpaid stock; with no company the item is in Unpaid stock.';

create or replace function private.guard_items()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status not in ('in_stock', 'retired') then
      raise exception 'Items linked to an employee cannot be deleted. Return them through a signed document first.';
    end if;
    return old;
  end if;
  if private.lifecycle_on() then return new; end if;
  if tg_op = 'INSERT' then
    if new.supplier_id is not null and new.company_id is not null then
      raise exception 'Only an item added to Unpaid stock has a supplier.';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    raise exception 'The state of an item changes only through custody documents.';
  end if;
  if new.company_id is distinct from old.company_id then
    raise exception 'Items change company only through a signed document.';
  end if;
  if (new.supplier_id is null) <> (old.supplier_id is null) then
    raise exception 'An item enters Unpaid stock only when it is added, and keeps its supplier afterwards.';
  end if;
  if new.condition = 'new' and old.condition <> 'new' then
    raise exception 'An item becomes New again only by going back to Unpaid stock.';
  end if;
  return new;
end;
$$;
drop trigger guard_items on public.items;
create trigger guard_items before insert or update or delete on public.items for each row execute function private.guard_items();

drop function private.log_company_move(uuid, uuid, text, text, uuid, uuid);
create function private.log_company_move(
  p_item_id uuid,
  p_employee_id uuid,
  p_employee_name text,
  p_document text,
  p_from_company_id uuid,
  p_to_company_id uuid,
  p_reason text default 'company_transfer'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.items;
begin
  select * into it from public.items where id = p_item_id;
  if not found then raise exception 'Item not found'; end if;
  perform private.log_activity(
    'company_moved', 'item', it.id, private.row_label('items', to_jsonb(it)), coalesce(p_to_company_id, p_from_company_id), p_employee_id, 'user', null,
    jsonb_build_object(
      'employee', p_employee_name, 'document', p_document, 'reason', p_reason,
      'from_company', coalesce((select name from public.companies where id = p_from_company_id), 'Unpaid stock'),
      'to_company', coalesce((select name from public.companies where id = p_to_company_id), 'Unpaid stock')));
end;
$$;
revoke all on function private.log_company_move(uuid, uuid, text, text, uuid, uuid, text) from public, anon;
grant execute on function private.log_company_move(uuid, uuid, text, text, uuid, uuid, text) to authenticated;

create or replace function private.settle_condition(p_item_id uuid, p_on date)
returns void
language sql
set search_path = ''
as $$
  update public.items i set condition = 'used'
  from public.assignments a
  where i.id = p_item_id and i.condition = 'new' and i.status in ('assigned', 'pending_return')
    and a.item_id = i.id and a.returned_on is null and p_on - a.assigned_on > 7;
$$;
revoke all on function private.settle_condition(uuid, date) from public, anon;
grant execute on function private.settle_condition(uuid, date) to authenticated;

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
  bad text;
  v_item_id uuid;
  v_kind text := private.acknowledgement_kind(p_issued_on);
begin
  perform private.lifecycle_begin();
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if v_kind = 'legacy' and array_length(item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', array_length(item_ids, 1); end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;
  perform private.assert_no_pending(p_employee_id, 'create an acknowledgement');

  select string_agg(name, ', ') into bad from public.items
  where id = any(item_ids) and (status <> 'in_stock' or (company_id is null and supplier_id is null));
  if bad is not null then raise exception 'Not in stock, or without a company: %', bad; end if;
  select string_agg(i.name, ', ') into bad from public.items i
  where i.id = any(item_ids) and i.company_id is distinct from emp.company_id and i.serial_key is not null
    and exists (select 1 from public.items o where o.company_id = emp.company_id and o.serial_key = i.serial_key);
  if bad is not null then raise exception 'The company of the employee already has an item with the same serial number: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, (e ->> 'item_id')::uuid, 'manual', case when e ->> 'condition' = 'new' then 'new' else 'used' end, 'live'
  from jsonb_array_elements(p_items) e;

  foreach v_item_id in array item_ids loop
    perform private.open_assignment(v_item_id, p_employee_id, p_issued_on, form.id);
    perform private.set_item_state(v_item_id, 'on_hold', emp.id, emp.name, form.number);
  end loop;
  return form;
end;
$$;

create or replace function public.sign_document(
  p_form_id uuid,
  p_file_path text,
  p_signed_on date default current_date
)
returns public.custody_forms
language plpgsql
security invoker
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
  perform private.lifecycle_begin();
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
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
      perform private.settle_condition(line.item_id, p_signed_on);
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

create or replace function public.admin_delete_employee(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp public.employees;
  line record;
  f record;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id for update;
  if not found then raise exception 'Employee not found'; end if;

  for f in select * from public.custody_forms where employee_id = emp.id and status in ('draft', 'generated') loop
    update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = f.id and line_status <> 'released';
    update public.custody_forms set status = 'void' where id = f.id;
    if f.linked_form_id is not null then
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = f.linked_form_id and line_status <> 'released';
      update public.custody_forms set status = 'void' where id = f.linked_form_id and status in ('draft', 'generated');
    end if;
  end loop;

  for line in select a.item_id from public.assignments a where a.employee_id = emp.id and a.returned_on is null loop
    perform private.release_ack_line(line.item_id, current_date, null);
    perform private.settle_condition(line.item_id, current_date);
    perform private.close_assignment(line.item_id, current_date, 'admin_delete');
    perform private.set_item_state(line.item_id, 'in_stock', emp.id, emp.name, null, true);
  end loop;

  perform private.log_activity('admin_delete', 'employee', emp.id, emp.name, emp.company_id, emp.id, 'user', null,
    jsonb_build_object('employee', emp.name, 'admin_delete', true));
  delete from public.employees where id = emp.id;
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
  v_state text := case when p_signed then 'assigned' else 'on_hold' end;
begin
  perform private.lifecycle_begin();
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

create or replace function public.set_item_company(p_item_id uuid, p_company_id uuid)
returns public.items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  it public.items;
begin
  perform private.lifecycle_begin();
  select * into it from public.items where id = p_item_id for update;
  if not found then raise exception 'Item not found'; end if;
  if it.company_id is not null then raise exception 'Item % already belongs to a company', it.name; end if;
  if it.supplier_id is not null then raise exception 'Item % is in Unpaid stock: it joins a company when an acknowledgement for it is signed', it.name; end if;
  if not exists (select 1 from public.companies where id = p_company_id) then raise exception 'Company not found'; end if;
  if it.serial_key is not null and exists (select 1 from public.items where company_id = p_company_id and serial_key = it.serial_key) then
    raise exception 'An item with this serial number already exists in that company';
  end if;
  update public.items set company_id = p_company_id where id = p_item_id returning * into it;
  return it;
end;
$$;

create or replace function public.return_to_unpaid_stock(p_item_id uuid)
returns public.items
language plpgsql
security invoker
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
  perform private.lifecycle_begin();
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
  return it;
end;
$$;
revoke all on function public.return_to_unpaid_stock(uuid) from public, anon;
grant execute on function public.return_to_unpaid_stock(uuid) to authenticated;

create or replace function private.import_item(
  p_company_id uuid,
  p_item jsonb,
  p_ordinal integer,
  p_employee_id uuid,
  p_on date,
  out o_item_id uuid,
  out o_created boolean
)
language plpgsql
set search_path = ''
as $$
declare
  v_serial text := nullif(trim(coalesce(p_item ->> 'serial', '')), '');
  v_key text := nullif(upper(regexp_replace(coalesce(v_serial, ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_supplier uuid := (p_item ->> 'supplier_id')::uuid;
  v_count integer;
begin
  o_created := false;
  if v_key is not null then
    select id into o_item_id from public.items where serial_key = v_key order by (company_id is not distinct from p_company_id) desc limit 1;
    if o_item_id is not null then return; end if;
  else
    select count(*) into v_count
    from public.items i
    where i.serial_key is null and i.company_id is not distinct from p_company_id and i.supplier_id is not distinct from v_supplier
      and i.name = p_item ->> 'name' and i.model = coalesce(p_item ->> 'model', '')
      and case when p_employee_id is null then i.status = 'in_stock'
               else exists (select 1 from public.assignments a where a.item_id = i.id and a.employee_id = p_employee_id and a.assigned_on = p_on) end;
    if v_count >= greatest(p_ordinal, 1) then return; end if;
  end if;

  insert into public.items (company_id, supplier_id, kind, category, name, brand, model, serial, condition, rating, color, notes, source)
  values (p_company_id, v_supplier, coalesce(p_item ->> 'kind', 'device'), coalesce(p_item ->> 'category', ''), p_item ->> 'name', coalesce(p_item ->> 'brand', ''),
          coalesce(p_item ->> 'model', ''), v_serial,
          case when v_supplier is not null then 'new' else 'used' end, coalesce(p_item ->> 'rating', ''),
          coalesce(p_item ->> 'color', ''), coalesce(p_item ->> 'notes', ''), 'import')
  returning id into o_item_id;
  o_created := true;
end;
$$;

create or replace function public.import_stock_item(p_company_id uuid, p_item jsonb, p_ordinal integer default 1)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_supplier text := nullif(trim(coalesce(p_item ->> 'supplier', '')), '');
  v_supplier_id uuid;
  v_item_id uuid;
  v_created boolean;
begin
  perform private.lifecycle_begin();
  if v_supplier is not null then
    if p_company_id is not null then raise exception 'An item with a supplier goes to Unpaid stock and has no company'; end if;
    select id into v_supplier_id from public.suppliers where lower(trim(name)) = lower(v_supplier);
    if v_supplier_id is null then
      insert into public.suppliers (name) values (v_supplier) returning id into v_supplier_id;
    end if;
  end if;
  select o_item_id, o_created into v_item_id, v_created
  from private.import_item(p_company_id, p_item || jsonb_build_object('supplier_id', v_supplier_id), p_ordinal, null, null);
  return jsonb_build_object('item_id', v_item_id, 'created', v_created);
end;
$$;
