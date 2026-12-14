create or replace function public.assign_items(
  p_item_ids uuid[],
  p_employee_id uuid,
  p_condition text,
  p_assigned_on date default current_date,
  p_custody_form_id uuid default null
)
returns setof public.assignments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  bad text;
begin
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot assign items to an employee who has left'; end if;

  select string_agg(name, ', ') into bad
  from public.items where id = any(p_item_ids) and (status <> 'in_stock' or company_id <> emp.company_id);
  if bad is not null then raise exception 'Not available: %', bad; end if;

  return query
  insert into public.assignments (item_id, employee_id, assigned_on, condition_out, custody_form_id)
  select id, p_employee_id, p_assigned_on, p_condition, p_custody_form_id
  from public.items where id = any(p_item_ids)
  returning *;
end;
$$;

create or replace function public.return_items(
  p_item_ids uuid[],
  p_condition text,
  p_returned_on date default current_date,
  p_reason text default 'manual'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer;
begin
  update public.assignments
  set returned_on = p_returned_on, condition_in = p_condition, return_reason = p_reason
  where item_id = any(p_item_ids) and returned_on is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.transfer_items(
  p_item_ids uuid[],
  p_to_employee_id uuid,
  p_condition text,
  p_on date default current_date
)
returns setof public.assignments
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.return_items(p_item_ids, p_condition, p_on, 'transfer');
  return query select * from public.assign_items(p_item_ids, p_to_employee_id, p_condition, p_on, null);
end;
$$;

create or replace function public.create_custody_form(
  p_employee_id uuid,
  p_item_ids uuid[],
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
  held_by_other text;
  to_assign uuid[];
begin
  if p_item_ids is null or array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'Cannot create a custody form for an employee who has left'; end if;

  select string_agg(i.name, ', ') into held_by_other
  from public.items i
  join public.assignments a on a.item_id = i.id and a.returned_on is null
  where i.id = any(p_item_ids) and a.employee_id <> p_employee_id;
  if held_by_other is not null then raise exception 'Held by another employee: %', held_by_other; end if;

  insert into public.custody_forms (company_id, employee_id, number, status, origin, issued_on, notes)
  values (emp.company_id, p_employee_id, private.next_custody_number(), 'draft', 'generated', p_issued_on, coalesce(p_notes, ''))
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source)
  select form.id, id, 'manual' from public.items where id = any(p_item_ids);

  update public.assignments set custody_form_id = form.id
  where item_id = any(p_item_ids) and employee_id = p_employee_id and returned_on is null;

  select array_agg(id) into to_assign from public.items where id = any(p_item_ids) and status = 'in_stock';
  if to_assign is not null then
    insert into public.assignments (item_id, employee_id, assigned_on, condition_out, custody_form_id)
    select id, p_employee_id, p_issued_on, condition, form.id from public.items where id = any(to_assign);
  end if;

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
begin
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;

  insert into public.custody_forms
    (company_id, employee_id, number, status, origin, issued_on, generated_path, signed_path, signed_on, needs_review, intake, notes)
  values
    (emp.company_id, p_employee_id, private.next_custody_number(),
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
        coalesce(nullif(line #>> '{new_item,name}', ''), 'Device from custody form'),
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
    if it.company_id <> emp.company_id then raise exception 'Item % belongs to another company', it.name; end if;

    insert into public.custody_items (custody_form_id, item_id, link_source) values (form.id, v_item_id, v_link);

    select employee_id into holder from public.assignments where item_id = v_item_id and returned_on is null;
    if holder = p_employee_id then
      update public.assignments set custody_form_id = form.id where item_id = v_item_id and returned_on is null;
    elsif holder is not null then
      if coalesce((line ->> 'transfer')::boolean, false) then
        perform public.return_items(array[v_item_id], it.condition, p_issued_on, 'transfer');
        perform public.assign_items(array[v_item_id], p_employee_id, it.condition, p_issued_on, form.id);
      else
        raise exception 'Item % is held by another employee', it.name;
      end if;
    elsif it.status = 'in_stock' then
      perform public.assign_items(array[v_item_id], p_employee_id, it.condition, p_issued_on, form.id);
    end if;
  end loop;

  return form;
end;
$$;

revoke all on function public.assign_items(uuid[], uuid, text, date, uuid) from public, anon;
revoke all on function public.return_items(uuid[], text, date, text) from public, anon;
revoke all on function public.transfer_items(uuid[], uuid, text, date) from public, anon;
revoke all on function public.create_custody_form(uuid, uuid[], date, text) from public, anon;
revoke all on function public.intake_custody(uuid, date, boolean, text, jsonb, jsonb, boolean, text) from public, anon;
grant execute on function public.assign_items(uuid[], uuid, text, date, uuid) to authenticated;
grant execute on function public.return_items(uuid[], text, date, text) to authenticated;
grant execute on function public.transfer_items(uuid[], uuid, text, date) to authenticated;
grant execute on function public.create_custody_form(uuid, uuid[], date, text) to authenticated;
grant execute on function public.intake_custody(uuid, date, boolean, text, jsonb, jsonb, boolean, text) to authenticated;
