select set_config('app.quiet', 'on', false);
insert into public.companies (name, color, sort_order) values
  ('Nukhbawi',   '#262626', 1),
  ('Rakeez',   '#333333', 2),
  ('Midad', '#404040', 3),
  ('Afaq',  '#4D4D4D', 4),
  ('Sanad',   '#595959', 5),
  ('Lamsa',   '#666666', 6),
  ('Masar',  '#737373', 7),
  ('Wahj', '#808080', 8),
  ('Nawa',  '#8C8C8C', 9),
  ('Rasm', '#999999', 10),
  ('Wasl',  '#A6A6A6', 11)
on conflict (name) do nothing;

select set_config('app.quiet', 'off', false);
