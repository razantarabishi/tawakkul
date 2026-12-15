-- Request-sized server pagination for customer catalog listings.
-- _page_size is a reserved pagination option in p_filters, not a product filter.
-- Existing callers keep catalog_pages.page_size when the option is omitted.
-- The override changes only the local cfg record; no catalog configuration,
-- product data, visibility rules, grants, or RPC signatures are changed.
begin;

do $patch$
declare
  definition text;
  marker text := '  for group_kind in select kind from public.catalog_filter_groups';
begin
  definition := pg_get_functiondef('public.get_catalog(text,text,jsonb,text,integer)'::regprocedure);
  if strpos(definition, marker) = 0
    or strpos(definition, 'limit cfg.page_size offset ((p_page::bigint-1)*cfg.page_size)') = 0
    or strpos(definition, '''page_size'',cfg.page_size') = 0
    or strpos(definition, '_page_size') > 0 then
    raise exception 'Unexpected catalog definition. Review requested page size migration.';
  end if;

  definition := replace(definition, marker, $replacement$
  if p_filters ? '_page_size' then
    if jsonb_typeof(p_filters->'_page_size') <> 'number'
      or (p_filters->>'_page_size') !~ '^([1-9]|[1-3][0-9]|4[0-8])$' then
      raise exception 'Invalid catalog page size';
    end if;
    cfg.page_size := (p_filters->>'_page_size')::integer;
  end if;
  for group_kind in select kind from public.catalog_filter_groups$replacement$);
  execute definition;
end;
$patch$;

notify pgrst, 'reload schema';
commit;

-- Verify after applying in a safe environment, with anon and authenticated roles:
-- get_catalog('shop','en','{"_page_size":2}','featured',1): <=2 products, page_size=2.
-- Page 2: next <=2 products with disjoint IDs; same total and active filters.
-- Repeat for new-arrivals and category filters; verify locale and sorting.
-- Omitted _page_size: original configured page size remains unchanged.
-- Reject null, strings, fractional numbers, 0, negative values, and values >48.
-- Check unpublished listings/products remain inaccessible.
