begin;

-- Structured per-product copy lives with the product and follows its existing publication and RLS.
-- Existing product_sections remain available for older product pages and manually curated sections.
alter table public.products add column page_content jsonb
  check (page_content is null or jsonb_typeof(page_content) = 'object');

create function tawakkul_private.valid_product_copy(value jsonb, max_length integer)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select jsonb_typeof(value) = 'object'
    and jsonb_typeof(value->'en') = 'string' and jsonb_typeof(value->'ar') = 'string'
    and length(value->>'en') <= max_length and length(value->>'ar') <= max_length
$$;

create function tawakkul_private.validate_product_page(content jsonb)
returns void language plpgsql immutable security invoker set search_path = '' as $$
declare
  editorial jsonb := content->'editorial';
  info jsonb := content->'information';
  image jsonb;
  callout jsonb;
  field text;
begin
  if jsonb_typeof(content) is distinct from 'object'
    or octet_length(content::text) > 100000
    or jsonb_typeof(editorial) is distinct from 'object'
    or jsonb_typeof(info) is distinct from 'object'
    or jsonb_typeof(editorial->'images') is distinct from 'array' then
    raise exception 'Invalid product page content' using errcode = '22023';
  end if;
  foreach field in array array['details','fabric','care','fit','shipping'] loop
    if tawakkul_private.valid_product_copy(info->field, 3000) is distinct from true then
      raise exception 'Invalid product information' using errcode = '22023';
    end if;
  end loop;
  if tawakkul_private.valid_product_copy(editorial->'title', 200) is distinct from true
    or tawakkul_private.valid_product_copy(editorial->'eyebrow', 200) is distinct from true
    or tawakkul_private.valid_product_copy(editorial->'body', 3000) is distinct from true
    or tawakkul_private.valid_product_copy(editorial->'note', 2000) is distinct from true
    or jsonb_array_length(editorial->'images') <> 2 then
    raise exception 'Invalid product editorial' using errcode = '22023';
  end if;
  for image in select value from jsonb_array_elements(editorial->'images') loop
    if jsonb_typeof(image->'url') is distinct from 'string'
      or (image->>'url' <> '' and image->>'url' !~ '^https://[^[:space:]]+$')
      or length(image->>'url') > 2048
      or tawakkul_private.valid_product_copy(image->'alt', 300) is distinct from true
      or jsonb_typeof(image->'callouts') is distinct from 'array' then
      raise exception 'Invalid product editorial image' using errcode = '22023';
    end if;
    if jsonb_array_length(image->'callouts') <> 2 then
      raise exception 'Invalid product editorial annotations' using errcode = '22023';
    end if;
    for callout in select value from jsonb_array_elements(image->'callouts') loop
      if tawakkul_private.valid_product_copy(callout->'title', 120) is distinct from true
        or tawakkul_private.valid_product_copy(callout->'body', 300) is distinct from true then
        raise exception 'Invalid product editorial annotation' using errcode = '22023';
      end if;
    end loop;
  end loop;
end;
$$;

revoke all on function tawakkul_private.valid_product_copy(jsonb,integer),
  tawakkul_private.validate_product_page(jsonb) from public, anon, authenticated;

