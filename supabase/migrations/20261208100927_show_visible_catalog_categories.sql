-- Run this whole file in Supabase SQL Editor after review.
-- Uses the existing get_catalog response: no additional frontend request, tables,
-- sample data, grants, RLS changes, or changes to product eligibility.
-- Visible categories remain available even when they have zero published products.
begin;
do $migration$
declare
  definition text;
  old_clause constant text := 'from public.categories c where c.is_active and (cfg.listing_kind=''new_arrivals'' or exists(select 1 from scope p where p.category_id=c.id))';
  new_clause constant text := 'from public.categories c where c.is_active';
begin
  if to_regprocedure('public.get_catalog(text,text,jsonb,text,integer)') is null then
    raise exception 'Install the existing women_catalog_collections migration first.';
  end if;
  select pg_get_functiondef('public.get_catalog(text,text,jsonb,text,integer)'::regprocedure) into definition;
  if strpos(definition,old_clause)>0 then
    if (length(definition)-length(replace(definition,old_clause,'')))/length(old_clause)<>1 then
      raise exception 'Unexpected get_catalog definition. Review the category options query.';
    end if;
    -- Patch only the category option predicate in the installed function.
    -- pg_get_functiondef preserves its signature, defaults, security mode,
    -- search_path and other existing logic; CREATE OR REPLACE retains its grants.
    execute replace(definition,old_clause,new_clause);
  elsif definition !~ 'from public[.]categories c where c[.]is_active[[:space:]]+union all select ''size''' then
    raise exception 'The installed get_catalog differs from the verified migration. No changes were made.';
  end if;
end;
$migration$;
notify pgrst, 'reload schema';
commit;

-- Verify in the customer Shop All filter after running this SQL:
-- All active categories appear in Admin's sort_order, including empty categories.
-- Selecting an empty category returns zero products and keeps filters available.
-- Hidden categories remain absent; draft/unpublished products remain inaccessible.
