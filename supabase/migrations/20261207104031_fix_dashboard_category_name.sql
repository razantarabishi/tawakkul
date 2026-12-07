-- Run AFTER the initial admin_dashboard_analytics migration.
-- categories.name is existing plain text, not a localized JSON object.
-- Return the stored name for both locale fallbacks; do not invent translations.
-- Only replaces the implementation; preserves role checks and existing grants.
-- No source data, table types, policies, or frontend changes.
begin;

create or replace function tawakkul_private.admin_dashboard(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  today_utc date := (now() at time zone 'UTC')::date;
  first_day date;
  result jsonb;
begin
  -- Never trust user_metadata, frontend flags or caller-supplied user IDs.
  -- Match the existing manager guard; admin-only users are not silently admitted.
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = auth.uid() and r.name = 'manager'
  ) then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Unsupported dashboard period' using errcode = '22023';
  end if;
  first_day := today_utc - (p_days - 1);

  with source_counts as materialized (
    select 'products'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.products
    union all
    select 'product_variants'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.product_variants
    union all
    select 'categories'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.categories
    union all
    select 'collections'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.collections
    union all
    select 'collection_products'::text as name, 'CATALOG'::text as area, count(*) as total,
      null::bigint as enabled from public.collection_products
    union all
    select 'colors'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.colors
    union all
    select 'sizes'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.sizes
    union all
    select 'catalog_pages'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.catalog_pages
    union all
    select 'catalog_filter_groups'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.catalog_filter_groups
    union all
    select 'catalog_filter_options'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.catalog_filter_options
    union all
    select 'catalog_sort_options'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.catalog_sort_options
    union all
    select 'product_images'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.product_images
    union all
    select 'product_sections'::text as name, 'CATALOG'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.product_sections
    union all
    select 'home_pages'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_pages
    union all
    select 'home_sections'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_sections
    union all
    select 'home_media'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_media
    union all
    select 'home_annotations'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_annotations
    union all
    select 'home_section_items'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_section_items
    union all
    select 'home_collections'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_collections
    union all
    select 'home_products'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.home_products
    union all
    select 'kids_pages'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.kids_pages
    union all
    select 'story_pages'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.story_pages
    union all
    select 'story_sections'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.story_sections
    union all
    select 'storefront_navigation_promos'::text as name, 'CONTENT'::text as area, count(*) as total,
      count(*) filter (where is_published) as enabled from public.storefront_navigation_promos
    union all
    select 'contact_messages'::text as name, 'CONTACT'::text as area, count(*) as total,
      null::bigint as enabled from public.contact_messages
    union all
    select 'profiles'::text as name, 'ACCESS'::text as area, count(*) as total,
      null::bigint as enabled from public.profiles
    union all
    select 'roles'::text as name, 'ACCESS'::text as area, count(*) as total,
      null::bigint as enabled from public.roles
    union all
    select 'user_roles'::text as name, 'ACCESS'::text as area, count(*) as total,
      null::bigint as enabled from public.user_roles
    union all
    select 'countries'::text as name, 'ACCESS'::text as area, count(*) as total,
      count(*) filter (where is_active) as enabled from public.countries
  ), product_days as (
    select (created_at at time zone 'UTC')::date as day, count(*) as total
    from public.products
    where created_at >= ((first_day - p_days)::timestamp at time zone 'UTC')
      and created_at <= now()
    group by 1
  ), message_days as (
    select (created_at at time zone 'UTC')::date as day, count(*) as total
    from public.contact_messages
    where created_at >= ((first_day - p_days)::timestamp at time zone 'UTC')
      and created_at <= now()
    group by 1
  ), activity as (
    select first_day + n as day,
      coalesce(p.total, 0) as products, coalesce(m.total, 0) as messages,
      coalesce(pp.total, 0) as previous_products, coalesce(pm.total, 0) as previous_messages
    from generate_series(0, p_days - 1) as n
    left join product_days p on p.day = first_day + n
    left join message_days m on m.day = first_day + n
    left join product_days pp on pp.day = first_day + n - p_days
    left join message_days pm on pm.day = first_day + n - p_days
  ), category_counts as (
    select c.id, jsonb_build_object(
      'en', coalesce(c.name, ''), 'ar', coalesce(c.name, '')
    ) as name, count(p.id) as total
    from public.categories c
    join public.products p on p.category_id = c.id
    group by c.id, c.name
    order by count(p.id) desc, c.id
    limit 10
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'summary', jsonb_build_object(
      'products', (select total from source_counts where name = 'products'),
      'publishedProducts', (select enabled from source_counts where name = 'products'),
      'variants', (select total from source_counts where name = 'product_variants'),
      'availableVariants', (select count(*) from public.product_variants where in_stock),
      'activeCategories', (select enabled from source_counts where name = 'categories'),
      'messages', (select total from source_counts where name = 'contact_messages')
    ),
    'activity', coalesce((select jsonb_agg(jsonb_build_object(
      'day', day, 'products', products, 'messages', messages,
      'previousProducts', previous_products, 'previousMessages', previous_messages
    ) order by day) from activity), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'count', total
    ) order by total desc, id) from category_counts), '[]'::jsonb),
    'tables', (select jsonb_agg(jsonb_build_object(
      'name', name, 'group', area, 'total', total, 'enabled', enabled
    ) order by area, name) from source_counts)
  ) into result;
  return result;
end;
$$;

commit;
