-- Run this entire file in Tawakkul's Supabase SQL Editor after reviewing it.
-- Requires the existing admin_product_management migration (trusted manager helper).
-- Reuses existing tables/columns. No sample data, new columns, table-write grants,
-- deletion, or changes to public catalog read policies.
begin;

do $preflight$
begin
  if to_regprocedure('tawakkul_private.is_product_manager()') is null then
    raise exception 'Install admin_product_management first.';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('categories','collections','catalog_pages','collection_products','roles','user_roles') and not c.relrowsecurity)
    or has_table_privilege('authenticated','public.roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.user_roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.roles','INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.user_roles','INSERT,UPDATE,DELETE')
    or has_any_column_privilege('authenticated','public.roles','INSERT,UPDATE')
    or has_any_column_privilege('authenticated','public.user_roles','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.roles','INSERT,UPDATE')
    or has_any_column_privilege('anon','public.user_roles','INSERT,UPDATE') then
    raise exception 'Review RLS and trusted role protections before installing catalog management.';
  end if;
end;
$preflight$;

-- Private definer functions allow managers to see drafts without exposing them
-- to customer SELECT policies. Every entry point checks the trusted role table.
create function tawakkul_private.catalog_management() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return jsonb_build_object(
    'currency',(select currency from public.catalog_pages where slug='shop'),
    'categories',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'slug',c.slug,'description',c.description,'imageUrl',c.image_url,
      'active',c.is_active,'productCount',(select count(*) from public.products p where p.category_id=c.id),
      'version',md5(to_jsonb(c)::text)) order by c.sort_order,c.id) from public.categories c),'[]'),
    'collections',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.id,'slug',c.slug,'name',p.title,'description',p.description,'eyebrow',p.eyebrow,
      'imageUrl',p.hero_url,'imageAlt',p.hero_alt,'route',c.route,'audience',c.audience,
      'published',c.is_active and p.is_published,
      'productCount',(select count(*) from public.collection_products cp where cp.collection_id=c.id),
      'version',md5(jsonb_build_array(to_jsonb(c),to_jsonb(p))::text)) order by c.sort_order,c.id)
      from public.collections c join public.catalog_pages p on p.slug=c.page_slug),'[]')
  );
end;
$$;

create function tawakkul_private.save_category(p_id uuid,p_expected text,p_value jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare existing public.categories%rowtype;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_id is null or p_value is null or jsonb_typeof(p_value)<>'object' or octet_length(p_value::text)>50000 then
    raise exception 'Invalid category' using errcode='22023';
  end if;
  if jsonb_typeof(p_value->'name') is distinct from 'string'
    or length(btrim(p_value->>'name')) not between 1 and 200
    or jsonb_typeof(p_value->'slug') is distinct from 'string'
    or (p_value->>'slug') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_value->>'slug')>160
    or jsonb_typeof(p_value->'description') is distinct from 'string' or length(p_value->>'description')>10000
    or jsonb_typeof(p_value->'imageUrl') is distinct from 'string' or length(p_value->>'imageUrl')>2048
    or ((p_value->>'imageUrl')<>'' and (p_value->>'imageUrl') !~ '^https://[^[:space:]]+$')
    or jsonb_typeof(p_value->'active') is distinct from 'boolean' then
    raise exception 'Invalid category fields' using errcode='22023';
  end if;
  -- Serializes category inserts/edits/reorders; row locks also protect against
  -- concurrent Table Editor changes. The fingerprint covers ALL existing columns.
  perform pg_advisory_xact_lock(hashtextextended('tawakkul-admin-categories',0));
  select * into existing from public.categories where id=p_id for update;
  if found then
    if p_expected is null or p_expected<>md5(to_jsonb(existing)::text) then
      raise exception 'CATEGORY_CONFLICT' using errcode='40001';
    end if;
    update public.categories set name=btrim(p_value->>'name'),slug=p_value->>'slug',
      description=nullif(p_value->>'description',''),image_url=nullif(p_value->>'imageUrl',''),
      is_active=(p_value->>'active')::boolean,updated_at=clock_timestamp() where id=p_id;
    -- Existing parent_id and created_at are intentionally preserved.
  else
    if p_expected is not null then raise exception 'CATEGORY_CONFLICT' using errcode='40001'; end if;
    insert into public.categories(id,name,slug,description,image_url,is_active,sort_order)
    values(p_id,btrim(p_value->>'name'),p_value->>'slug',nullif(p_value->>'description',''),
      nullif(p_value->>'imageUrl',''),(p_value->>'active')::boolean,
      (select coalesce(max(sort_order),-1)+1 from public.categories));
  end if;
