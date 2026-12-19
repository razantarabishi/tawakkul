-- Storefront categories: 5 top-level categories become 8, as supplied by the store owner.
--
--   1 Sport            Skirt · Hoodie · Hoodie Abaya
--   2 Sport Chic       Set · Abaya · Skirt · Chemise
--   3 Accessories      Scarf · Wrist · More
--   4 Abaya            Ramadan · Everyday · Umrah            (new)
--   5 Occasion Dresses
--   6 Jackets & Coats
--   7 Skirt            Crochet · Sport · Hiking               (new)
--   8 Burkini                                                 (new)
--
-- Data only; no schema, policy or function changes. Rows are matched by slug, so
-- running it twice changes nothing. Nothing is deleted:
--   * Accessories > Shawls is renamed to Scarf (same row, products keep it).
--   * Sport > Set is not in the new list and is deactivated (hidden from the
--     storefront). It had no published products when this was written; re-enable
--     it from Admin > Categories & Collections if needed.
begin;

create function pg_temp.upsert_category(p_slug text,p_name text,p_parent_slug text,p_sort integer)
returns void language plpgsql as $$
declare parent uuid;
begin
  if p_parent_slug is not null then
    select id into parent from public.categories where slug=p_parent_slug;
    if parent is null then raise exception 'Parent category % not found', p_parent_slug; end if;
  end if;
  update public.categories set name=p_name,parent_id=parent,sort_order=p_sort,is_active=true,updated_at=now()
    where slug=p_slug;
  if not found then
    insert into public.categories(id,parent_id,name,slug,sort_order,is_active)
      values(gen_random_uuid(),parent,p_name,p_slug,p_sort,true);
  end if;
end $$;

-- Shawls -> Scarf keeps the same row (and its products).
update public.categories set name='Scarf',slug='accessories-scarf',updated_at=now()
  where slug='accessories-shawls'
    and not exists(select 1 from public.categories where slug='accessories-scarf');

-- Top level, in the supplied order.
select pg_temp.upsert_category('sport','Sport',null,0);
select pg_temp.upsert_category('sport-chic','Sport Chic',null,1);
select pg_temp.upsert_category('accessories','Accessories',null,2);
select pg_temp.upsert_category('abaya','Abaya',null,3);
select pg_temp.upsert_category('occasion-dresses','Occasion Dresses',null,4);
select pg_temp.upsert_category('jackets-coats','Jackets & Coats',null,5);
select pg_temp.upsert_category('skirt','Skirt',null,6);
select pg_temp.upsert_category('burkini','Burkini',null,7);

-- Sport
select pg_temp.upsert_category('sport-skirt','Skirt','sport',0);
select pg_temp.upsert_category('sport-hoodie','Hoodie','sport',1);
select pg_temp.upsert_category('sport-hoodie-abaya','Hoodie Abaya','sport',2);
update public.categories set is_active=false,updated_at=now() where slug='sport-set' and is_active;

-- Sport Chic
select pg_temp.upsert_category('sport-chic-set','Set','sport-chic',0);
select pg_temp.upsert_category('sport-chic-abaya','Abaya','sport-chic',1);
select pg_temp.upsert_category('sport-chic-skirt','Skirt','sport-chic',2);
select pg_temp.upsert_category('sport-chic-chemise','Chemise','sport-chic',3);

-- Accessories
select pg_temp.upsert_category('accessories-scarf','Scarf','accessories',0);
select pg_temp.upsert_category('accessories-wrist','Wrist','accessories',1);
select pg_temp.upsert_category('accessories-more','More','accessories',2);

-- Abaya (new)
select pg_temp.upsert_category('abaya-ramadan','Ramadan','abaya',0);
select pg_temp.upsert_category('abaya-everyday','Everyday','abaya',1);
select pg_temp.upsert_category('abaya-umrah','Umrah','abaya',2);

-- Skirt (new)
select pg_temp.upsert_category('skirt-crochet','Crochet','skirt',0);
select pg_temp.upsert_category('skirt-sport','Sport','skirt',1);
select pg_temp.upsert_category('skirt-hiking','Hiking','skirt',2);

commit;

-- Check after applying: 8 active top-level categories in this order.
select sort_order,name,slug from public.categories where parent_id is null and is_active order by sort_order;
