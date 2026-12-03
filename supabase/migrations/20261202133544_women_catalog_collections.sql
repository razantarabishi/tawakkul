-- Run ONCE after 20261202073303_new_arrivals_catalog.sql.
-- This extends the existing catalog, without inserting sample products or changing prices.
-- All new image URLs are NULL. The existing New Arrivals endpoint remains compatible.
-- Manager editing is intentionally not granted yet. Use SQL/Table Editor for now.
begin;
alter table public.catalog_pages add column listing_kind text not null default 'new_arrivals'
  check (listing_kind in ('new_arrivals','women','collection','index'));
alter table public.products add column badge jsonb check (badge is null or jsonb_typeof(badge)='object');
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  page_slug text not null unique references public.catalog_pages(slug),
  route text not null check (route ~ '^/(collections/[a-z0-9-]+|kids)$'),
  audience text not null check (audience in ('women','kids')),
  sort_order integer not null default 0,
  is_active boolean not null default false
);
create table public.collection_products (
  collection_id uuid not null references public.collections(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  primary key(collection_id,product_id)
);
create index collection_products_product_idx on public.collection_products(product_id);
create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  url text check (url is null or url ~ '^https://'),
  alt jsonb not null default '{"en":"","ar":""}',
  caption jsonb not null default '{"en":"","ar":""}',
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index product_images_product_idx on public.product_images(product_id,sort_order);
create table public.product_sections (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  kind text not null check (kind in ('information','design')),
  title jsonb not null,
  body jsonb not null,
  image_url text check (image_url is null or image_url ~ '^https://'),
  image_alt jsonb not null default '{"en":"","ar":""}',
  sort_order integer not null default 0,
  is_published boolean not null default false
);
create index product_sections_product_idx on public.product_sections(product_id,kind,sort_order);
create table public.storefront_navigation_promos (
  id uuid primary key default gen_random_uuid(),
  placement text not null unique check (placement in ('featured','secondary','mobile')),
  title jsonb not null,
  description jsonb not null default '{"en":"","ar":""}',
  image_url text check (image_url is null or image_url ~ '^https://'),
  route text not null check (route ~ '^/(shop|new-arrivals|kids|collections(/[a-z0-9-]+)?|product/[a-z0-9-]+)$'),
  is_published boolean not null default false
);
alter table public.collections enable row level security;
alter table public.collection_products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_sections enable row level security;
alter table public.storefront_navigation_promos enable row level security;
revoke all on public.collections,public.collection_products,public.product_images,public.product_sections,public.storefront_navigation_promos from public,anon,authenticated;
grant select on public.collections,public.collection_products,public.product_images,public.product_sections,public.storefront_navigation_promos to anon,authenticated;
create policy published_collections on public.collections for select to anon,authenticated
using (is_active and exists(select 1 from public.catalog_pages p where p.slug=page_slug and p.is_published));
create policy published_collection_products on public.collection_products for select to anon,authenticated
using (exists(select 1 from public.collections c where c.id=collection_id and c.is_active)
  and exists(select 1 from public.products p where p.id=product_id and p.is_published));
create policy published_product_images on public.product_images for select to anon,authenticated
using (is_published and exists(select 1 from public.products p where p.id=product_id and p.is_published));
create policy published_product_sections on public.product_sections for select to anon,authenticated
using (is_published and exists(select 1 from public.products p where p.id=product_id and p.is_published));
create policy published_navigation_promos on public.storefront_navigation_promos for select to anon,authenticated using(is_published);

-- Copy the current store currency rather than inventing another currency for Women.
insert into public.catalog_pages(slug,eyebrow,title,description,hero_alt,currency,is_published,listing_kind)
select v.slug,v.eyebrow::jsonb,v.title::jsonb,v.description::jsonb,v.title::jsonb,p.currency,true,v.kind
from public.catalog_pages p cross join (values
('shop','{"en":"Women","ar":"النساء"}','{"en":"Shop All","ar":"تسوقي جميع القطع"}','{"en":"The complete Tawakkul wardrobe — modest silhouettes, premium fabrics and a distinctive point of view.","ar":"خزانة توكُّل الكاملة — قصّات محتشمة وأقمشة فاخرة ورؤية متفرّدة."}','women'),
('sport-chic','{"en":"Made to move. Designed to cover.","ar":"للحركة. وللاحتشام."}','{"en":"Sport Chic","ar":"أناقة رياضية"}','{"en":"Performance-minded silhouettes for running, training and the outdoors — cut generously, finished with intention.","ar":"قصّات عملية للجري والتمارين والأنشطة الخارجية — برحابة مدروسة وتشطيبات متقنة."}','collection'),
('abayas','{"en":"Fluid lines. Quiet strength.","ar":"خطوط انسيابية. قوة هادئة."}','{"en":"Abayas","ar":"عباءات"}','{"en":"Contemporary abayas shaped by architecture and movement, from everyday jersey to ceremonial drape.","ar":"عباءات معاصرة تستلهم العمارة والحركة، من الجيرسي اليومي إلى الانسيابية الاحتفالية."}','collection'),
('scarves-accessories','{"en":"The finishing gesture.","ar":"اللمسة الأخيرة."}','{"en":"Scarves & Accessories","ar":"أوشحة وإكسسوارات"}','{"en":"Scarves and accessories that complete the Tawakkul silhouette with restraint and texture.","ar":"أوشحة وإكسسوارات تكمل إطلالة توكُّل ببساطة وملمس متفرّد."}','collection'),
('jackets-coats','{"en":"Outerwear for every season.","ar":"أزياء خارجية لكل موسم."}','{"en":"Jackets & Coats","ar":"سترات ومعاطف"}','{"en":"Long-line coats and jackets inspired by northern winters and city boulevards — structured, enveloping, modest.","ar":"معاطف وسترات طويلة تستلهم شتاء الشمال وشوارع المدينة — بهيكل مدروس واحتواء محتشم."}','collection'),
('swimwear','{"en":"Modesty, by the water.","ar":"احتشام بجوار الماء."}','{"en":"Modest Swimwear","ar":"ملابس سباحة محتشمة"}','{"en":"Full-coverage swimwear designed for confidence on the shore, in the pool and beyond.","ar":"ملابس سباحة بتغطية كاملة للثقة على الشاطئ وفي المسبح وما بعدهما."}','collection'),
('kids','{"en":"A connection beyond fashion.","ar":"رابطة تتجاوز الأزياء."}','{"en":"Tawakkul Kids","ar":"توكُّل للأطفال"}','{"en":"Coordinated modest pieces for mothers and daughters.","ar":"قطع محتشمة متناسقة للأمهات وبناتهن."}','collection'),
('collections','{"en":"The world of Tawakkul","ar":"عالم توكُّل"}','{"en":"Collections","ar":"المجموعات"}','{"en":"","ar":""}','index')
) v(slug,eyebrow,title,description,kind) where p.slug='new-arrivals';
insert into public.collections(slug,page_slug,route,audience,sort_order,is_active) values
('sport-chic','sport-chic','/collections/sport-chic','women',0,true),
('abayas','abayas','/collections/abayas','women',1,true),
('scarves-accessories','scarves-accessories','/collections/scarves-accessories','women',2,true),
('jackets-coats','jackets-coats','/collections/jackets-coats','women',3,true),
('swimwear','swimwear','/collections/swimwear','women',4,true),
('kids','kids','/kids','kids',5,true);
insert into public.catalog_filter_groups(page_slug,kind,label,sort_order,is_active)
select p.slug,g.kind,g.label,g.sort_order,
  case when g.kind='category' then p.slug in ('shop','abayas','jackets-coats') else true end
from public.catalog_pages p join public.catalog_filter_groups g on g.page_slug='new-arrivals'
where p.slug in ('shop','sport-chic','abayas','scarves-accessories','jackets-coats','swimwear');
insert into public.catalog_filter_options(page_slug,kind,code,label,min_price,max_price,sort_order,is_active)
select p.slug,o.kind,o.code,o.label,o.min_price,o.max_price,o.sort_order,o.is_active
from public.catalog_pages p join public.catalog_filter_options o on o.page_slug='new-arrivals'
where p.slug in ('shop','sport-chic','abayas','scarves-accessories','jackets-coats','swimwear');
insert into public.catalog_sort_options(page_slug,code,label,sort_order,is_active)
select p.slug,o.code,o.label,o.sort_order,o.is_active from public.catalog_pages p
join public.catalog_sort_options o on o.page_slug='new-arrivals'
where p.slug in ('shop','sport-chic','abayas','scarves-accessories','jackets-coats','swimwear');
insert into public.storefront_navigation_promos(placement,title,description,route,is_published) values
('featured','{"en":"Featured — Sport Chic","ar":"مختاراتنا — أناقة رياضية"}','{"en":"Made to move. Designed to cover.","ar":"للحركة. وللاحتشام."}','/collections/sport-chic',true),
('secondary','{"en":"New — Skirt Set","ar":"جديد — طقم التنورة"}','{"en":"","ar":""}','/product/tawakkul-skirt-set',true),
('mobile','{"en":"Jackets & Coats","ar":"سترات ومعاطف"}','{"en":"","ar":""}','/collections/jackets-coats',true);

create function public.get_catalog(p_slug text,p_locale text default 'en',p_filters jsonb default '{}',p_sort text default 'featured',p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  cfg public.catalog_pages%rowtype;
  filters jsonb := '{}';
  locale text := case when p_locale='ar' then 'ar' else 'en' end;
  sort_code text;
  group_kind text;
  result jsonb;
begin
  select * into cfg from public.catalog_pages where slug=p_slug and is_published and listing_kind <> 'index';
  if not found then return null; end if;
  if cfg.listing_kind='collection' and not exists(select 1 from public.collections c where c.page_slug=cfg.slug and c.is_active) then return null; end if;
  if p_page is null or p_page < 1 or p_page > 100000 then raise exception 'Invalid catalog page'; end if;
  if p_filters is null or jsonb_typeof(p_filters) <> 'object' or octet_length(p_filters::text)>40000 then raise exception 'Invalid catalog filters'; end if;
  for group_kind in select kind from public.catalog_filter_groups where page_slug=cfg.slug and is_active loop
    if p_filters ? group_kind then
      if jsonb_typeof(p_filters->group_kind)<>'array' or jsonb_array_length(p_filters->group_kind)>100 then raise exception 'Invalid filter selection'; end if;
      if exists(select 1 from jsonb_array_elements(p_filters->group_kind) a where jsonb_typeof(a)<>'string' or length(a #>> '{}')>64) then raise exception 'Invalid filter value'; end if;
      filters := filters || jsonb_build_object(group_kind,p_filters->group_kind);
    end if;
  end loop;
  select code into sort_code from public.catalog_sort_options where page_slug=cfg.slug and is_active and code=p_sort;
  if sort_code is null then select code into sort_code from public.catalog_sort_options where page_slug=cfg.slug and is_active order by sort_order,code limit 1; end if;

  with scope as materialized (
    select p.* from public.products p where p.is_published and p.currency=cfg.currency and (
      (cfg.listing_kind='new_arrivals' and p.is_new_arrival) or
      (cfg.listing_kind in ('women','collection') and exists (
        select 1 from public.collection_products cp join public.collections co on co.id=cp.collection_id
        join public.catalog_pages page on page.slug=co.page_slug and page.is_published
        where cp.product_id=p.id and co.is_active and
          ((cfg.listing_kind='women' and co.audience='women') or (cfg.listing_kind='collection' and co.page_slug=cfg.slug))
      )))
  ), eligible as materialized (
    select p.id,p.slug,p.badge,p.is_new_arrival,p.name,p.description,p.currency,p.image_url,p.featured_order,p.created_at,
      min(v.price) as price,max(v.price)<>min(v.price) as price_varies,bool_or(v.in_stock) as available
    from scope p
    join public.categories c on c.id=p.category_id and c.is_active
    join public.product_variants v on v.product_id=p.id and v.is_published
    left join public.sizes s on s.id=v.size_id and s.is_active
    left join public.colors co on co.id=v.color_id and co.is_active
    where true
      and (v.size_id is null or s.id is not null) and (v.color_id is null or co.id is not null)
      and (coalesce(jsonb_array_length(filters->'category'),0)=0 or filters->'category' ? p.category_id::text)
      and (coalesce(jsonb_array_length(filters->'size'),0)=0 or filters->'size' ? v.size_id::text)
      and (coalesce(jsonb_array_length(filters->'color'),0)=0 or filters->'color' ? v.color_id::text)
      and (coalesce(jsonb_array_length(filters->'availability'),0)=0 or (filters->'availability' ? 'in_stock' and v.in_stock))
      and (coalesce(jsonb_array_length(filters->'price'),0)=0 or exists (
        select 1 from public.catalog_filter_options o where o.page_slug=cfg.slug and o.kind='price' and o.is_active
          and filters->'price' ? o.code and v.price>=o.min_price and (o.max_price is null or v.price<o.max_price)))
    group by p.id,p.slug,p.badge,p.is_new_arrival,p.name,p.description,p.currency,p.image_url,p.featured_order,p.created_at
  ), page_rows as (
    select e.* from eligible e order by
      case when sort_code='price_asc' then e.price end asc,
      case when sort_code='price_desc' then e.price end desc,
      case when sort_code='newest' then e.created_at end desc,
      case when sort_code='featured' then e.featured_order end asc,e.id
    limit cfg.page_size offset ((p_page::bigint-1)*cfg.page_size)
  ), options as (
    select 'category'::text kind,c.id::text value,c.name label,null::text swatch,c.sort_order rank from public.categories c where c.is_active and (cfg.listing_kind='new_arrivals' or exists(select 1 from scope p where p.category_id=c.id))
    union all select 'size',s.id::text,s.name,null,s.sort_order from public.sizes s where s.is_active and (cfg.listing_kind='new_arrivals' or exists(select 1 from public.product_variants v join scope p on p.id=v.product_id where v.size_id=s.id and v.is_published))
    union all select 'color',c.id::text,c.name,c.hex_code,0 from public.colors c where c.is_active and (cfg.listing_kind='new_arrivals' or exists(select 1 from public.product_variants v join scope p on p.id=v.product_id where v.color_id=c.id and v.is_published))
    union all select o.kind,o.code,public.catalog_text(o.label,locale),null,o.sort_order from public.catalog_filter_options o where o.page_slug=cfg.slug and o.is_active
  )
  select jsonb_build_object(
    'eyebrow',public.catalog_text(cfg.eyebrow,locale),'title',public.catalog_text(cfg.title,locale),
    'description',public.catalog_text(cfg.description,locale),'hero_url',cfg.hero_url,'hero_alt',public.catalog_text(cfg.hero_alt,locale),
    'total',(select count(*) from eligible),'page_size',cfg.page_size,
    'filters',coalesce((select jsonb_agg(jsonb_build_object('kind',g.kind,'label',public.catalog_text(g.label,locale),
      'options',coalesce((select jsonb_agg(jsonb_build_object('value',o.value,'label',o.label,'swatch',o.swatch) order by o.rank,o.label,o.value) from options o where o.kind=g.kind),'[]')) order by g.sort_order,g.kind)
      from public.catalog_filter_groups g where g.page_slug=cfg.slug and g.is_active),'[]'),
    'sorts',coalesce((select jsonb_agg(jsonb_build_object('value',s.code,'label',public.catalog_text(s.label,locale)) order by s.sort_order,s.code) from public.catalog_sort_options s where s.page_slug=cfg.slug and s.is_active),'[]'),
    'products',coalesce((select jsonb_agg(jsonb_build_object(
      'id',e.id,'slug',e.slug,'badge',nullif(public.catalog_text(e.badge,locale),''),'is_new_arrival',e.is_new_arrival,'name',public.catalog_text(e.name,locale),'description',public.catalog_text(e.description,locale),
      'price',e.price,'currency',e.currency,'price_varies',e.price_varies,'image_url',e.image_url,'available',e.available,
      'colors',coalesce((select jsonb_agg(jsonb_build_object('value',co.id,'label',co.name,'swatch',co.hex_code) order by co.name,co.id)
        from public.colors co where co.is_active and exists(select 1 from public.product_variants v where v.product_id=e.id and v.color_id=co.id and v.is_published)),'[]'),
      'sizes',coalesce((select jsonb_agg(s.name order by s.sort_order,s.id) from public.sizes s where s.is_active and exists(select 1 from public.product_variants v where v.product_id=e.id and v.size_id=s.id and v.is_published)),'[]')
      ) order by case when sort_code='price_asc' then e.price end asc,case when sort_code='price_desc' then e.price end desc,
        case when sort_code='newest' then e.created_at end desc,case when sort_code='featured' then e.featured_order end asc,e.id) from page_rows e),'[]')
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_catalog(text,text,jsonb,text,integer) from public,anon,authenticated;
grant execute on function public.get_catalog(text,text,jsonb,text,integer) to anon,authenticated;
create or replace function public.get_new_arrivals(p_locale text default 'en',p_filters jsonb default '{}',p_sort text default 'featured',p_page integer default 1)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.get_catalog('new-arrivals',p_locale,p_filters,p_sort,p_page)
$$;
revoke all on function public.get_new_arrivals(text,jsonb,text,integer) from public,anon,authenticated;
grant execute on function public.get_new_arrivals(text,jsonb,text,integer) to anon,authenticated;
create function public.get_collections_page(p_locale text default 'en') returns jsonb
language sql stable security invoker set search_path = '' as $$
select jsonb_build_object('title',public.catalog_text(cfg.title,p_locale),'eyebrow',public.catalog_text(cfg.eyebrow,p_locale),
 'collections',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'title',public.catalog_text(p.title,p_locale),
   'subtitle',public.catalog_text(p.eyebrow,p_locale),'image_url',p.hero_url,'route',c.route,
   'count',(select count(*) from public.collection_products cp join public.products product on product.id=cp.product_id
      join public.categories cat on cat.id=product.category_id and cat.is_active
      where cp.collection_id=c.id and product.is_published and product.currency=p.currency
      and exists(select 1 from public.product_variants v where v.product_id=product.id and v.is_published))) order by c.sort_order,c.id)
   from public.collections c join public.catalog_pages p on p.slug=c.page_slug and p.is_published where c.is_active),'[]'))
from public.catalog_pages cfg where cfg.slug='collections' and cfg.is_published;
$$;
revoke all on function public.get_collections_page(text) from public,anon,authenticated;
grant execute on function public.get_collections_page(text) to anon,authenticated;
create function public.get_storefront_navigation(p_locale text default 'en') returns jsonb
language sql stable security invoker set search_path = '' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',id,'placement',placement,'title',public.catalog_text(title,p_locale),
  'description',public.catalog_text(description,p_locale),'route',route,'image_url',image_url) order by placement),'[]')
