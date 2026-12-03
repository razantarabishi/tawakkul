-- Run this complete file once in Supabase SQL Editor. No existing table is changed.
-- Admin writes are deliberately not granted yet: integrate the verified trusted-role
-- authorization when the Admin editor is implemented. SQL Editor can edit the rows now.
-- Image URLs are empty. Use public HTTPS Storage URLs when images are approved.
begin;

create table public.story_pages (
  locale text primary key check (locale in ('en', 'ar')),
  title_lines text[] not null check (cardinality(title_lines) between 1 and 6),
  closing_lines text[] not null check (cardinality(closing_lines) between 1 and 6),
  hero_image_url text check (hero_image_url is null or hero_image_url ~ '^https://'),
  hero_alt text not null default '',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.story_sections (
  locale text not null references public.story_pages(locale),
  section_key text not null check (section_key ~ '^[a-z][a-z0-9_-]{0,63}$'),
  sort_order integer not null check (sort_order >= 0),
  layout text not null check (layout in ('vision', 'image-text', 'text-image', 'gallery')),
  label text not null check (char_length(label) between 1 and 160),
  title_lines text[] not null default '{}' check (cardinality(title_lines) <= 6),
  body text check (char_length(body) <= 10000),
  note text check (char_length(note) <= 2000),
  images jsonb not null default '[]'::jsonb
    check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 12),
  cta_label text check (char_length(cta_label) <= 160),
  cta_route text check (cta_route is null or (cta_route ~ '^/[^/]' and cta_route !~ '[[:cntrl:]]')),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (locale, section_key)
);
create index story_sections_display_order on public.story_sections(locale, sort_order, section_key);

create function public.set_story_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.set_story_updated_at() from public, anon, authenticated;
create trigger story_pages_updated_at before update on public.story_pages
for each row execute function public.set_story_updated_at();
create trigger story_sections_updated_at before update on public.story_sections
for each row execute function public.set_story_updated_at();

alter table public.story_pages enable row level security;
alter table public.story_sections enable row level security;
revoke all on public.story_pages, public.story_sections from public, anon, authenticated;
grant select on public.story_pages, public.story_sections to anon, authenticated;
create policy "Read published story pages" on public.story_pages
for select to anon, authenticated using (is_published);
create policy "Read published story sections" on public.story_sections
for select to anon, authenticated using (
  is_published and exists (
    select 1 from public.story_pages p where p.locale = story_sections.locale and p.is_published
  )
);

insert into public.story_pages (locale, title_lines, closing_lines, hero_image_url, hero_alt, is_published) values
('en', array['A different', 'perspective', 'on modesty.']::text[], array['Tawakkul —', 'modesty,', 'everywhere.']::text[], null, 'Woman in a flowing black set walking past monumental concrete architecture', true),
('ar', array['منظور مختلف', 'للاحتشام.']::text[], array['توكُّل —', 'الاحتشام', 'في كل مكان.']::text[], null, 'امرأة ترتدي طقمًا أسود انسيابيًا أمام عمارة خرسانية بارزة', true);

