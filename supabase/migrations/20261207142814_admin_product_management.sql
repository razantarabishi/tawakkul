-- Apply only after review. Extends the existing catalog with manager RPCs and image uploads.
-- No sample products, schema columns, browser table-write grants, or public draft reads.
begin;
do $preflight$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('roles','user_roles') and not c.relrowsecurity)
    or has_table_privilege('authenticated','public.roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.user_roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.user_roles','INSERT,UPDATE,DELETE')
    or has_any_column_privilege('authenticated','public.roles','INSERT,UPDATE')
    or has_any_column_privilege('authenticated','public.user_roles','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.roles','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.user_roles','INSERT,UPDATE') then
    raise exception 'Review trusted role protections before installing product management.';
  end if;
end;
$preflight$;
create schema if not exists tawakkul_private;
revoke all on schema tawakkul_private from public,anon;
grant usage on schema tawakkul_private to authenticated;

create function tawakkul_private.is_product_manager() returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists (
    select 1 from public.user_roles u join public.roles r on r.id=u.role_id
    where u.user_id=auth.uid() and r.name='manager'
  )
$$;
revoke all on function tawakkul_private.is_product_manager() from public,anon,authenticated;
grant execute on function tawakkul_private.is_product_manager() to authenticated;

create function tawakkul_private.product_options() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return jsonb_build_object(
    'currency',(select currency from public.catalog_pages where slug='shop'),
    'categories',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',name,'active',is_active) order by sort_order,id) from public.categories),'[]'),
    'colors',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',name,'active',is_active) order by name,id) from public.colors),'[]'),
    'sizes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',name,'active',is_active) order by sort_order,id) from public.sizes),'[]'),
    'collections',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',p.title,'active',c.is_active and p.is_published,'currency',p.currency) order by c.sort_order,c.id)
      from public.collections c join public.catalog_pages p on p.slug=c.page_slug where c.audience='women'),'[]')
  );
end;
$$;

create function tawakkul_private.product_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  select jsonb_build_object(
    'id',p.id,'slug',p.slug,'name',p.name,'description',p.description,'categoryId',p.category_id,
    'currency',p.currency,'imageUrl',p.image_url,'isNewArrival',p.is_new_arrival,'published',p.is_published,'updatedAt',p.updated_at,
    'collections',coalesce((select jsonb_agg(collection_id order by collection_id) from public.collection_products where product_id=p.id),'[]'),
    'variants',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'sku',v.sku,'sizeId',v.size_id,'colorId',v.color_id,'price',v.price,'inStock',v.in_stock,'enabled',v.is_published) order by v.sku,v.id)
      from public.product_variants v where v.product_id=p.id),'[]'),
    'images',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'url',i.url,'alt',i.alt,'enabled',i.is_published) order by i.sort_order,i.id)
      from public.product_images i where i.product_id=p.id),'[]')
  ) into result from public.products p where p.id=p_id;
  return result;
end;
$$;

create function tawakkul_private.product_list(p_search text,p_status text,p_page integer,p_size integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_search is null or length(p_search)>120 or p_status not in ('all','published','draft')
    or p_status is null or p_page is null or p_page<1 or p_page>100000 or p_size is null or p_size not in (10,20,50) then
    raise exception 'Invalid product query' using errcode='22023';
  end if;
  with filtered as materialized (
    select p.*,c.name as category_label from public.products p join public.categories c on c.id=p.category_id
    where (p_status='all' or p.is_published=(p_status='published'))
      and (p_search='' or strpos(lower(p.name::text),lower(p_search))>0 or strpos(lower(p.slug),lower(p_search))>0
        or exists(select 1 from public.product_variants v where v.product_id=p.id and strpos(lower(v.sku),lower(p_search))>0))
  ), page_rows as (
    select * from filtered order by updated_at desc,id limit p_size offset ((p_page::bigint-1)*p_size)
  )
  select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(jsonb_build_object(
    'id',p.id,'slug',p.slug,'name',p.name,'imageUrl',p.image_url,'categoryLabel',p.category_label,
    'currency',p.currency,'published',p.is_published,'updatedAt',p.updated_at,
    'price',(select min(price) from public.product_variants where product_id=p.id),
    'variantCount',(select count(*) from public.product_variants where product_id=p.id),
    'availableCount',(select count(*) from public.product_variants where product_id=p.id and in_stock and is_published)
  ) order by p.updated_at desc,p.id) from page_rows p),'[]')) into result;
  return result;
