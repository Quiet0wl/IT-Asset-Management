select set_config('app.quiet', 'on', false);
select set_config('app.lifecycle', 'on', false);

alter table public.profiles add column language text not null default 'en' constraint profiles_language_check check (language in ('en', 'ar'));
comment on column public.profiles.language is 'The language the user chose for the site: en (English) or ar (Arabic).';

create function public.set_my_language(p_language text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quiet text := coalesce(current_setting('app.quiet', true), '');
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  if p_language is null or p_language not in ('en', 'ar') then
    raise exception 'The language must be English or Arabic.';
  end if;
  perform set_config('app.quiet', 'on', true);
  update public.profiles set language = p_language where user_id = (select auth.uid());
  perform set_config('app.quiet', v_quiet, true);
end;
$$;
revoke all on function public.set_my_language(text) from public, anon;
grant execute on function public.set_my_language(text) to authenticated;

with macs as (
  select id, (substring(model from '(?i)\mm(\d{1,2})\M'))::int as chip, model ~* '\m(intel|i[3579])\M' as intel
  from public.items
  where (name || ' ' || model) ~* 'mac' and (btrim(brand) = '' or brand ~* 'apple')
), rated as (
  select id,
    case
      when chip >= 4 then 'Excellent'
      when chip = 3 then 'Good'
      when chip = 2 then 'Fair'
      when chip = 1 then 'Basic'
      when chip is null and intel then 'Old'
    end as rating
  from macs
)
update public.items i set rating = r.rating
from rated r
where i.id = r.id and r.rating is not null and i.rating is distinct from r.rating;

update public.items set rating = '' where rating = 'Trainee';

select set_config('app.lifecycle', 'off', false);
select set_config('app.quiet', 'off', false);
