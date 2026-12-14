create or replace function public.import_assigned_item(
  p_company_id uuid,
  p_employee_number text,
  p_item jsonb,
  p_ordinal integer,
  p_on date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  emp public.employees;
  it public.items;
  v_item_id uuid;
  v_created boolean;
begin
  perform private.lifecycle_begin();
  if p_on is null then raise exception 'An item that is held needs the date it was handed over'; end if;
  select * into emp from public.employees where company_id = p_company_id and employee_number = p_employee_number;
  if not found then raise exception 'Employee % was not found in this company', p_employee_number; end if;

  select o_item_id, o_created into v_item_id, v_created from private.import_item(p_company_id, p_item, coalesce(p_ordinal, 1), emp.id, p_on);
  if v_item_id is null then return jsonb_build_object('item_id', null, 'created', false, 'reason', null); end if;

  if not v_created then
    select * into it from public.items where id = v_item_id;
    return jsonb_build_object('item_id', v_item_id, 'created', false, 'reason',
      case
        when exists (select 1 from public.assignments a where a.item_id = it.id and a.employee_id = emp.id and a.assigned_on = p_on) then null
        when it.company_id is distinct from p_company_id then 'the serial already exists in another company'
        else 'the item already exists and is ' || replace(it.status, '_', ' ')
      end);
  end if;

  perform private.open_assignment(v_item_id, emp.id, p_on, null);
  perform private.set_item_state(v_item_id, 'assigned', emp.id, emp.name, 'the import, with no acknowledgement');
  return jsonb_build_object('item_id', v_item_id, 'created', true, 'reason', null);
end;
$$;
revoke all on function public.import_assigned_item(uuid, text, jsonb, integer, date) from public, anon;
grant execute on function public.import_assigned_item(uuid, text, jsonb, integer, date) to authenticated;