from public.storefront_navigation_promos where is_published;
$$;
revoke all on function public.get_storefront_navigation(text) from public,anon,authenticated;
grant execute on function public.get_storefront_navigation(text) to anon,authenticated;
create function public.get_product_detail(p_reference text,p_locale text default 'en') returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare product public.products%rowtype; collection_slug text; result jsonb;
begin
  if p_reference is null or length(p_reference)>200 then return null; end if;
  select p.* into product from public.products p join public.categories c on c.id=p.category_id and c.is_active
  where (p.slug=p_reference or p.id::text=p_reference) and p.is_published
    and exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_published)
  order by (p.slug=p_reference) desc,p.id limit 1;
  if not found then return null; end if;
  select c.page_slug into collection_slug from public.collections c join public.collection_products cp on cp.collection_id=c.id
  where cp.product_id=product.id and c.is_active order by c.sort_order,c.id limit 1;
  select jsonb_build_object(
    'product',jsonb_build_object('id',product.id,'slug',product.slug,'name',public.catalog_text(product.name,p_locale),
      'description',public.catalog_text(product.description,p_locale),'currency',product.currency,'image_url',product.image_url,
      'badge',nullif(public.catalog_text(product.badge,p_locale),''),'is_new_arrival',product.is_new_arrival,
      'price',(select min(v.price) from public.product_variants v where v.product_id=product.id and v.is_published),
      'price_varies',(select min(v.price)<>max(v.price) from public.product_variants v where v.product_id=product.id and v.is_published),
      'available',(select bool_or(v.in_stock) from public.product_variants v where v.product_id=product.id and v.is_published),
      'colors',coalesce((select jsonb_agg(jsonb_build_object('value',c.id,'label',c.name,'swatch',c.hex_code) order by c.name,c.id)
        from public.colors c where c.is_active and exists(select 1 from public.product_variants v where v.product_id=product.id and v.color_id=c.id and v.is_published)),'[]'),
      'sizes',coalesce((select jsonb_agg(s.name order by s.sort_order,s.id) from public.sizes s where s.is_active
        and exists(select 1 from public.product_variants v where v.product_id=product.id and v.size_id=s.id and v.is_published)),'[]')),
    'collection',(select jsonb_build_object('title',public.catalog_text(p.title,p_locale),'route',c.route) from public.collections c
      join public.catalog_pages p on p.slug=c.page_slug where c.page_slug=collection_slug),
    'variants',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'price',v.price,'in_stock',v.in_stock,
      'color',case when co.id is null then null else jsonb_build_object('value',co.id,'label',co.name,'swatch',co.hex_code) end,
      'size',case when s.id is null then null else jsonb_build_object('value',s.id,'label',s.name,'swatch',null) end) order by s.sort_order,co.name,v.id)
      from public.product_variants v left join public.colors co on co.id=v.color_id and co.is_active left join public.sizes s on s.id=v.size_id and s.is_active
      where v.product_id=product.id and v.is_published and (v.color_id is null or co.id is not null) and (v.size_id is null or s.id is not null)),'[]'),
    'images',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'url',i.url,'alt',public.catalog_text(i.alt,p_locale),
      'caption',public.catalog_text(i.caption,p_locale)) order by i.sort_order,i.id) from public.product_images i where i.product_id=product.id and i.is_published),'[]'),
    'sections',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'kind',s.kind,'title',public.catalog_text(s.title,p_locale),
      'body',public.catalog_text(s.body,p_locale),'image_url',s.image_url,'image_alt',public.catalog_text(s.image_alt,p_locale)) order by s.sort_order,s.id)
      from public.product_sections s where s.product_id=product.id and s.is_published),'[]'),
    'related',coalesce((select jsonb_agg(r.value) from (select value from jsonb_array_elements(public.get_catalog(coalesce(collection_slug,'shop'),p_locale)->'products')
      where value->>'id'<>product.id::text limit 4) r),'[]')
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_product_detail(text,text) from public,anon,authenticated;
grant execute on function public.get_product_detail(text,text) to anon,authenticated;
commit;
-- Assign ACTUAL products to collections using IDs from your own tables:
-- select id,slug from public.collections order by sort_order;
-- select id,slug from public.products;
-- insert into public.collection_products(collection_id,product_id) values ('REAL_COLLECTION_UUID','REAL_PRODUCT_UUID');
-- Products can belong to several collections. Shop All uses active women's collection memberships.
-- Edit catalog_pages for page copy, currency and hero_url. Configure filters per page.
-- product_images: publish gallery records; keep url NULL until you upload images.
-- product_sections: publish 'information' accordion rows or 'design' editorial rows.
-- Product variants remain the source of size/color/price/availability; no mock catalog rows are seeded.
-- Public checks after running:
-- begin; set local role anon;
-- select public.get_catalog('shop');
-- select public.get_collections_page();
-- select public.get_storefront_navigation();
-- select public.get_product_detail('tawakkul-set'); -- NULL until a real published product/variant exists
-- select has_table_privilege(current_user,'public.collection_products','INSERT'); -- false
-- rollback;
