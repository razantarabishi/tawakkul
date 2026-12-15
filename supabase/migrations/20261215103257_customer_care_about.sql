-- Apply after customer_care_content and home_editorial_content.
-- Reuses the existing bilingual editor, manager RPC and publication policies.
-- About copy is taken from published home content; no store/contact facts are invented.
begin;

alter table public.customer_care_pages drop constraint customer_care_pages_page_key_check;
alter table public.customer_care_pages add constraint customer_care_pages_page_key_check
  check (page_key in ('faq','shipping','privacy','terms','about'));

with sections as (
  select section_key,sort_order,body,
    jsonb_build_object(
      'en',coalesce((select string_agg(value,' ') from jsonb_array_elements_text(title_lines->'en')),''),
      'ar',coalesce((select string_agg(value,' ') from jsonb_array_elements_text(title_lines->'ar')),'')
    ) as title
  from public.home_sections
  where section_key in ('intro','fabric','philosophy') and is_published
    and exists(select 1 from public.home_pages where id and is_published)
), entries as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'id','about_'||section_key,
    'group',jsonb_build_object('en','','ar',''),
    'title',title,
    'body',jsonb_build_object('en',coalesce(body->>'en',''),'ar',coalesce(body->>'ar',''))
  ) order by sort_order,section_key),'[]'::jsonb) as value
  from sections where
    (btrim(title->>'en')<>'' and btrim(coalesce(body->>'en',''))<>'')
    or (btrim(title->>'ar')<>'' and btrim(coalesce(body->>'ar',''))<>'')
)
insert into public.customer_care_pages(page_key,content,is_published)
select 'about',jsonb_build_object(
  'eyebrow',jsonb_build_object('en','Tawakkul Modest','ar','توكُّل مودست'),
  'intro',jsonb_build_object('en','MODESTY, EVERYWHERE.','ar','الاحتشام، في كل مكان.'),
  'entries',entries.value
), jsonb_array_length(entries.value)>0
from entries
on conflict(page_key) do nothing;

notify pgrst,'reload schema';
commit;
