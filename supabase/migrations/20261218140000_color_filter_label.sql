-- Storefront filters: show the colour filter heading as "Color" in English.
-- Only the English label of colour filter groups still reading "Colour" changes;
-- Arabic, custom labels, filters, options and permissions are unchanged. New
-- collection pages copy the Shop groups, so they inherit the new label.
begin;

update public.catalog_filter_groups
set label = jsonb_set(label, '{en}', to_jsonb('Color'::text))
where kind = 'color'
  and label ->> 'en' = 'Colour';

commit;