end;
$$;

-- A single transaction saves the product, variants, gallery and collection membership.
-- Existing IDs are retained. Removed gallery/variant records are unpublished, not deleted.
-- The expected timestamp prevents overwriting another manager's newer edit.
create function tawakkul_private.save_product(p_id uuid,p_expected timestamptz,p_product jsonb,p_publish boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  existing public.products%rowtype;
  current_variant public.product_variants%rowtype;
  item jsonb;
  item_id uuid;
  category uuid;
  currency_code text;
  collection_ids uuid[];
  variant_ids uuid[] := '{}';
  image_ids uuid[] := '{}';
  enabled boolean;
  price_value numeric;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_id is null or p_publish is null or p_product is null or jsonb_typeof(p_product)<>'object'
    or octet_length(p_product::text)>250000 then raise exception 'Invalid product' using errcode='22023'; end if;
  -- Advisory lock also serializes concurrent first saves of a client-generated ID.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into existing from public.products where id=p_id for update;
  if found then
    if p_expected is null or p_expected<>existing.updated_at then raise exception 'PRODUCT_CONFLICT' using errcode='40001'; end if;
  elsif p_expected is not null then
    raise exception 'Product no longer exists' using errcode='40001';
  end if;
  if jsonb_typeof(p_product->'name') is distinct from 'object'
    or jsonb_typeof(p_product->'description') is distinct from 'object'
    or jsonb_typeof(p_product->'name'->'en') is distinct from 'string'
    or jsonb_typeof(p_product->'name'->'ar') is distinct from 'string'
    or jsonb_typeof(p_product->'description'->'en') is distinct from 'string'
    or jsonb_typeof(p_product->'description'->'ar') is distinct from 'string'
    or length(btrim(p_product->'name'->>'en')) not between 1 and 200
    or length(p_product->'name'->>'ar')>200
    or length(p_product->'description'->>'en')>10000 or length(p_product->'description'->>'ar')>10000
    or coalesce(p_product->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_product->>'slug')>160
    or coalesce(p_product->>'currency','') !~ '^[A-Z]{3}$'
    or jsonb_typeof(p_product->'isNewArrival') is distinct from 'boolean'
    or jsonb_typeof(p_product->'variants') is distinct from 'array'
    or jsonb_typeof(p_product->'images') is distinct from 'array'
    or jsonb_typeof(p_product->'collections') is distinct from 'array' then
    raise exception 'Invalid product fields' using errcode='22023';
  end if;
  if jsonb_array_length(p_product->'variants') not between 1 and 100 or jsonb_array_length(p_product->'images')>12
    or jsonb_array_length(p_product->'collections')>30 then raise exception 'Invalid product children' using errcode='22023'; end if;
  category := (p_product->>'categoryId')::uuid;
  currency_code := p_product->>'currency';
  if not exists(select 1 from public.categories where id=category) then raise exception 'Invalid category' using errcode='22023'; end if;
  select coalesce(array_agg(value::uuid),'{}') into collection_ids from jsonb_array_elements_text(p_product->'collections');
  if exists(select 1 from unnest(collection_ids) i where not exists(select 1 from public.collections where id=i)) then
    raise exception 'Invalid collection' using errcode='22023';
  end if;
  if p_publish and (
    not exists(select 1 from public.categories where id=category and is_active)
    or not exists(select 1 from public.catalog_pages where slug='shop' and is_published and listing_kind='women' and currency=currency_code)
    or not exists(select 1 from public.collections c join public.catalog_pages pg on pg.slug=c.page_slug
      where c.id=any(collection_ids) and c.audience='women' and c.is_active and pg.is_published and pg.currency=currency_code)
  ) then raise exception 'PRODUCT_PUBLISH_REQUIREMENTS' using errcode='22023'; end if;
  if nullif(p_product->>'imageUrl','') is not null and
    ((p_product->>'imageUrl') !~ '^https://[^[:space:]]+$' or length(p_product->>'imageUrl')>2048) then
    raise exception 'Invalid image URL' using errcode='22023';
  end if;

  insert into public.products(id,slug,name,description,category_id,currency,image_url,is_new_arrival,is_published)
  values(p_id,p_product->>'slug',p_product->'name',p_product->'description',category,currency_code,
    nullif(p_product->>'imageUrl',''),(p_product->>'isNewArrival')::boolean,p_publish)
  on conflict(id) do update set slug=excluded.slug,name=excluded.name,description=excluded.description,
    category_id=excluded.category_id,currency=excluded.currency,image_url=excluded.image_url,
    is_new_arrival=excluded.is_new_arrival,is_published=excluded.is_published;

  for item in select value from jsonb_array_elements(p_product->'variants') loop
    if jsonb_typeof(item->'sku') is distinct from 'string' or length(btrim(item->>'sku')) not between 1 and 100
      or jsonb_typeof(item->'price') is distinct from 'number'
      or jsonb_typeof(item->'inStock') is distinct from 'boolean' or jsonb_typeof(item->'enabled') is distinct from 'boolean' then
      raise exception 'Invalid variant' using errcode='22023';
    end if;
    item_id := (item->>'id')::uuid;
    if item_id is null or item_id=any(variant_ids) then raise exception 'Invalid variant ID' using errcode='22023'; end if;
    variant_ids := array_append(variant_ids,item_id);
    select * into current_variant from public.product_variants where id=item_id;
    if found and current_variant.product_id<>p_id then raise exception 'Invalid variant owner' using errcode='42501'; end if;
    price_value := (item->>'price')::numeric;
    enabled := (item->>'enabled')::boolean;
    if price_value<0 or price_value>9999999999.99 or price_value<>round(price_value,2) then raise exception 'Invalid price' using errcode='22023'; end if;
    if nullif(item->>'colorId','') is not null and not exists(
      select 1 from public.colors where id=(item->>'colorId')::uuid and (not p_publish or not enabled or is_active)) then
      raise exception 'Invalid color' using errcode='22023';
    end if;
    if nullif(item->>'sizeId','') is not null and not exists(
      select 1 from public.sizes where id=(item->>'sizeId')::uuid and (not p_publish or not enabled or is_active)) then
      raise exception 'Invalid size' using errcode='22023';
    end if;
    insert into public.product_variants(id,product_id,sku,color_id,size_id,price,in_stock,is_published)
    values(item_id,p_id,btrim(item->>'sku'),nullif(item->>'colorId','')::uuid,nullif(item->>'sizeId','')::uuid,
      price_value,(item->>'inStock')::boolean,enabled)
    on conflict(id) do update set sku=excluded.sku,color_id=excluded.color_id,size_id=excluded.size_id,
      price=excluded.price,in_stock=excluded.in_stock,is_published=excluded.is_published;
  end loop;
  update public.product_variants set is_published=false where product_id=p_id and not(id=any(variant_ids));
  if p_publish and not exists(select 1 from public.product_variants where product_id=p_id and is_published) then
    raise exception 'PRODUCT_PUBLISH_REQUIREMENTS' using errcode='22023';
  end if;

  delete from public.collection_products where product_id=p_id and not(collection_id=any(collection_ids));
  insert into public.collection_products(product_id,collection_id) select p_id,i from unnest(collection_ids) i on conflict do nothing;

  for item in select value from jsonb_array_elements(p_product->'images') loop
    item_id := (item->>'id')::uuid;
    if item_id is null or item_id=any(image_ids) or exists(select 1 from public.product_images where id=item_id and product_id<>p_id)
      or coalesce(item->>'url','') !~ '^https://[^[:space:]]+$' or length(item->>'url')>2048
      or jsonb_typeof(item->'alt') is distinct from 'object'
      or jsonb_typeof(item->'alt'->'en') is distinct from 'string' or jsonb_typeof(item->'alt'->'ar') is distinct from 'string'
      or length(item->'alt'->>'en')>300 or length(item->'alt'->>'ar')>300
      or jsonb_typeof(item->'enabled') is distinct from 'boolean' then raise exception 'Invalid image' using errcode='22023'; end if;
    image_ids := array_append(image_ids,item_id);
    insert into public.product_images(id,product_id,url,alt,sort_order,is_published)
    values(item_id,p_id,item->>'url',item->'alt',array_length(image_ids,1),(item->>'enabled')::boolean)
    on conflict(id) do update set url=excluded.url,alt=excluded.alt,sort_order=excluded.sort_order,is_published=excluded.is_published;
  end loop;
  update public.product_images set is_published=false where product_id=p_id and not(id=any(image_ids));
  return tawakkul_private.product_detail(p_id);
end;
$$;

revoke all on function tawakkul_private.product_options() from public,anon,authenticated;
revoke all on function tawakkul_private.product_detail(uuid) from public,anon,authenticated;
revoke all on function tawakkul_private.product_list(text,text,integer,integer) from public,anon,authenticated;
revoke all on function tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function tawakkul_private.product_options(),tawakkul_private.product_detail(uuid),
  tawakkul_private.product_list(text,text,integer,integer),tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean) to authenticated;

