-- Run this whole file ONCE in Supabase SQL Editor. It is not applied automatically.
-- Reuses your existing UUID categories, colors and sizes tables; no sample products.
-- Images remain NULL. Manage content in Table Editor until Manager is connected.
-- USD and the price bands below reproduce the Figma reference: change currency,
-- labels and amounts in catalog_pages/catalog_filter_options if your store differs.
-- New catalog tables are public-read only; Manager writes need trusted role policies later.
begin;

create table public.catalog_pages (
  slug text primary key,
  eyebrow jsonb not null,
  title jsonb not null,
  description jsonb not null,
  hero_url text check (hero_url is null or hero_url ~ '^https://'),
  hero_alt jsonb not null default '{"en":"","ar":""}',
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  page_size integer not null default 12 check (page_size between 1 and 48),
  is_published boolean not null default false
);
create table public.catalog_filter_groups (
  page_slug text not null references public.catalog_pages(slug) on delete cascade,
  kind text not null check (kind in ('category','size','color','price','availability')),
  label jsonb not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  primary key (page_slug, kind)
);
create table public.catalog_filter_options (
  page_slug text not null,
  kind text not null check (kind in ('price','availability')),
  code text not null check (code ~ '^[a-z0-9_-]{1,64}$'),
  label jsonb not null,
  min_price numeric(12,2) check (min_price >= 0),
  max_price numeric(12,2),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  primary key (page_slug,kind,code),
  foreign key (page_slug,kind) references public.catalog_filter_groups(page_slug,kind) on delete cascade,
  check ((kind = 'price' and min_price is not null and (max_price is null or max_price > min_price))
    or (kind = 'availability' and code = 'in_stock' and min_price is null and max_price is null))
);
create table public.catalog_sort_options (
  page_slug text not null references public.catalog_pages(slug) on delete cascade,
  code text not null check (code in ('featured','newest','price_asc','price_desc')),
  label jsonb not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  primary key (page_slug,code)
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name jsonb not null check (jsonb_typeof(name) = 'object' and length(name->>'en') > 0),
  description jsonb not null default '{"en":"","ar":""}',
  category_id uuid not null references public.categories(id),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  image_url text check (image_url is null or image_url ~ '^https://'),
  is_new_arrival boolean not null default false,
  is_published boolean not null default false,
  featured_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size_id uuid references public.sizes(id),
  color_id uuid references public.colors(id),
  sku text not null unique check (length(trim(sku)) > 0),
  price numeric(12,2) not null check (price >= 0),
  -- Public availability only. Exact inventory counts and stock transactions come later.
  in_stock boolean not null default false,
  is_published boolean not null default false,
  unique nulls not distinct (product_id,size_id,color_id)
);
create index products_arrivals_idx on public.products (currency,featured_order,id) where is_published and is_new_arrival;
create index products_category_idx on public.products(category_id);
create index product_variants_product_idx on public.product_variants(product_id) where is_published;
create index product_variants_size_idx on public.product_variants(size_id);
create index product_variants_color_idx on public.product_variants(color_id);

create function public.catalog_touch_product() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
revoke all on function public.catalog_touch_product() from public,anon,authenticated;
create trigger products_updated_at before update on public.products for each row execute function public.catalog_touch_product();

-- Existing lookup tables: add active-only public SELECT without changing their data,
-- existing policies or write grants. The catalog query also checks is_active explicitly.
alter table public.categories enable row level security;
alter table public.colors enable row level security;
alter table public.sizes enable row level security;
grant select on public.categories,public.colors,public.sizes to anon,authenticated;
create policy catalog_read_active_categories on public.categories for select to anon,authenticated using (is_active);
create policy catalog_read_active_colors on public.colors for select to anon,authenticated using (is_active);
create policy catalog_read_active_sizes on public.sizes for select to anon,authenticated using (is_active);

