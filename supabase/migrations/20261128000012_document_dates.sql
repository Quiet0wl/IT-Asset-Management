comment on column public.items.category is 'The item type shown as "Type": Laptop, Monitor, Keyboard, Mouse… for devices and accessories alike.';

drop function private.next_document_number(uuid, text, date);
create function private.next_document_number(p_company_id uuid, p_kind text, p_on date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_series text := case p_kind when 'return' then 'RT' when 'clearance' then 'CL' when 'legacy' then 'LG' else 'ACK' end;
  y smallint := extract(year from p_on);
  v_code text;
  n integer;
begin
  if p_on is null then raise exception 'A document needs its issue date'; end if;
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

create or replace function public.create_return(
  p_employee_id uuid,
  p_item_ids uuid[],
  p_issued_on date default current_date,
  p_notes text default '',
  p_kind text default 'return'
)
returns public.custody_forms
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
  item_ids uuid[] := p_item_ids;
  bad text;
  v_item_id uuid;
begin
  perform private.lifecycle_begin();
  if p_kind not in ('return', 'clearance') then raise exception 'Unknown document kind'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if exists (select 1 from public.custody_forms f where f.employee_id = p_employee_id and f.from_company_id is not null and f.status in ('draft', 'generated')) then
    raise exception 'A company transfer is pending for this employee. Upload its signed copy or cancel it first.';
  end if;

  if p_kind = 'clearance' then
    perform private.assert_no_pending(p_employee_id, 'generate a clearance');
    item_ids := array(select a.item_id from public.assignments a where a.employee_id = p_employee_id and a.returned_on is null);
    if array_length(item_ids, 1) is null then raise exception 'This employee holds nothing: no clearance is needed'; end if;
  elsif array_length(item_ids, 1) is null then
    raise exception 'Pick at least one item';
  end if;

  select string_agg(i.name, ', ') into bad
  from public.items i left join public.assignments a on a.item_id = i.id and a.returned_on is null
  where i.id = any(item_ids) and (i.status <> 'assigned' or a.employee_id is distinct from p_employee_id);
  if bad is not null then raise exception 'Only items assigned to this employee can be returned: %', bad; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_document_number(emp.company_id, p_kind, p_issued_on), p_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'live' from public.items where id = any(item_ids);

  foreach v_item_id in array item_ids loop
    perform private.set_item_state(v_item_id, 'pending_return', emp.id, emp.name, form.number);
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
security invoker
set search_path = ''
as $$
declare
  holder uuid;
  to_emp public.employees;
  ret public.custody_forms;
  ack public.custody_forms;
begin
  perform private.lifecycle_begin();
  if array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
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

  ret := public.create_return(holder, p_item_ids, p_issued_on, p_notes, 'return');

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, linked_form_id)
  values (to_emp.company_id, p_to_employee_id, private.next_document_number(to_emp.company_id, 'acknowledgement', p_issued_on), 'acknowledgement', 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), ret.id)
  returning * into ack;
  update public.custody_forms set linked_form_id = ack.id where id = ret.id returning * into ret;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select ack.id, id, 'manual', case when condition = 'new' then 'new' else 'used' end, 'waiting' from public.items where id = any(p_item_ids);

  return next ret;
  return next ack;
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
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  form public.custody_forms;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if p_to_company_id = emp.company_id then raise exception 'Choose a different company'; end if;
  if not exists (select 1 from public.companies where id = p_to_company_id) then raise exception 'Company not found'; end if;
  perform private.assert_no_pending(p_employee_id, 'transfer to another company');
  if not exists (select 1 from public.assignments where employee_id = p_employee_id and returned_on is null) then
    raise exception 'This employee holds no assigned items';
  end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, from_company_id)
  values (p_to_company_id, p_employee_id, private.next_document_number(p_to_company_id, 'acknowledgement', p_issued_on), 'acknowledgement', 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), emp.company_id)
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, i.id, 'manual', case when i.condition = 'new' then 'new' else 'used' end, 'waiting'
  from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
  where a.employee_id = p_employee_id;
  return form;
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

create or replace function private.log_company_move(
  p_item_id uuid,
  p_employee_id uuid,
  p_employee_name text,
  p_document text,
  p_from_company_id uuid,
  p_to_company_id uuid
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
    'company_moved', 'item', it.id, private.row_label('items', to_jsonb(it)), p_to_company_id, p_employee_id, 'user', null,
    jsonb_build_object(
      'employee', p_employee_name, 'document', p_document,
      'from_company', (select name from public.companies where id = p_from_company_id),
      'to_company', (select name from public.companies where id = p_to_company_id)));
end;
$$;
revoke all on function private.log_company_move(uuid, uuid, text, text, uuid, uuid) from public, anon;
grant execute on function private.log_company_move(uuid, uuid, text, text, uuid, uuid) to authenticated;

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