create function public.get_admin_product_options() returns jsonb language sql stable security invoker set search_path=''
as $$ select tawakkul_private.product_options() $$;
create function public.get_admin_product(p_id uuid) returns jsonb language sql stable security invoker set search_path=''
as $$ select tawakkul_private.product_detail(p_id) $$;
create function public.get_admin_products(p_search text default '',p_status text default 'all',p_page integer default 1,p_size integer default 10)
returns jsonb language sql stable security invoker set search_path='' as $$ select tawakkul_private.product_list(p_search,p_status,p_page,p_size) $$;
create function public.save_admin_product(p_id uuid,p_expected timestamptz,p_product jsonb,p_publish boolean)
returns jsonb language sql security invoker set search_path='' as $$ select tawakkul_private.save_product(p_id,p_expected,p_product,p_publish) $$;
revoke all on function public.get_admin_product_options(),public.get_admin_product(uuid),
  public.get_admin_products(text,text,integer,integer),public.save_admin_product(uuid,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.get_admin_product_options(),public.get_admin_product(uuid),
  public.get_admin_products(text,text,integer,integer),public.save_admin_product(uuid,timestamptz,jsonb,boolean) to authenticated;

-- Public, immutable image assets; product metadata/drafts remain protected by existing RLS.
-- Anonymous users cannot list, insert, update or delete objects through these policies.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('product-media','product-media',true,5242880,array['image/jpeg','image/png','image/webp']);

create policy "Product media manager boundary" on storage.objects as restrictive for all to authenticated
using(bucket_id<>'product-media' or tawakkul_private.is_product_manager())
with check(bucket_id<>'product-media' or (tawakkul_private.is_product_manager()
  and (storage.foldername(name))[1]=auth.uid()::text
  and array_length(storage.foldername(name),1)=1
  and storage.filename(name) ~ '^[a-f0-9-]{36}\.(jpg|png|webp)$'));
create policy "Managers upload product images" on storage.objects for insert to authenticated
with check(bucket_id='product-media' and tawakkul_private.is_product_manager());
create policy "Managers read product media" on storage.objects for select to authenticated
using(bucket_id='product-media' and tawakkul_private.is_product_manager());
create policy "No anonymous product media operations" on storage.objects as restrictive for all to anon
using(bucket_id<>'product-media') with check(bucket_id<>'product-media');
create policy "No product media overwrites" on storage.objects as restrictive for update to authenticated
using(bucket_id<>'product-media') with check(bucket_id<>'product-media');
create policy "No product media deletions" on storage.objects as restrictive for delete to authenticated
using(bucket_id<>'product-media');
-- No overwrite/delete grants: every upload uses a random immutable filename.
commit;
-- Validate in staging: anonymous/customer RPC calls denied; manager create draft -> public
-- catalog/detail hidden; publish with active category/collection/variant -> Shop All visible.
-- Invalid price/foreign variant ID/stale timestamp must roll back the entire save.

