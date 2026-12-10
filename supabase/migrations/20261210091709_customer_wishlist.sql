begin;
create table public.wishlist_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id,product_id)
);
create index wishlist_items_product_idx on public.wishlist_items(product_id);
alter table public.wishlist_items enable row level security;
revoke all on public.wishlist_items from public,anon,authenticated;
grant select,insert,delete on public.wishlist_items to authenticated;
create policy wishlist_read_own on public.wishlist_items for select to authenticated
  using (user_id=(select auth.uid()));
create policy wishlist_add_own on public.wishlist_items for insert to authenticated
  with check(user_id=(select auth.uid()) and exists (
    select 1 from public.products p join public.categories c on c.id=p.category_id
    where p.id=product_id and p.is_published and c.is_active
      and exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_published)
  ));
create policy wishlist_remove_own on public.wishlist_items for delete to authenticated
  using (user_id=(select auth.uid()));

-- No user identifier parameter: identity and row visibility come from Auth and RLS.
create function public.get_wishlist_products(p_locale text default 'en',p_page integer default 1)
returns jsonb language sql stable security invoker set search_path='' as $$
  with saved as (
    select product_id,created_at from public.wishlist_items where user_id=(select auth.uid())
  ), paged as (
    select * from saved order by created_at desc,product_id
    limit 12 offset ((greatest(1,least(coalesce(p_page,1),100000))-1)*12)
  ), cards as (
    select w.product_id,w.created_at,(
      select jsonb_build_object(
        'id',p.id,'slug',p.slug,'name',public.catalog_text(p.name,p_locale),
        'description',public.catalog_text(p.description,p_locale),'currency',p.currency,
        'badge',nullif(public.catalog_text(p.badge,p_locale),''),'is_new_arrival',p.is_new_arrival,
        'image_url',coalesce(p.image_url,(select i.url from public.product_images i where i.product_id=p.id and i.is_published order by i.sort_order,i.id limit 1)),
        'price',v.price,'price_varies',v.price_varies,'available',v.available,
        'colors',coalesce((select jsonb_agg(jsonb_build_object('value',co.id,'label',co.name,'swatch',co.hex_code) order by co.name,co.id)
          from public.colors co where co.is_active and exists(select 1 from public.product_variants pv where pv.product_id=p.id and pv.color_id=co.id and pv.is_published)),'[]'::jsonb),
        'sizes',coalesce((select jsonb_agg(s.name order by s.sort_order,s.id) from public.sizes s where s.is_active and exists(select 1 from public.product_variants pv where pv.product_id=p.id and pv.size_id=s.id and pv.is_published)),'[]'::jsonb)
      ) from public.products p join public.categories c on c.id=p.category_id and c.is_active
      cross join lateral (
        select min(pv.price) as price,min(pv.price)<>max(pv.price) as price_varies,bool_or(pv.in_stock) as available,count(*) as total
        from public.product_variants pv where pv.product_id=p.id and pv.is_published
      ) v
      where p.id=w.product_id and p.is_published and v.total>0
    ) as product from paged w
  )
  select jsonb_build_object('total',(select count(*) from saved),'items',
    coalesce((select jsonb_agg(jsonb_build_object('id',product_id,'product',product) order by created_at desc,product_id) from cards),'[]'::jsonb));
$$;
revoke all on function public.get_wishlist_products(text,integer) from public,anon,authenticated;
grant execute on function public.get_wishlist_products(text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
