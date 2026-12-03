-- Run this WHOLE file once in Supabase SQL Editor, after the New Arrivals and Women migrations.
-- No hosted changes are applied by the frontend. All image URLs remain NULL.
-- Only editorial copy is seeded; products/variants/prices are never fabricated.
-- Public roles may only read published content. Manager write policies come later.
begin;

create table public.home_pages (
  id boolean primary key default true check (id),
  is_published boolean not null default false
);
create table public.home_sections (
  section_key text primary key check (section_key in ('hero','intro','collections','signature','anatomy','sport','fabric','kids','philosophy','newsletter')),
  page_id boolean not null default true references public.home_pages(id) on delete cascade,
  eyebrow jsonb not null default '{}',
  title_lines jsonb not null default '{"en":[],"ar":[]}' check (jsonb_typeof(title_lines->'en')='array' and jsonb_typeof(title_lines->'ar')='array'),
  body jsonb not null default '{}',
  note jsonb not null default '{}',
  primary_label jsonb not null default '{}',
  primary_route text check (primary_route is null or primary_route ~ '^/(shop|new-arrivals|kids|our-story|privacy|collections(/[a-z0-9-]+)?|product/[a-z0-9-]+)$'),
  secondary_label jsonb not null default '{}',
  secondary_route text check (secondary_route is null or secondary_route ~ '^/(shop|new-arrivals|kids|our-story|privacy|collections(/[a-z0-9-]+)?|product/[a-z0-9-]+)$'),
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index home_sections_page_idx on public.home_sections(page_id,sort_order);
create table public.home_media (
  id uuid primary key default gen_random_uuid(),
  section_key text not null references public.home_sections(section_key) on delete cascade,
  slot text not null check (slot ~ '^[a-z0-9-]+$'),
  url text check (url is null or url ~ '^https://'),
  alt jsonb not null default '{}',
  title jsonb not null default '{}',
  body jsonb not null default '{}',
  sort_order integer not null default 0,
  is_published boolean not null default false,
  unique(section_key,slot)
);
create table public.home_annotations (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.home_media(id) on delete cascade,
  title jsonb not null,
  body jsonb not null,
  position text not null check (position in ('upper-right','middle-left','lower-right','bottom-left')),
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index home_annotations_media_idx on public.home_annotations(media_id,sort_order);
create table public.home_section_items (
  id uuid primary key default gen_random_uuid(),
  section_key text not null references public.home_sections(section_key) on delete cascade,
  label jsonb not null,
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index home_section_items_section_idx on public.home_section_items(section_key,sort_order);
create table public.home_collections (
  collection_id uuid primary key references public.collections(id) on delete cascade,
  section_key text not null default 'collections' check (section_key='collections') references public.home_sections(section_key) on delete cascade,
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index home_collections_section_idx on public.home_collections(section_key,sort_order);
create table public.home_products (
  product_id uuid primary key references public.products(id) on delete cascade,
  section_key text not null default 'signature' check (section_key='signature') references public.home_sections(section_key) on delete cascade,
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index home_products_section_idx on public.home_products(section_key,sort_order);

alter table public.home_pages enable row level security;
alter table public.home_sections enable row level security;
alter table public.home_media enable row level security;
alter table public.home_annotations enable row level security;
alter table public.home_section_items enable row level security;
alter table public.home_collections enable row level security;
alter table public.home_products enable row level security;
revoke all on public.home_pages,public.home_sections,public.home_media,public.home_annotations,public.home_section_items,public.home_collections,public.home_products from public,anon,authenticated;
grant select on public.home_pages,public.home_sections,public.home_media,public.home_annotations,public.home_section_items,public.home_collections,public.home_products to anon,authenticated;
create policy home_read_page on public.home_pages for select to anon,authenticated using (is_published);
create policy home_read_sections on public.home_sections for select to anon,authenticated using (is_published and exists(select 1 from public.home_pages p where p.id=page_id and p.is_published));
create policy home_read_media on public.home_media for select to anon,authenticated using (is_published and exists(select 1 from public.home_sections s where s.section_key=home_media.section_key));
create policy home_read_annotations on public.home_annotations for select to anon,authenticated using (is_published and exists(select 1 from public.home_media m where m.id=media_id));
create policy home_read_items on public.home_section_items for select to anon,authenticated using (is_published and exists(select 1 from public.home_sections s where s.section_key=home_section_items.section_key));
create policy home_read_collections on public.home_collections for select to anon,authenticated using (is_published and exists(select 1 from public.home_sections s where s.section_key=home_collections.section_key) and exists(select 1 from public.collections c where c.id=collection_id and c.is_active));
create policy home_read_products on public.home_products for select to anon,authenticated using (is_published and exists(select 1 from public.home_sections s where s.section_key=home_products.section_key) and exists(select 1 from public.products p where p.id=product_id and p.is_published));

create function public.get_home_page(p_locale text default 'en') returns jsonb
language sql stable security invoker set search_path = '' as $$
with locale as (select case when p_locale='ar' then 'ar' else 'en' end code)
select jsonb_build_object(
  'sections',coalesce((select jsonb_agg(jsonb_build_object(
    'key',s.section_key,'eyebrow',public.catalog_text(s.eyebrow,l.code),
    'title',coalesce(s.title_lines->l.code,s.title_lines->'en','[]'),
    'body',public.catalog_text(s.body,l.code),'note',public.catalog_text(s.note,l.code),
    'primary_label',public.catalog_text(s.primary_label,l.code),'primary_route',s.primary_route,
    'secondary_label',public.catalog_text(s.secondary_label,l.code),'secondary_route',s.secondary_route,
    'media',coalesce((select jsonb_agg(jsonb_build_object(
      'id',m.id,'slot',m.slot,'url',m.url,'alt',public.catalog_text(m.alt,l.code),'title',public.catalog_text(m.title,l.code),'body',public.catalog_text(m.body,l.code),
      'annotations',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'title',public.catalog_text(a.title,l.code),
        'body',public.catalog_text(a.body,l.code),'position',a.position) order by a.sort_order,a.id)
        from public.home_annotations a where a.media_id=m.id and a.is_published),'[]')) order by m.sort_order,m.id)
      from public.home_media m where m.section_key=s.section_key and m.is_published),'[]'),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'label',public.catalog_text(i.label,l.code)) order by i.sort_order,i.id)
      from public.home_section_items i where i.section_key=s.section_key and i.is_published),'[]')
    ) order by s.sort_order,s.section_key) from public.home_sections s where s.page_id=p.id and s.is_published),'[]'),
  'collections',coalesce((select jsonb_agg(entry.value order by h.sort_order,h.collection_id)
    from public.home_collections h join public.collections c on c.id=h.collection_id and c.is_active
    cross join lateral jsonb_array_elements(public.get_collections_page(l.code)->'collections') entry(value)
    where h.is_published and entry.value->>'id'=h.collection_id::text and c.audience='women'
      and exists(select 1 from public.home_sections s where s.section_key=h.section_key and s.is_published)),'[]'),
  'products',coalesce((select jsonb_agg(result.product order by result.sort_order,result.product_id) from (
    select h.sort_order,h.product_id,public.get_product_detail(h.product_id::text,l.code)->'product' product
    from public.home_products h where h.is_published
      and exists(select 1 from public.home_sections s where s.section_key=h.section_key and s.is_published)
    order by h.sort_order,h.product_id limit 12) result where result.product is not null),'[]')
) from public.home_pages p cross join locale l where p.id and p.is_published;
$$;
revoke all on function public.get_home_page(text) from public,anon,authenticated;
grant execute on function public.get_home_page(text) to anon,authenticated;