-- Use the same catalog that powers product cards and rank relevant collections first.
create function public.product_related_cards(p_product uuid, p_locale text, p_collection text, p_currency text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with sources as (
    select slug, min(priority) as priority
    from (values (p_collection, 0), ('shop', 1), ('new-arrivals', 2)) requested(slug, priority)
    where slug is not null
    group by slug
  ), candidates as (
    select item, priority, position
    from sources
    cross join lateral jsonb_array_elements(public.get_catalog(sources.slug, p_locale)->'products')
      with ordinality as cards(item, position)
    where item->>'id' <> p_product::text and item->>'currency' = p_currency
  ), unique_items as (
    select distinct on (item->>'id') item, priority, position
    from candidates order by item->>'id', priority, position
  )
  select coalesce(jsonb_agg(r.item order by r.priority, r.position), '[]'::jsonb)
  from (select * from unique_items order by priority, position limit 4) r
$$;

revoke all on function public.product_related_cards(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.product_related_cards(uuid,text,text,text) to anon, authenticated;

do $patch$
declare
  definition text;
  anchor text;
  start_at integer;
  end_at integer;
begin
  definition := pg_get_functiondef('tawakkul_private.product_options()'::regprocedure);
  anchor := '''currency'',(select currency from public.catalog_pages where slug=''shop''),';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected product options definition'; end if;
  execute replace(definition, anchor, anchor || ' ''pageContent'', true,');

  definition := pg_get_functiondef('tawakkul_private.product_detail(uuid)'::regprocedure);
  anchor := '''collections'',coalesce';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected admin product detail definition'; end if;
  execute replace(definition, anchor, '''content'',p.page_content,' || anchor);

  definition := pg_get_functiondef('tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean)'::regprocedure);
  anchor := '  return tawakkul_private.product_detail(p_id);';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected product save definition'; end if;
  execute replace(definition, anchor, $save$
  if p_product ? 'content' then
    perform tawakkul_private.validate_product_page(p_product->'content');
    update public.products set page_content = p_product->'content'
    where id = p_id and page_content is distinct from p_product->'content';
  end if;
  return tawakkul_private.product_detail(p_id);$save$);

  definition := pg_get_functiondef('public.get_product_detail(text,text)'::regprocedure);
  start_at := strpos(definition, '    ''related'',coalesce(');
  end_at := strpos(definition, '  return result;');
  if start_at = 0 or end_at <= start_at then raise exception 'Unexpected storefront product detail definition'; end if;
  execute overlay(definition placing $storefront$
    'related', public.product_related_cards(product.id, p_locale, collection_slug, product.currency)
  ) into result;

  result := result || jsonb_build_object('kids', (select jsonb_build_object(
    'title', public.catalog_text(p.title, p_locale),
    'related', case when collection_slug = c.page_slug then result->'related'
      else public.product_related_cards(product.id, p_locale, c.page_slug, product.currency) end)
    from (
    select c.page_slug
    from public.collection_products cp
    join public.collections c on c.id = cp.collection_id and c.is_active
    join public.catalog_pages p on p.slug = c.page_slug and p.is_published and p.currency = product.currency
    where cp.product_id = product.id and c.audience = 'kids' and c.route = '/kids'
    order by c.sort_order, c.id limit 1
  ) c join public.catalog_pages p on p.slug = c.page_slug));

  if product.page_content is not null then
    result := result || jsonb_build_object(
      'information', (select jsonb_object_agg(key, public.catalog_text(value, p_locale))
        from jsonb_each(product.page_content->'information')),
      'editorial', (select jsonb_build_object(
        'eyebrow', public.catalog_text(ed->'eyebrow', p_locale),
        'title', public.catalog_text(ed->'title', p_locale),
        'body', public.catalog_text(ed->'body', p_locale),
        'note', public.catalog_text(ed->'note', p_locale),
        'images', (select jsonb_agg(jsonb_build_object(
          'url', nullif(image->>'url', ''),
          'alt', public.catalog_text(image->'alt', p_locale),
          'annotations', (select jsonb_agg(jsonb_build_object(
            'title', public.catalog_text(callout->'title', p_locale),
            'body', public.catalog_text(callout->'body', p_locale)) order by marker_order)
            from jsonb_array_elements(image->'callouts') with ordinality as markers(callout, marker_order))
        ) order by image_order)
        from jsonb_array_elements(ed->'images') with ordinality as images(image, image_order))
      ) from (select product.page_content->'editorial' as ed) content)
    );
  end if;
$storefront$ from start_at for end_at - start_at);
end;
$patch$;

notify pgrst, 'reload schema';
commit;