insert into public.story_sections (locale, section_key, sort_order, layout, label, title_lines, body, note, images, cta_label, is_published) values
('en', 'vision', 1, 'vision', '01 — The vision', array[]::text[], 'Tawakkul was founded on a simple conviction: modest fashion can be distinctive, contemporary and uncompromising — beyond the ordinary.', 'The founder’s personal story and brand history will be added in the brand’s own words. No biographical details are assumed here.', '[]'::jsonb, null, true),
('en', 'identity', 2, 'image-text', '02 — Identity', array['Russian-inspired.', 'Contemporary at heart.']::text[], 'Tawakkul draws on the elegance of Russian style — long lines, considered outerwear, a certain composure — and reinterprets it through a contemporary modest lens.', null, '[{"url":null,"alt":"Woman in a long charcoal coat on a snowy boulevard"}]'::jsonb, null, true),
('en', 'fabric', 3, 'text-image', '03 — Fabric', array['The importance', 'of premium fabrics.']::text[], 'Fabric is where every Tawakkul piece begins. Hand, weight and drape decide how a garment moves, how it covers, and how it feels to wear through a long day.', null, '[{"url":null,"alt":"Close-up of hood seam construction"}]'::jsonb, null, true),
('en', 'function', 4, 'gallery', '04 — Fashion & function', array['Made to move.', 'Designed to cover.']::text[], null, null, '[{"url":null,"alt":"Running on an outdoor track"},{"url":null,"alt":"Hiking on a mountain ridge"},{"url":null,"alt":"Walking along the seashore in modest swimwear"}]'::jsonb, null, true),
('en', 'everyday', 5, 'image-text', '05 — Everyday', array['Modesty in every', 'aspect of life.']::text[], 'From the morning commute to the mountain trail, from the city boulevard to the shoreline — Tawakkul is designed for the whole of life, not just a single occasion.', null, '[{"url":null,"alt":"Woman in a burgundy abaya on a historic street"}]'::jsonb, 'Discover the collection', true),
('ar', 'vision', 1, 'vision', '٠١ — الرؤية', array[]::text[], 'تأسّس توكُّل على قناعة بسيطة: يمكن للأزياء المحتشمة أن تكون متميّزة ومعاصرة وثابتة على مبادئها — أبعد من المألوف.', 'ستُضاف قصة المؤسّس وتاريخ العلامة بكلمات العلامة نفسها. لا نفترض هنا أي تفاصيل عن السيرة الشخصية.', '[]'::jsonb, null, true),
('ar', 'identity', 2, 'image-text', '٠٢ — الهوية', array['بإلهام روسي.', 'وروح معاصرة.']::text[], 'يستلهم توكُّل أناقة الأسلوب الروسي — خطوطه الطويلة، ومعاطفه المدروسة، واتّزانه الخاص — ويعيد تقديمها برؤية معاصرة للأزياء المحتشمة.', null, '[{"url":null,"alt":"امرأة ترتدي معطفًا فحميًا طويلًا في شارع مغطّى بالثلج"}]'::jsonb, null, true),
('ar', 'fabric', 3, 'text-image', '٠٣ — الأقمشة', array['أهمية الأقمشة', 'الفاخرة.']::text[], 'تبدأ كل قطعة من توكُّل بالقماش. ملمسه ووزنه وانسداله تحدّد كيف تتحرّك القطعة، وكيف تغطّي الجسم، وكيف تشعرون عند ارتدائها طوال اليوم.', null, '[{"url":null,"alt":"تفصيل قريب لخياطة غطاء الرأس"}]'::jsonb, null, true),
('ar', 'function', 4, 'gallery', '٠٤ — الأناقة والوظيفة', array['صُمّمت للحركة.', 'وللاحتشام.']::text[], null, null, '[{"url":null,"alt":"الجري على مضمار خارجي"},{"url":null,"alt":"المشي على درب جبلي"},{"url":null,"alt":"المشي على الشاطئ بملابس سباحة محتشمة"}]'::jsonb, null, true),
('ar', 'everyday', 5, 'image-text', '٠٥ — كل يوم', array['الاحتشام في كل', 'تفاصيل الحياة.']::text[], 'من رحلة الصباح إلى الدرب الجبلي، ومن شوارع المدينة إلى شاطئ البحر — صُمّم توكُّل للحياة بكل تفاصيلها، وليس لمناسبة واحدة فقط.', null, '[{"url":null,"alt":"امرأة ترتدي عباءة عنّابية في شارع تاريخي"}]'::jsonb, 'اكتشفوا المجموعة', true);

commit;

-- Verification after running (read-only):
-- select locale, is_published from public.story_pages order by locale;
-- select locale, section_key, sort_order, images from public.story_sections order by locale, sort_order;
-- Expected: two published pages, five published sections per locale, all image URLs null.
-- Optional public-read verification (run as one transaction in SQL Editor):
-- begin;
-- set local role anon;
-- select locale from public.story_pages order by locale;
-- select locale, count(*) from public.story_sections group by locale;
-- select has_table_privilege(current_user, 'public.story_pages', 'UPDATE'); -- false
-- rollback;
-- cta_route is null until the shop route exists; its label is seeded for the design.
