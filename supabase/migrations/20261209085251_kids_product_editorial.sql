begin;

-- Each storefront language has one editorial section, shared by Kids product pages.
alter table public.kids_pages
  add column design_eyebrow text not null default '' check (char_length(design_eyebrow) <= 200),
  add column design_title text not null default '' check (char_length(design_title) <= 200),
  add column design_body text not null default '' check (char_length(design_body) <= 2000),
  add column design_note text not null default '' check (char_length(design_note) <= 2000),
  add column design_first_alt text not null default '' check (char_length(design_first_alt) <= 300),
  add column design_second_alt text not null default '' check (char_length(design_second_alt) <= 300),
  add column design_first_callout_1_title text not null default '' check (char_length(design_first_callout_1_title) <= 120),
  add column design_first_callout_1_body text not null default '' check (char_length(design_first_callout_1_body) <= 300),
  add column design_first_callout_2_title text not null default '' check (char_length(design_first_callout_2_title) <= 120),
  add column design_first_callout_2_body text not null default '' check (char_length(design_first_callout_2_body) <= 300),
  add column design_second_callout_1_title text not null default '' check (char_length(design_second_callout_1_title) <= 120),
  add column design_second_callout_1_body text not null default '' check (char_length(design_second_callout_1_body) <= 300),
  add column design_second_callout_2_title text not null default '' check (char_length(design_second_callout_2_title) <= 120),
  add column design_second_callout_2_body text not null default '' check (char_length(design_second_callout_2_body) <= 300),
  add column design_first_image_url text check (design_first_image_url ~ '^https://[^[:space:]]+$' and char_length(design_first_image_url) <= 2048),
  add column design_second_image_url text check (design_second_image_url ~ '^https://[^[:space:]]+$' and char_length(design_second_image_url) <= 2048);

-- The existing Kids table policies continue to gate reads and updates.
grant update (
  design_eyebrow, design_title, design_body,
  design_note, design_first_alt, design_second_alt,
  design_first_callout_1_title, design_first_callout_1_body, design_first_callout_2_title,
  design_first_callout_2_body, design_second_callout_1_title, design_second_callout_1_body,
  design_second_callout_2_title, design_second_callout_2_body, design_first_image_url,
  design_second_image_url
) on public.kids_pages to authenticated;

-- Extend the existing product RPC without changing its signature or existing response fields.
do $patch$
declare
  definition text := pg_get_functiondef('public.get_product_detail(text,text)'::regprocedure);
  anchor text := '  return result;';
begin
  if strpos(definition, anchor) = 0 then
    raise exception 'Unexpected product detail definition';
  end if;
  execute replace(definition, anchor, $replacement$
  if exists (
    select 1 from public.collection_products cp
    join public.collections c on c.id = cp.collection_id and c.is_active
    join public.catalog_pages p on p.slug = c.page_slug and p.is_published and p.currency = product.currency
    where cp.product_id = product.id and c.audience = 'kids' and c.route = '/kids'
  ) then
    result := result || jsonb_build_object(
      'kids', jsonb_build_object(
        'title', (select public.catalog_text(p.title, p_locale) from public.catalog_pages p where p.slug = 'kids'),
        'editorial', (select jsonb_build_object(
          'eyebrow', k.design_eyebrow, 'title', k.design_title, 'body', k.design_body, 'note', k.design_note,
          'images', jsonb_build_array(
            jsonb_build_object(
              'url', k.design_first_image_url, 'alt', k.design_first_alt,
              'annotations', jsonb_build_array(
                jsonb_build_object('title', k.design_first_callout_1_title, 'body', k.design_first_callout_1_body),
                jsonb_build_object('title', k.design_first_callout_2_title, 'body', k.design_first_callout_2_body))),
            jsonb_build_object(
              'url', k.design_second_image_url, 'alt', k.design_second_alt,
              'annotations', jsonb_build_array(
                jsonb_build_object('title', k.design_second_callout_1_title, 'body', k.design_second_callout_1_body),
                jsonb_build_object('title', k.design_second_callout_2_title, 'body', k.design_second_callout_2_body)))))
          from public.kids_pages k
          where k.locale = case when p_locale = 'ar' then 'ar' else 'en' end
            and k.is_published and btrim(k.design_title) <> ''),
        'related', (
          with candidates as (
            select item, priority, position
            from (values ('kids', 0), ('shop', 1)) sources(slug, priority)
            cross join lateral jsonb_array_elements(public.get_catalog(sources.slug, p_locale)->'products')
              with ordinality as cards(item, position)
            where item->>'id' <> product.id::text
          ), unique_items as (
            select distinct on (item->>'id') item, priority, position
            from candidates order by item->>'id', priority, position
          )
          select coalesce(jsonb_agg(r.item order by r.priority, r.position), '[]'::jsonb)
          from (select * from unique_items order by priority, position limit 4) r
        )
      )
    );
  end if;
  return result;$replacement$);
end;
$patch$;

notify pgrst, 'reload schema';
commit;