end;
$$;

create function tawakkul_private.reorder_categories(p_ids uuid[],p_expected jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actual_count integer;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_ids is null or cardinality(p_ids)>10000 or p_expected is null or jsonb_typeof(p_expected)<>'array'
    or octet_length(p_expected::text)>2000000 then raise exception 'Invalid category order' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tawakkul-admin-categories',0));
  perform id from public.categories order by id for update;
  select count(*) into actual_count from public.categories;
  if actual_count<>cardinality(p_ids) or actual_count<>jsonb_array_length(p_expected)
    or (select count(distinct id) from unnest(p_ids) id)<>actual_count
    or exists(select 1 from unnest(p_ids) requested(id) where requested.id is null or not exists(select 1 from public.categories c where c.id=requested.id))
    or (select count(distinct value->>'id') from jsonb_array_elements(p_expected))<>actual_count
    or exists(select 1 from jsonb_array_elements(p_expected) e
      where not exists(select 1 from public.categories c where c.id::text=e->>'id' and md5(to_jsonb(c)::text)=e->>'version')) then
    raise exception 'CATEGORY_ORDER_CONFLICT' using errcode='40001';
  end if;
  update public.categories c set sort_order=(o.position-1)::integer,updated_at=clock_timestamp()
    from unnest(p_ids) with ordinality o(id,position) where c.id=o.id;
end;
$$;

create function tawakkul_private.save_collection(p_id uuid,p_expected text,p_value jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  existing public.collections%rowtype;
  page public.catalog_pages%rowtype;
  existing_found boolean;
  field text;
  bound integer;
  page_key text;
  store_currency text;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_id is null or p_value is null or jsonb_typeof(p_value)<>'object' or octet_length(p_value::text)>100000 then
    raise exception 'Invalid collection' using errcode='22023';
  end if;
  foreach field in array array['name','description','eyebrow','imageAlt'] loop
    bound:=case field when 'name' then 200 when 'description' then 10000 else 300 end;
    if jsonb_typeof(p_value->field) is distinct from 'object'
      or jsonb_typeof(p_value->field->'en') is distinct from 'string'
      or jsonb_typeof(p_value->field->'ar') is distinct from 'string'
      or length(p_value->field->>'en')>bound or length(p_value->field->>'ar')>bound then
      raise exception 'Invalid collection translations' using errcode='22023';
    end if;
  end loop;
  if length(btrim(p_value->'name'->>'en'))<1
    or jsonb_typeof(p_value->'slug') is distinct from 'string'
    or (p_value->>'slug') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_value->>'slug')>160
    or jsonb_typeof(p_value->'imageUrl') is distinct from 'string' or length(p_value->>'imageUrl')>2048
    or ((p_value->>'imageUrl')<>'' and (p_value->>'imageUrl') !~ '^https://[^[:space:]]+$')
    or jsonb_typeof(p_value->'published') is distinct from 'boolean' then
    raise exception 'Invalid collection fields' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tawakkul-admin-collections',0));
  select * into existing from public.collections where id=p_id for update;
  existing_found:=found;
  if existing_found then
    select * into strict page from public.catalog_pages where slug=existing.page_slug for update;
    if p_expected is null or p_expected<>md5(jsonb_build_array(to_jsonb(existing),to_jsonb(page))::text) then
      raise exception 'COLLECTION_CONFLICT' using errcode='40001';
    end if;
    if existing.slug<>p_value->>'slug' or page.listing_kind<>'collection' then
      raise exception 'Existing collection routes must be preserved' using errcode='22023';
    end if;
    page_key:=existing.page_slug;
  else
    if p_expected is not null then raise exception 'COLLECTION_CONFLICT' using errcode='40001'; end if;
    page_key:=p_value->>'slug';
    select currency into store_currency from public.catalog_pages where slug='shop';
    if store_currency is null then raise exception 'Configure Shop currency first' using errcode='22023'; end if;
    insert into public.catalog_pages(slug,eyebrow,title,description,hero_url,hero_alt,currency,is_published,listing_kind)
    values(page_key,p_value->'eyebrow',p_value->'name',p_value->'description',nullif(p_value->>'imageUrl',''),p_value->'imageAlt',store_currency,false,'collection');
    insert into public.collections(id,slug,page_slug,route,audience,sort_order,is_active)
    values(p_id,page_key,page_key,'/collections/'||page_key,'women',
      (select coalesce(max(sort_order),-1)+1 from public.collections),false);
    -- Reuse the verified Shop filter/sort configuration so a new collection has
    -- functional filters without hardcoding currencies, price bands or labels.
    insert into public.catalog_filter_groups(page_slug,kind,label,sort_order,is_active)
      select page_key,kind,label,sort_order,is_active from public.catalog_filter_groups where page_slug='shop';
    insert into public.catalog_filter_options(page_slug,kind,code,label,min_price,max_price,sort_order,is_active)
      select page_key,kind,code,label,min_price,max_price,sort_order,is_active from public.catalog_filter_options where page_slug='shop';
    insert into public.catalog_sort_options(page_slug,code,label,sort_order,is_active)
      select page_key,code,label,sort_order,is_active from public.catalog_sort_options where page_slug='shop';
  end if;
  update public.catalog_pages set title=p_value->'name',description=p_value->'description',eyebrow=p_value->'eyebrow',
    hero_url=nullif(p_value->>'imageUrl',''),hero_alt=p_value->'imageAlt',is_published=(p_value->>'published')::boolean
    where slug=page_key;
  update public.collections set is_active=(p_value->>'published')::boolean where id=p_id;
  -- Product membership, currency, audience, order and existing URLs are preserved.
end;
$$;

revoke all on function tawakkul_private.catalog_management() from public,anon,authenticated;
revoke all on function tawakkul_private.save_category(uuid,text,jsonb) from public,anon,authenticated;
revoke all on function tawakkul_private.reorder_categories(uuid[],jsonb) from public,anon,authenticated;
revoke all on function tawakkul_private.save_collection(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.catalog_management(),tawakkul_private.save_category(uuid,text,jsonb),
  tawakkul_private.reorder_categories(uuid[],jsonb),tawakkul_private.save_collection(uuid,text,jsonb) to authenticated;

create function public.get_admin_catalog_management() returns jsonb
language sql stable security invoker set search_path='' as $$ select tawakkul_private.catalog_management() $$;
create function public.save_admin_category(p_id uuid,p_expected text,p_value jsonb) returns void
language sql security invoker set search_path='' as $$ select tawakkul_private.save_category(p_id,p_expected,p_value) $$;
create function public.reorder_admin_categories(p_ids uuid[],p_expected jsonb) returns void
language sql security invoker set search_path='' as $$ select tawakkul_private.reorder_categories(p_ids,p_expected) $$;
create function public.save_admin_collection(p_id uuid,p_expected text,p_value jsonb) returns void
language sql security invoker set search_path='' as $$ select tawakkul_private.save_collection(p_id,p_expected,p_value) $$;
revoke all on function public.get_admin_catalog_management() from public,anon,authenticated;
revoke all on function public.save_admin_category(uuid,text,jsonb) from public,anon,authenticated;
revoke all on function public.reorder_admin_categories(uuid[],jsonb) from public,anon,authenticated;
revoke all on function public.save_admin_collection(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.get_admin_catalog_management(),public.save_admin_category(uuid,text,jsonb),
  public.reorder_admin_categories(uuid[],jsonb),public.save_admin_collection(uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Verification after installation:
-- Open /admin/categories-collections in the app with a trusted manager session.
-- Create a category, reorder it, hide/show it, and edit it from another session
-- to check stale-save rejection. Confirm hidden-category products disappear publicly.
-- Create a draft collection, assign products from the existing product editor,
-- publish it, and verify /collections/<slug>. Unpublish and confirm it is hidden.
-- Anonymous calls must be denied by EXECUTE grants; authenticated customers must
-- receive 42501 from the manager check for all four RPCs.
-- SQL Editor's postgres role has no auth.uid(): do not use a bare SQL Editor RPC
-- call as a substitute for testing with a real manager/customer application session.