insert into public.home_pages(id,is_published) values(true,true);
insert into public.home_sections(section_key,eyebrow,title_lines,body,note,primary_label,primary_route,secondary_label,secondary_route,sort_order,is_published) values
('hero','{"en": "The new collection", "ar": "المجموعة الجديدة"}'::jsonb,'{"en": ["MODESTY,", "EVERY—", "WHERE."], "ar": ["الاحتشام،", "في كل", "مكان."]}'::jsonb,'{"en": "Beyond the ordinary.\nBeyond expectations.", "ar": "أبعد من المألوف.\nأبعد من التوقعات."}'::jsonb,'{"en": "Look 01", "ar": "الإطلالة ٠١"}'::jsonb,'{"en": "Discover the collection", "ar": "اكتشفي المجموعة"}'::jsonb,'/shop','{"en": "Tawakkul Set", "ar": "طقم توكُّل"}'::jsonb,'/product/tawakkul-set',0,true),
('intro','{"en": "02 — Tawakkul", "ar": "٠٢ — توكُّل"}'::jsonb,'{"en": ["BEYOND", "THE ORDINARY."], "ar": ["أبعد من", "المألوف."]}'::jsonb,'{"en": "Tawakkul brings a new perspective to modest fashion, combining distinctive Russian-inspired aesthetics, premium fabrics, and contemporary design.", "ar": "تقدم توكُّل رؤية جديدة للأزياء المحتشمة، تجمع بين جماليات مميزة مستوحاة من روسيا وأقمشة فاخرة وتصميم معاصر."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "Discover Tawakkul", "ar": "اكتشفي توكُّل"}'::jsonb,'/our-story','{"en": "", "ar": ""}'::jsonb,null,1,true),
('collections','{"en": "03 — Collections", "ar": "٠٣ — المجموعات"}'::jsonb,'{"en": ["EXPLORE", "OUR WORLD."], "ar": ["اكتشفي", "عالمنا."]}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "All collections", "ar": "كل المجموعات"}'::jsonb,'/collections','{"en": "", "ar": ""}'::jsonb,null,2,true),
('signature','{"en": "04 — Signature", "ar": "٠٤ — بصمتنا"}'::jsonb,'{"en": ["THE TAWAKKUL", "SIGNATURE."], "ar": ["بصمة", "توكُّل."]}'::jsonb,'{"en": "Distinctive pieces. Thoughtfully designed. Made to stand apart.", "ar": "قطع مميزة. صُممت بعناية. لتمنحك حضورًا مختلفًا."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,null,'{"en": "", "ar": ""}'::jsonb,null,3,true),
('anatomy','{"en": "Look 01 — Anatomy", "ar": "الإطلالة ٠١ — تفاصيل التصميم"}'::jsonb,'{"en": ["THE TAWAKKUL SET,", "CONSIDERED."], "ar": ["طقم توكُّل،", "بتفاصيل مدروسة."]}'::jsonb,'{"en": "A study in proportion: a long-line tunic paired with a wide-leg trouser, designed to move from street to studio.", "ar": "دراسة في التناسب: تونيك طويل مع بنطال واسع، صُمم ليناسب التنقل من الشارع إلى الاستوديو."}'::jsonb,'{"en": "Annotations describe design intent and are illustrative.", "ar": "توضح الملاحظات فكرة التصميم لأغراض توضيحية."}'::jsonb,'{"en": "View the set", "ar": "شاهدي الطقم"}'::jsonb,'/product/tawakkul-set','{"en": "", "ar": ""}'::jsonb,null,4,true),
('sport','{"en": "05 — Sport Chic", "ar": "٠٥ — سبورت شيك"}'::jsonb,'{"en": ["MADE TO MOVE.", "DESIGNED TO", "COVER."], "ar": ["صُممت للحركة.", "وللاحتشام."]}'::jsonb,'{"en": "Performance-minded silhouettes for every active moment — cut generously, finished with intention, and designed so modesty never has to step aside.", "ar": "تصاميم تراعي الأداء في كل لحظة نشاط — بقصات مريحة وتفاصيل مدروسة، لتبقى الأناقة المحتشمة معك دائمًا."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "Explore Sport Chic", "ar": "اكتشفي سبورت شيك"}'::jsonb,'/collections/sport-chic','{"en": "", "ar": ""}'::jsonb,null,5,true),
('fabric','{"en": "06 — Design & Fabric", "ar": "٠٦ — التصميم والأقمشة"}'::jsonb,'{"en": ["EVERY", "DETAIL", "MATTERS."], "ar": ["كل تفصيل", "يهم."]}'::jsonb,'{"en": "From the construction of a hood to the line of a seam, each Tawakkul piece is considered up close — because quality is felt before it is seen.", "ar": "من تصميم غطاء الرأس إلى خط الخياطة، تُدرس كل قطعة من توكُّل عن قرب — لأن الجودة تُحس قبل أن تُرى."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,null,'{"en": "", "ar": ""}'::jsonb,null,6,true),
('kids','{"en": "07 — Tawakkul Kids", "ar": "٠٧ — توكُّل للأطفال"}'::jsonb,'{"en": ["SMALL MOMENTS.", "SPECIAL CONNECTIONS."], "ar": ["لحظات صغيرة.", "روابط مميزة."]}'::jsonb,'{"en": "Coordinated modest pieces for mothers and daughters — made for walking side by side, and for the quiet moments in between.", "ar": "قطع محتشمة متناسقة للأمهات والبنات — للمشي جنبًا إلى جنب، وللحظات الهادئة بينهما."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "Discover Tawakkul Kids", "ar": "اكتشفي توكُّل للأطفال"}'::jsonb,'/kids','{"en": "", "ar": ""}'::jsonb,null,7,true),
('philosophy','{"en": "08 — Philosophy", "ar": "٠٨ — فلسفتنا"}'::jsonb,'{"en": ["MODESTY HAS", "NO BOUNDARIES."], "ar": ["الاحتشام", "بلا حدود."]}'::jsonb,'{"en": "From everyday moments to extraordinary experiences, modesty belongs everywhere.", "ar": "من اللحظات اليومية إلى التجارب الاستثنائية، للاحتشام مكان في كل مكان."}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,null,'{"en": "", "ar": ""}'::jsonb,null,8,true),
('newsletter','{"en": "09 — Newsletter", "ar": "٠٩ — النشرة البريدية"}'::jsonb,'{"en": ["ENTER THE WORLD", "OF TAWAKKUL."], "ar": ["ادخلي عالم", "توكُّل."]}'::jsonb,'{"en": "Discover new collections, exclusive releases, and limited-edition pieces.", "ar": "اكتشفي مجموعات جديدة وإصدارات حصرية وقطعًا محدودة الإصدار."}'::jsonb,'{"en": "Learn how we handle your information in our", "ar": "تعرّفي على كيفية التعامل مع معلوماتك في"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,null,'{"en": "", "ar": ""}'::jsonb,null,9,true);
insert into public.home_media(section_key,slot,alt,title,body,sort_order,is_published) values
('hero','main','{"en": "A woman in a flowing black Tawakkul set walks past monumental concrete architecture", "ar": "امرأة بطقم توكُّل أسود أمام عمارة خرسانية ضخمة"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,0,true),
('hero','look','{"en": "The Tawakkul Set", "ar": "طقم توكُّل"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,1,true),
('intro','main','{"en": "A woman in a burgundy abaya walks along a historic stone street", "ar": "امرأة بعباءة عنابية في شارع حجري تاريخي"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,2,true),
('intro','secondary','{"en": "Close-up of hood stitching on a black garment", "ar": "تفاصيل خياطة غطاء رأس أسود"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,3,true),
('anatomy','main','{"en": "The Tawakkul Set in black, shown on a model", "ar": "طقم توكُّل الأسود على عارضة"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,4,true),
('sport','main','{"en": "A woman in modest activewear hikes along a misty mountain ridge", "ar": "امرأة بملابس رياضية محتشمة على قمة جبل ضبابي"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,5,true),
('sport','secondary','{"en": "A woman runs on an outdoor track at sunset", "ar": "امرأة تركض على مضمار عند الغروب"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,6,true),
('fabric','tile-fabric','{"en": "Fabric detail close-up", "ar": "تفاصيل نسيج القماش"}'::jsonb,'{"en": "Fabric", "ar": "القماش"}'::jsonb,'{"en": "Texture and weave, chosen for hand and drape.", "ar": "ملمس ونسيج اختيرا للنعومة والانسياب."}'::jsonb,7,true),
('fabric','tile-stitching','{"en": "Stitching detail close-up", "ar": "تفاصيل الخياطة"}'::jsonb,'{"en": "Stitching", "ar": "الخياطة"}'::jsonb,'{"en": "Visible seams placed with intention.", "ar": "خطوط خياطة ظاهرة في مواضع مدروسة."}'::jsonb,8,true),
('fabric','tile-drape','{"en": "Drape detail close-up", "ar": "تفاصيل انسياب القماش"}'::jsonb,'{"en": "Drape", "ar": "الانسياب"}'::jsonb,'{"en": "How a fabric falls, folds and moves.", "ar": "كيف ينسدل القماش ويطوى ويتحرك."}'::jsonb,9,true),
('fabric','figure-hood','{"en": "Macro photograph of a black hood showing seam construction", "ar": "تفاصيل غطاء رأس أسود وخياطته"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,10,true),
('fabric','figure-abaya','{"en": "The Hoodie Abaya in heather grey on a model", "ar": "عباءة بغطاء رأس باللون الرمادي على عارضة"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,11,true),
('kids','main','{"en": "A mother and daughter in matching cream outfits walk hand in hand", "ar": "أم وابنتها بملابس كريمية متناسقة تمشيان يدًا بيد"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,12,true),
('philosophy','main','{"en": "A woman in a black abaya stands on a vast sand dune", "ar": "امرأة بعباءة سوداء على كثبان رملية واسعة"}'::jsonb,'{"en": "", "ar": ""}'::jsonb,'{"en": "", "ar": ""}'::jsonb,13,true);
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Relaxed collar", "ar": "ياقة مريحة"}'::jsonb,'{"en": "A high, soft neckline that frames without constraint.", "ar": "ياقة عالية وناعمة تمنح إطارًا مريحًا."}'::jsonb,'upper-right',0,true from public.home_media where section_key='anatomy' and slot='main';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Easy sleeve", "ar": "كم مريح"}'::jsonb,'{"en": "A long, relaxed sleeve for full coverage in motion.", "ar": "كم طويل ومريح لتغطية كاملة أثناء الحركة."}'::jsonb,'middle-left',1,true from public.home_media where section_key='anatomy' and slot='main';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Long-line tunic", "ar": "تونيك طويل"}'::jsonb,'{"en": "Falls past the hip for a composed silhouette.", "ar": "ينسدل أسفل الورك لإطلالة متوازنة."}'::jsonb,'lower-right',2,true from public.home_media where section_key='anatomy' and slot='main';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Wide-leg trouser", "ar": "بنطال واسع"}'::jsonb,'{"en": "A fluid leg that moves with every step.", "ar": "قصة انسيابية تتحرك مع كل خطوة."}'::jsonb,'bottom-left',3,true from public.home_media where section_key='anatomy' and slot='main';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Hood construction", "ar": "تصميم غطاء الرأس"}'::jsonb,'{"en": "A shaped hood that sits close and frames the face.", "ar": "غطاء مدروس يستقر بانسيابية ويؤطر الوجه."}'::jsonb,'upper-right',4,true from public.home_media where section_key='fabric' and slot='figure-hood';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Neckline seam", "ar": "خياطة الياقة"}'::jsonb,'{"en": "A clean joining seam where hood meets body.", "ar": "خط اتصال متقن بين الغطاء والقطعة."}'::jsonb,'middle-left',5,true from public.home_media where section_key='fabric' and slot='figure-hood';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Topstitching", "ar": "الخياطة الظاهرة"}'::jsonb,'{"en": "Visible stitch lines that trace the garment’s form.", "ar": "خطوط خياطة تتبع شكل القطعة."}'::jsonb,'lower-right',6,true from public.home_media where section_key='fabric' and slot='figure-hood';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Integrated hood", "ar": "غطاء مدمج"}'::jsonb,'{"en": "Sportswear language, translated into an abaya.", "ar": "روح الملابس الرياضية في تصميم عباءة."}'::jsonb,'upper-right',7,true from public.home_media where section_key='fabric' and slot='figure-abaya';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Full sleeve", "ar": "كم كامل"}'::jsonb,'{"en": "Long sleeves with a softly gathered cuff.", "ar": "أكمام طويلة بأساور مجمعة برفق."}'::jsonb,'middle-left',8,true from public.home_media where section_key='fabric' and slot='figure-abaya';
insert into public.home_annotations(media_id,title,body,position,sort_order,is_published) select id,'{"en": "Floor-length line", "ar": "طول حتى الأرض"}'::jsonb,'{"en": "A continuous silhouette from shoulder to hem.", "ar": "خط متصل من الكتف إلى الحافة."}'::jsonb,'lower-right',9,true from public.home_media where section_key='fabric' and slot='figure-abaya';
insert into public.home_section_items(section_key,label,sort_order,is_published) values('sport','{"en": "Running", "ar": "الجري"}'::jsonb,0,true);
insert into public.home_section_items(section_key,label,sort_order,is_published) values('sport','{"en": "Basketball", "ar": "كرة السلة"}'::jsonb,1,true);
insert into public.home_section_items(section_key,label,sort_order,is_published) values('sport','{"en": "Hiking", "ar": "المشي الجبلي"}'::jsonb,2,true);
insert into public.home_section_items(section_key,label,sort_order,is_published) values('sport','{"en": "Gym", "ar": "النادي الرياضي"}'::jsonb,3,true);
insert into public.home_section_items(section_key,label,sort_order,is_published) values('sport','{"en": "Outdoors", "ar": "الأنشطة الخارجية"}'::jsonb,4,true);
insert into public.home_collections(collection_id,sort_order,is_published) select id,sort_order,true from public.collections where audience='women' and slug in ('sport-chic','abayas','scarves-accessories','jackets-coats','swimwear');
commit;
-- Content management until Manager is connected:
-- home_sections: localized copy, title lines, links, order and publication.
-- home_media: paste HTTPS image URLs into the existing slots (all are initially NULL).
-- home_annotations: titles/descriptions and one of four supported image positions.
-- home_section_items: the Sport Chic activity list.
-- home_collections: choose/order real collections; images/copy reuse catalog_pages.
-- home_products: choose/order real signature products; product data reuses the catalog.
-- No signature products are selected automatically. Example (replace the UUID):
-- insert into public.home_products(product_id,sort_order,is_published) values('REAL_PRODUCT_UUID',0,true);
-- Publish real products and variants before they can appear.
-- Public permission checks:
-- begin; set local role anon;
-- select public.get_home_page('en');
-- select has_table_privilege(current_user,'public.home_sections','UPDATE'); -- false
-- rollback;

