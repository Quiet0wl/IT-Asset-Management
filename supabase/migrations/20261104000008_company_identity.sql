select set_config('app.quiet', 'on', false);

alter table public.companies
  drop column header_text,
  drop column address;

update public.companies as c
set legal_name = v.legal_name
from (values
  ('Nukhbawi',   'شركة النخبوي القابضة'),
  ('Rakeez',   'شركة ركيز لتقنية المعلومات'),
  ('Midad', 'شركة مداد للإعلام'),
  ('Afaq',  'شركة آفاق للهندسة'),
  ('Sanad',   'شركة سند للخدمات المخبرية'),
  ('Lamsa',   'شركة لمسة للتصميم'),
  ('Masar',  'شركة مسار للفعاليات'),
  ('Wahj', 'شركة وهج للنقل'),
  ('Nawa',  'شركة نواة للإنتاج'),
  ('Rasm', 'شركة رسم للعلامات التجارية'),
  ('Wasl',  'شركة وصل للخدمات اللوجستية')
) as v (name, legal_name)
where c.name = v.name;

select set_config('app.quiet', 'off', false);
