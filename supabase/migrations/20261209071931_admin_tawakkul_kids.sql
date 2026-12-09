begin;

grant update (
  title, intro, inspiration, story, story_detail, story_note, coordinated, side_by_side,
  coordinated_detail, hero_image_url, hero_alt, editorial_first_image_url, editorial_first_alt,
  editorial_second_image_url, editorial_second_alt, is_published
) on public.kids_pages to authenticated;

create policy "Managers read kids pages" on public.kids_pages
for select to authenticated using ((select tawakkul_private.is_product_manager()));

create policy "Managers update kids pages" on public.kids_pages
for update to authenticated
using ((select tawakkul_private.is_product_manager()))
with check ((select tawakkul_private.is_product_manager()));

-- Reuse the existing product editor RPCs and keep the storefront audience filter in get_catalog.
do $patch$
declare
  definition text;
  old_clause text;
begin
  definition := pg_get_functiondef('tawakkul_private.product_options()'::regprocedure);
  old_clause := ' where c.audience=''women''';
  if strpos(definition, old_clause) = 0 then
    raise exception 'Unexpected product options definition';
  end if;
  execute replace(definition, old_clause, '');

  definition := pg_get_functiondef('tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean)'::regprocedure);
  old_clause := 'where (c.id=any(collection_ids) or (c.selection_mode=''automatic'' and (c.rule_category_id is null or c.rule_category_id=category) and (not c.rule_new_arrivals or (p_product->>''isNewArrival'')::boolean))) and c.audience=''women''';
  if strpos(definition, old_clause) = 0 then
    raise exception 'Unexpected product publish requirements';
  end if;
  execute replace(definition, old_clause,
    'where ((c.selection_mode=''manual'' and c.id=any(collection_ids)) or (c.selection_mode=''automatic'' and (c.rule_category_id is null or c.rule_category_id=category) and (not c.rule_new_arrivals or (p_product->>''isNewArrival'')::boolean)))');
end;
$patch$;

-- Enable the existing Featured sort so Kids follows the collection's saved product order.
insert into public.catalog_sort_options (page_slug, code, label, sort_order, is_active)
select 'kids', code, label, sort_order, true
from public.catalog_sort_options where page_slug = 'new-arrivals' and code = 'featured'
on conflict (page_slug, code) do update set is_active = true;

notify pgrst, 'reload schema';
commit;
