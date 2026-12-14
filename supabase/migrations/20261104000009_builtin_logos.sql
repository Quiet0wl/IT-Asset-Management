select set_config('app.quiet', 'on', false);
update public.companies as c
set logo_path = 'builtin/nukhbawi.png';

select set_config('app.quiet', 'off', false);
