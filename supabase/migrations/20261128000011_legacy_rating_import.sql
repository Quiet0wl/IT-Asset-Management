alter table public.custody_forms drop constraint custody_forms_kind_check;
alter table public.custody_forms add constraint custody_forms_kind_check
  check (kind in ('acknowledgement', 'legacy', 'return', 'clearance'));
alter table public.custody_items drop constraint custody_items_form_kind_check;
alter table public.custody_items add constraint custody_items_form_kind_check
  check (form_kind in ('acknowledgement', 'legacy', 'return', 'clearance'));

drop index public.custody_items_one_live_ack;
create unique index custody_items_one_live_ack on public.custody_items (item_id)
  where form_kind in ('acknowledgement', 'legacy') and line_status = 'live';

alter table public.custody_forms add column source_file text;
create unique index custody_forms_source_file_unique on public.custody_forms (source_file) where source_file is not null;

alter table public.custody_counters drop constraint custody_counters_series_check;
alter table public.custody_counters add constraint custody_counters_series_check check (series in ('ACK', 'LG', 'RT', 'CL'));

drop function private.next_document_number(uuid, text);
create or replace function private.next_document_number(p_company_id uuid, p_kind text, p_on date default current_date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series text := case p_kind when 'return' then 'RT' when 'clearance' then 'CL' when 'legacy' then 'LG' else 'ACK' end;
  y smallint := extract(year from case when p_kind = 'legacy' then p_on else current_date end);
  v_code text;
  n integer;
begin
  select code into v_code from public.companies where id = p_company_id;
  if v_code is null then raise exception 'Company not found'; end if;
  insert into public.custody_counters (company_id, series, year, last) values (p_company_id, v_series, y, 1)
  on conflict (company_id, series, year) do update set last = public.custody_counters.last + 1
  returning last into n;
  return case v_series when 'ACK' then format('%s-%s-%s', v_code, y, lpad(n::text, 4, '0'))
                       else format('%s-%s-%s-%s', v_code, v_series, y, lpad(n::text, 4, '0')) end;
end;
$$;
revoke all on function private.next_document_number(uuid, text, date) from public, anon;
grant execute on function private.next_document_number(uuid, text, date) to authenticated;

alter table public.items
  add column rating text not null default '',
  add column color  text not null default '',
  alter column company_id drop not null,
  add constraint items_company_required check (company_id is not null or status = 'in_stock');
create index items_no_company_idx on public.items (created_at desc) where company_id is null;

alter table public.employees
  add column position_ar       text not null default '',
  add column department_number text not null default '',
  add column job               text not null default '';

create or replace function private.release_ack_line(p_item_id uuid, p_on date, p_by_form_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.custody_items set line_status = 'released', released_on = p_on, released_by_form_id = p_by_form_id
  where item_id = p_item_id and form_kind in ('acknowledgement', 'legacy') and line_status = 'live';
$$;

drop function public.create_custody_form(uuid, jsonb, date, text);
create or replace function public.create_custody_form(
  p_employee_id uuid,
  p_items jsonb,
  p_issued_on date default current_date,
  p_notes text default '',
  p_kind text default 'acknowledgement'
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
begin
  perform private.lifecycle_begin();
  if p_kind not in ('acknowledgement', 'legacy') then raise exception 'Unknown document kind'; end if;
  item_ids := array(select (e ->> 'item_id')::uuid from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e);
  if array_length(item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if p_kind = 'legacy' and array_length(item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create an acknowledgement for an employee who has left'; end if;
  perform private.assert_no_pending(p_employee_id, 'create an acknowledgement');

  select string_agg(name, ', ') into bad from public.items
  where id = any(item_ids) and (status <> 'in_stock' or company_id is distinct from emp.company_id);
  if bad is not null then raise exception 'Not in stock in this company: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, p_kind, p_issued_on), p_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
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
revoke all on function public.create_custody_form(uuid, jsonb, date, text, text) from public, anon;
grant execute on function public.create_custody_form(uuid, jsonb, date, text, text) to authenticated;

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
    (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, 'acknowledgement'), 'acknowledgement',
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
      perform private.set_item_state(line.item_id, 'assigned', emp.id, emp.name, form.number);
    end loop;
    update public.employees set company_id = form.company_id where id = emp.id;

  elsif form.kind in ('acknowledgement', 'legacy') then
    if form.linked_form_id is not null then
      select * into linked from public.custody_forms where id = form.linked_form_id;
      if linked.status <> 'signed' then raise exception 'Upload the signed return % before the acknowledgement', linked.number; end if;
    end if;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.set_item_state(line.item_id, 'assigned', emp.id, emp.name, form.number);
    end loop;

  else
    if form.linked_form_id is not null then select * into linked from public.custody_forms where id = form.linked_form_id; end if;
    v_reason := case when linked.id is not null then 'transfer' when form.kind = 'clearance' then 'clearance' else 'manual' end;
    for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
      perform private.release_ack_line(line.item_id, p_signed_on, form.id);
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

create or replace function public.cancel_document(p_form_id uuid)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  form public.custody_forms;
  linked public.custody_forms;
  line record;
begin
  perform private.lifecycle_begin();
  select * into form from public.custody_forms where id = p_form_id for update;
  if not found then raise exception 'Document not found'; end if;
  if form.status = 'signed' then raise exception 'A signed document cannot be cancelled'; end if;
  if form.status = 'void' then return form; end if;
  if form.linked_form_id is not null then select * into linked from public.custody_forms where id = form.linked_form_id; end if;

  if form.kind in ('acknowledgement', 'legacy') and form.from_company_id is not null then
    update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id;
  elsif form.kind in ('acknowledgement', 'legacy') then
    if linked.id is not null and linked.status <> 'signed' then
      update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id;
      perform public.cancel_document(linked.id);
    else
      for line in select ci.item_id from public.custody_items ci where ci.custody_form_id = form.id and ci.line_status = 'live' loop
        perform private.close_assignment(line.item_id, current_date, 'cancelled');
        update public.custody_items set line_status = 'released', released_on = current_date where custody_form_id = form.id and item_id = line.item_id;
        perform private.set_item_state(line.item_id, 'in_stock', form.employee_id, form.employee_name, form.number);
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
  if not exists (select 1 from public.companies where id = p_company_id) then raise exception 'Company not found'; end if;
  if it.serial_key is not null and exists (select 1 from public.items where company_id = p_company_id and serial_key = it.serial_key) then
    raise exception 'An item with this serial number already exists in that company';
  end if;
  update public.items set company_id = p_company_id where id = p_item_id returning * into it;
  return it;
end;
$$;
revoke all on function public.set_item_company(uuid, uuid) from public, anon;
grant execute on function public.set_item_company(uuid, uuid) to authenticated;

create or replace function public.import_employees(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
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
revoke all on function public.import_employees(jsonb) from public, anon;
grant execute on function public.import_employees(jsonb) to authenticated;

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
  v_count integer;
begin
  o_created := false;
  if v_key is not null then
    select id into o_item_id from public.items where serial_key = v_key order by (company_id is not distinct from p_company_id) desc limit 1;
    if o_item_id is not null then return; end if;
  else
    select count(*) into v_count
    from public.items i
    where i.serial_key is null and i.company_id is not distinct from p_company_id
      and i.name = p_item ->> 'name' and i.model = coalesce(p_item ->> 'model', '')
      and case when p_employee_id is null then i.status = 'in_stock'
               else exists (select 1 from public.assignments a where a.item_id = i.id and a.employee_id = p_employee_id and a.assigned_on = p_on) end;
    if v_count >= greatest(p_ordinal, 1) then return; end if;
  end if;

  insert into public.items (company_id, kind, category, name, brand, model, serial, condition, rating, color, notes, source)
  values (p_company_id, coalesce(p_item ->> 'kind', 'device'), coalesce(p_item ->> 'category', ''), p_item ->> 'name', coalesce(p_item ->> 'brand', ''),
          coalesce(p_item ->> 'model', ''), v_serial, coalesce(p_item ->> 'condition', 'good'), coalesce(p_item ->> 'rating', ''),
          coalesce(p_item ->> 'color', ''), coalesce(p_item ->> 'notes', ''), 'import')
  returning id into o_item_id;
  o_created := true;
end;
$$;
revoke all on function private.import_item(uuid, jsonb, integer, uuid, date) from public, anon;
grant execute on function private.import_item(uuid, jsonb, integer, uuid, date) to authenticated;

create or replace function public.import_stock_item(p_company_id uuid, p_item jsonb, p_ordinal integer default 1)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item_id uuid;
  v_created boolean;
begin
  perform private.lifecycle_begin();
  select o_item_id, o_created into v_item_id, v_created from private.import_item(p_company_id, p_item, p_ordinal, null, null);
  return jsonb_build_object('item_id', v_item_id, 'created', v_created);
end;
$$;
revoke all on function public.import_stock_item(uuid, jsonb, integer) from public, anon;
grant execute on function public.import_stock_item(uuid, jsonb, integer) to authenticated;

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
  v_state text := case when p_signed then 'assigned' else 'on_hold' end;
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
    insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, signed_path, signed_on, source_file)
    values (p_company_id, emp.id, private.next_document_number(p_company_id, 'legacy', p_issued_on), 'legacy',
            case when p_signed then 'signed' else 'draft' end, case when p_signed then 'uploaded' else 'generated' end, p_issued_on,
            case when p_signed then p_file_path end, case when p_signed then p_issued_on end, case when p_signed then p_source_file end)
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
revoke all on function public.import_legacy_document(uuid, text, date, boolean, text, text, jsonb) from public, anon;
grant execute on function public.import_legacy_document(uuid, text, date, boolean, text, text, jsonb) to authenticated;
