-- Run this complete file once in Supabase SQL Editor.
-- Adds only kids_pages; does not alter any existing table or product catalog.
-- Edit these rows in Table Editor until the Admin content editor is implemented.
-- Customer browsers may read published rows only. No browser writes are granted.
-- Admin write policies must use the verified trusted-role authorization later.
-- Image URLs start NULL, preserving blank image spaces.
begin;

create table public.kids_pages (
  locale text primary key check (locale in ('en', 'ar')),
  title text not null check (char_length(title) between 1 and 10000),
  intro text not null check (char_length(intro) between 1 and 10000),
  inspiration text not null check (char_length(inspiration) between 1 and 10000),
  story text not null check (char_length(story) between 1 and 10000),
  story_detail text not null check (char_length(story_detail) between 1 and 10000),
  story_note text not null check (char_length(story_note) between 0 and 2000),
  coordinated text not null check (char_length(coordinated) between 1 and 10000),
  side_by_side text not null check (char_length(side_by_side) between 1 and 10000),
  coordinated_detail text not null check (char_length(coordinated_detail) between 1 and 10000),
  hero_image_url text check (hero_image_url is null or hero_image_url ~ '^https://'),
  hero_alt text not null default '',
  editorial_first_image_url text check (editorial_first_image_url is null or editorial_first_image_url ~ '^https://'),
  editorial_first_alt text not null default '',
  editorial_second_image_url text check (editorial_second_image_url is null or editorial_second_image_url ~ '^https://'),
  editorial_second_alt text not null default '',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.set_kids_page_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.set_kids_page_updated_at() from public, anon, authenticated;
create trigger kids_pages_updated_at before update on public.kids_pages
for each row execute function public.set_kids_page_updated_at();

alter table public.kids_pages enable row level security;
revoke all on public.kids_pages from public, anon, authenticated;
grant select on public.kids_pages to anon, authenticated;
create policy "Read published kids pages" on public.kids_pages
for select to anon, authenticated using (is_published);

insert into public.kids_pages (locale, title, intro, inspiration, story, story_detail, story_note, coordinated, side_by_side, coordinated_detail, hero_alt, editorial_first_alt, editorial_second_alt, is_published) values
('en', 'A connection beyond fashion.', 'Coordinated modest pieces for mothers and daughters — made for walking side by side.', 'The inspiration', 'Some of the most meaningful moments are the smallest ones — a hand held on a walk, a shared reflection in a mirror. Tawakkul Kids was imagined for those moments.', 'The same considered silhouettes and fabrics, translated for little ones and coordinated with pieces for their mothers. Warmth is found in the imagery and the stories — not in additional colour.', 'Collection story is placeholder copy pending the brand’s own words.', 'Coordinated', 'Side by side.', 'Coordinated mother-and-daughter looks, designed to be worn together or apart.', 'Mother and daughter in matching outfits walking hand in hand', 'Coordinated mother and daughter outfits', 'Detail of the child’s dress', true),
('ar', 'رابطة تتجاوز الأزياء.', 'قطع محتشمة متناسقة للأمهات وبناتهن — صُمّمت ليسرن جنبًا إلى جنب.', 'الإلهام', 'بعض أعمق اللحظات معنى هي أبسطها — يد نمسكها في نزهة، وانعكاس نتشاركه في المرآة. من أجل هذه اللحظات وُلدت فكرة توكُّل للأطفال.', 'القصّات والأقمشة المدروسة نفسها، بحلّة تناسب الصغيرات وتنسجم مع قطع أمهاتهن. ينبع الدفء من الصور والحكايات — لا من إضافة الألوان.', 'نص قصة المجموعة مؤقت إلى حين تقديم كلمات العلامة نفسها.', 'إطلالات متناسقة', 'جنبًا إلى جنب.', 'إطلالات متناسقة للأمهات وبناتهن، صُمّمت لارتدائها معًا أو كلّ على حدة.', 'أم وابنتها تسيران يدًا بيد بإطلالتين متناسقتين', 'إطلالتان متناسقتان للأم وابنتها', 'تفصيل من فستان الطفلة', true);

commit;

-- Read-only verification after running:
-- select locale, is_published, hero_image_url, editorial_first_image_url,
--   editorial_second_image_url from public.kids_pages order by locale;
-- Expected: two published rows; all image URLs NULL.
-- Public-read/permissions check (run together):
-- begin;
-- set local role anon;
-- select locale, title from public.kids_pages order by locale;
-- select has_table_privilege(current_user, 'public.kids_pages', 'UPDATE'); -- false
-- rollback;
