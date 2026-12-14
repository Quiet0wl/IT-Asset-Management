create or replace function private.acknowledgement_kind(p_on date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_on < date '2027-01-01' then 'legacy' else 'acknowledgement' end;
$$;
revoke all on function private.acknowledgement_kind(date) from public, anon;
grant execute on function private.acknowledgement_kind(date) to authenticated;

drop function public.create_custody_form(uuid, jsonb, date, text, text);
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
  where id = any(item_ids) and (status <> 'in_stock' or company_id is distinct from emp.company_id);
  if bad is not null then raise exception 'Not in stock in this company: %', bad; end if;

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
revoke all on function public.create_custody_form(uuid, jsonb, date, text) from public, anon;
grant execute on function public.create_custody_form(uuid, jsonb, date, text) to authenticated;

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
  v_kind text := private.acknowledgement_kind(p_issued_on);
begin
  perform private.lifecycle_begin();
  if array_length(p_item_ids, 1) is null then raise exception 'Pick at least one item'; end if;
  if v_kind = 'legacy' and array_length(p_item_ids, 1) > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', array_length(p_item_ids, 1); end if;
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
  values (to_emp.company_id, p_to_employee_id, private.next_document_number(to_emp.company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), ret.id)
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
  v_kind text := private.acknowledgement_kind(p_issued_on);
  v_count integer;
begin
  perform private.lifecycle_begin();
  select * into emp from public.employees where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  if emp.status <> 'active' then raise exception 'This employee has already left'; end if;
  if p_to_company_id = emp.company_id then raise exception 'Choose a different company'; end if;
  if not exists (select 1 from public.companies where id = p_to_company_id) then raise exception 'Company not found'; end if;
  perform private.assert_no_pending(p_employee_id, 'transfer to another company');
  select count(*) into v_count from public.assignments where employee_id = p_employee_id and returned_on is null;
  if v_count = 0 then raise exception 'This employee holds no assigned items'; end if;
  if v_kind = 'legacy' and v_count > 5 then raise exception 'A legacy acknowledgement holds at most five items, and an acknowledgement dated before 1 January 2027 is on the old form: this one would hold %. Split the items, or date it 1 January 2027 or later.', v_count; end if;

  insert into public.custody_forms (company_id, employee_id, number, kind, status, origin, issued_on, notes, from_company_id)
  values (p_to_company_id, p_employee_id, private.next_document_number(p_to_company_id, v_kind, p_issued_on), v_kind, 'draft', 'generated', p_issued_on, coalesce(p_notes, ''), emp.company_id)
  returning * into form;

  insert into public.custody_items (custody_form_id, item_id, link_source, condition, line_status)
  select form.id, i.id, 'manual', case when i.condition = 'new' then 'new' else 'used' end, 'waiting'
  from public.items i join public.assignments a on a.item_id = i.id and a.returned_on is null
  where a.employee_id = p_employee_id;
  return form;
end;
$$;