alter table public.catalog_pages enable row level security;
alter table public.catalog_filter_groups enable row level security;
alter table public.catalog_filter_options enable row level security;
alter table public.catalog_sort_options enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
revoke all on public.catalog_pages,public.catalog_filter_groups,public.catalog_filter_options,public.catalog_sort_options,public.products,public.product_variants from public,anon,authenticated;
grant select on public.catalog_pages,public.catalog_filter_groups,public.catalog_filter_options,public.catalog_sort_options,public.products,public.product_variants to anon,authenticated;
create policy catalog_published_pages on public.catalog_pages for select to anon,authenticated using (is_published);
create policy catalog_active_groups on public.catalog_filter_groups for select to anon,authenticated
using (is_active and exists (select 1 from public.catalog_pages p where p.slug=page_slug and p.is_published));
create policy catalog_active_options on public.catalog_filter_options for select to anon,authenticated
using (is_active and exists (select 1 from public.catalog_filter_groups g where g.page_slug=catalog_filter_options.page_slug and g.kind=catalog_filter_options.kind and g.is_active));
create policy catalog_active_sorts on public.catalog_sort_options for select to anon,authenticated
using (is_active and exists (select 1 from public.catalog_pages p where p.slug=page_slug and p.is_published));
create policy catalog_published_products on public.products for select to anon,authenticated
using (is_published and exists (select 1 from public.categories c where c.id=category_id and c.is_active));
create policy catalog_published_variants on public.product_variants for select to anon,authenticated
using (is_published and exists (select 1 from public.products p where p.id=product_id and p.is_published)
  and (size_id is null or exists (select 1 from public.sizes s where s.id=size_id and s.is_active))
  and (color_id is null or exists (select 1 from public.colors c where c.id=color_id and c.is_active)));

create function public.catalog_text(value jsonb, locale text) returns text
language sql immutable security invoker set search_path = ''
as $$ select coalesce(nullif(value->>locale,''),value->>'en','') $$;
revoke all on function public.catalog_text(jsonb,text) from public,anon,authenticated;
grant execute on function public.catalog_text(jsonb,text) to anon,authenticated;

create function public.get_new_arrivals(p_locale text default 'en',p_filters jsonb default '{}',p_sort text default 'featured',p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  cfg public.catalog_pages%rowtype;
  filters jsonb := '{}';
  locale text := case when p_locale='ar' then 'ar' else 'en' end;
  sort_code text;
  group_kind text;
  result jsonb;
begin
  select * into cfg from public.catalog_pages where slug='new-arrivals' and is_published;
  if not found then return null; end if;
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

  with eligible as materialized (
    select p.id,p.name,p.description,p.currency,p.image_url,p.featured_order,p.created_at,
      min(v.price) as price,max(v.price)<>min(v.price) as price_varies,bool_or(v.in_stock) as available
    from public.products p
    join public.categories c on c.id=p.category_id and c.is_active
    join public.product_variants v on v.product_id=p.id and v.is_published
    left join public.sizes s on s.id=v.size_id and s.is_active
    left join public.colors co on co.id=v.color_id and co.is_active
    where p.is_published and p.is_new_arrival and p.currency=cfg.currency
      and (v.size_id is null or s.id is not null) and (v.color_id is null or co.id is not null)
      and (coalesce(jsonb_array_length(filters->'category'),0)=0 or filters->'category' ? p.category_id::text)
      and (coalesce(jsonb_array_length(filters->'size'),0)=0 or filters->'size' ? v.size_id::text)
      and (coalesce(jsonb_array_length(filters->'color'),0)=0 or filters->'color' ? v.color_id::text)
      and (coalesce(jsonb_array_length(filters->'availability'),0)=0 or (filters->'availability' ? 'in_stock' and v.in_stock))
      and (coalesce(jsonb_array_length(filters->'price'),0)=0 or exists (
        select 1 from public.catalog_filter_options o where o.page_slug=cfg.slug and o.kind='price' and o.is_active
          and filters->'price' ? o.code and v.price>=o.min_price and (o.max_price is null or v.price<o.max_price)))
    group by p.id
  ), page_rows as (
    select e.* from eligible e order by
      case when sort_code='price_asc' then e.price end asc,
      case when sort_code='price_desc' then e.price end desc,
      case when sort_code='newest' then e.created_at end desc,
      case when sort_code='featured' then e.featured_order end asc,e.id
    limit cfg.page_size offset ((p_page::bigint-1)*cfg.page_size)
  ), options as (
    select 'category'::text kind,c.id::text value,c.name label,null::text swatch,c.sort_order rank from public.categories c where c.is_active
    union all select 'size',s.id::text,s.name,null,s.sort_order from public.sizes s where s.is_active
    union all select 'color',c.id::text,c.name,c.hex_code,0 from public.colors c where c.is_active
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
      'id',e.id,'name',public.catalog_text(e.name,locale),'description',public.catalog_text(e.description,locale),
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
revoke all on function public.get_new_arrivals(text,jsonb,text,integer) from public,anon,authenticated;
grant execute on function public.get_new_arrivals(text,jsonb,text,integer) to anon,authenticated;

insert into public.catalog_pages(slug,eyebrow,title,description,currency,is_published) values
('new-arrivals','{"en":"Just in","ar":"وصل حديثًا"}','{"en":"New Arrivals","ar":"وصل حديثًا"}',
'{"en":"The latest pieces from the house — beyond the ordinary, beyond expectations.","ar":"أحدث قطع الدار — أبعد من المألوف، وأبعد من التوقعات."}','USD',true);
insert into public.catalog_filter_groups(page_slug,kind,label,sort_order) values
('new-arrivals','category','{"en":"Category","ar":"الفئة"}',0),
('new-arrivals','size','{"en":"Size","ar":"المقاس"}',1),
('new-arrivals','color','{"en":"Colour","ar":"اللون"}',2),
('new-arrivals','price','{"en":"Price","ar":"السعر"}',3),
('new-arrivals','availability','{"en":"Availability","ar":"التوفر"}',4);
insert into public.catalog_filter_options(page_slug,kind,code,label,min_price,max_price,sort_order) values
('new-arrivals','price','under-100','{"en":"Under $100","ar":"أقل من 100 دولار"}',0,100,0),
('new-arrivals','price','100-200','{"en":"$100–$200","ar":"100–200 دولار"}',100,200,1),
('new-arrivals','price','200-300','{"en":"$200–$300","ar":"200–300 دولار"}',200,300,2),
('new-arrivals','price','300-plus','{"en":"$300 and above","ar":"300 دولار فأكثر"}',300,null,3),
('new-arrivals','availability','in_stock','{"en":"Hide sold-out pieces","ar":"إخفاء القطع النافدة"}',null,null,0);
insert into public.catalog_sort_options(page_slug,code,label,sort_order) values
('new-arrivals','featured','{"en":"Featured","ar":"مختاراتنا"}',0),
('new-arrivals','newest','{"en":"New Arrivals","ar":"الأحدث"}',1),
('new-arrivals','price_asc','{"en":"Price: Low to High","ar":"السعر: من الأقل إلى الأعلى"}',2),
('new-arrivals','price_desc','{"en":"Price: High to Low","ar":"السعر: من الأعلى إلى الأقل"}',3);
commit;

-- Verify as a visitor (returns real active filters, no fabricated products):
-- begin;
-- set local role anon;
-- select public.get_new_arrivals('en','{}','featured',1);
-- select has_table_privilege(current_user,'public.products','INSERT'); -- false
-- rollback;
-- Add actual products with is_new_arrival=true, correct page currency, is_published=true.
-- Add published variants with real price, lookup IDs and in_stock flag. Keep image_url NULL.
-- Disable/reorder/rename filter groups and sort choices in their config tables.
-- categories/colors/sizes use their existing name fields, which are currently single-language.
