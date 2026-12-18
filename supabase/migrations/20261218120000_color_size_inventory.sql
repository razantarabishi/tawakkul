-- Colour + size inventory.
--
-- Each public.product_variants row is already one colour/size combination, and
-- tawakkul_private.inventory_stock already holds one private balance per variant.
-- This migration connects the two to the product editor and to checkout:
--   1. The admin product editor reads and writes the counted quantity of every
--      colour/size variant (optimistic per-variant version check, audit event).
--   2. A placed order deducts the exact variant it bought, under the same row locks
--      checkout already takes, so concurrent orders cannot oversell or go negative.
--   3. The storefront can check a bag line before adding it, without exposing counts.
--
-- No existing data is changed. Variants without a balance stay "not counted" and keep
-- their manual in_stock flag, exactly as before.
begin;

-- ---------------------------------------------------------------------------
-- 1. Admin product editor
-- ---------------------------------------------------------------------------

-- Adds each variant's counted quantity, reserved units and balance version.
create function tawakkul_private.with_variant_stock(p_detail jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_detail is null or jsonb_typeof(p_detail->'variants') is distinct from 'array' then return p_detail; end if;
  return jsonb_set(p_detail,'{variants}',coalesce((
    select jsonb_agg(v.value || jsonb_build_object(
      'stock',s.physical,'reserved',coalesce(s.reserved,0),'stockVersion',coalesce(s.version,0)::text) order by v.ord)
    from jsonb_array_elements(p_detail->'variants') with ordinality v(value,ord)
    left join tawakkul_private.inventory_stock s on s.variant_id=(v.value->>'id')::uuid),'[]'));
end;
$$;

-- Applies editor quantities after tawakkul_private.save_product has saved the variants.
-- "stock": null leaves a variant as it is. A changed quantity needs the version the
-- editor loaded, so a sale or inventory adjustment made meanwhile is never overwritten.
create function tawakkul_private.save_variant_stock(p_product_id uuid,p_variants jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  item jsonb; v record; old tawakkul_private.inventory_stock%rowtype;
  next_physical integer; staff_label text;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if jsonb_typeof(p_variants) is distinct from 'array' then raise exception 'Invalid variant stock' using errcode='22023'; end if;
  select coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),auth.uid()::text) into staff_label from public.profiles where id=auth.uid();
  staff_label:=coalesce(staff_label,auth.uid()::text);
  -- Same lock order as checkout and inventory adjustments: product, then variants by id.
  for item in select value from jsonb_array_elements(p_variants) order by value->>'id' loop
    if item->'stock' is null or item->'stock'='null'::jsonb then continue; end if;
    if jsonb_typeof(item->'stock') is distinct from 'number'
      or (item->>'stock')::numeric<>trunc((item->>'stock')::numeric)
      or (item->>'stock')::numeric not between 0 and 1000000000
      or jsonb_typeof(item->'stockVersion') is distinct from 'string' then
      raise exception 'Invalid variant stock' using errcode='22023';
    end if;
    next_physical:=(item->>'stock')::integer;
    select x.*,p.name as product_name,p.currency,coalesce(c.name,'') as color_name,coalesce(z.name,'') as size_name
      into v from public.product_variants x join public.products p on p.id=x.product_id
      left join public.colors c on c.id=x.color_id left join public.sizes z on z.id=x.size_id
      where x.id=(item->>'id')::uuid and x.product_id=p_product_id for update of x;
    if not found then raise exception 'Invalid variant' using errcode='22023'; end if;
    select * into old from tawakkul_private.inventory_stock where variant_id=v.id for update;
    if old.physical is not distinct from next_physical then continue; end if;
    if coalesce(old.version,0)::text<>item->>'stockVersion' then
      raise exception 'INVENTORY_CONFLICT' using errcode='40001';
    end if;
    if next_physical<coalesce(old.reserved,0) then raise exception 'STOCK_BELOW_RESERVED' using errcode='22023'; end if;
    insert into tawakkul_private.inventory_stock(variant_id,physical,reserved,low_threshold,unit_cost,version)
      values(v.id,next_physical,coalesce(old.reserved,0),coalesce(old.low_threshold,5),old.unit_cost,coalesce(old.version,0)+1)
      on conflict(variant_id) do update set physical=excluded.physical,version=excluded.version,updated_at=now();
    insert into tawakkul_private.inventory_events(variant_id,product_id,product_name,sku,color_name,size_name,currency,
      previous_physical,new_physical,previous_reserved,new_reserved,previous_threshold,new_threshold,previous_cost,new_cost,reason,note,staff_id,staff_name)
      values(v.id,v.product_id,v.product_name,v.sku,v.color_name,v.size_name,v.currency,old.physical,next_physical,
        old.reserved,coalesce(old.reserved,0),old.low_threshold,coalesce(old.low_threshold,5),old.unit_cost,old.unit_cost,
        'count','Product editor',auth.uid(),staff_label);
    update public.product_variants set in_stock=next_physical>coalesce(old.reserved,0) where id=v.id;
  end loop;
end;
$$;

revoke all on function tawakkul_private.with_variant_stock(jsonb) from public,anon,authenticated;
revoke all on function tawakkul_private.save_variant_stock(uuid,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.with_variant_stock(jsonb),tawakkul_private.save_variant_stock(uuid,jsonb) to authenticated;

-- Same signatures and grants as before; product, variants and stock save in one transaction.
create or replace function public.get_admin_product(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select tawakkul_private.with_variant_stock(tawakkul_private.product_detail(p_id))
$$;
create or replace function public.save_admin_product(p_id uuid,p_expected timestamptz,p_product jsonb,p_publish boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  perform tawakkul_private.save_product(p_id,p_expected,p_product,p_publish);
  perform tawakkul_private.save_variant_stock(p_id,p_product->'variants');
  return tawakkul_private.with_variant_stock(tawakkul_private.product_detail(p_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Checkout deducts the exact colour/size variant
-- ---------------------------------------------------------------------------
do $patch$
declare
  definition text;
  old_text text;
begin
  definition := pg_get_functiondef('tawakkul_private.submit_checkout_order(uuid,jsonb,jsonb,text,text,numeric)'::regprocedure);

  old_text := 'q integer; available integer;';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected submit_checkout_order declarations';
  end if;
  definition := replace(definition, old_text,
    'q integer; available integer; sold record; balance tawakkul_private.inventory_stock%rowtype;');

  old_text := '  return quote || jsonb_build_object(''reference'',order_ref);';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected submit_checkout_order return';
  end if;
  definition := replace(definition, old_text, $deduct$
  -- Deduct each counted colour/size variant once with the quantity summed across bag
  -- lines. Product and variant rows are already locked above, so concurrent orders for
  -- the same variant run one after another and the balance can never go below reserved.
  -- Made-to-measure lines that only reference a standard size are not taken from it.
  for sold in
    select (e->>'variant_id')::uuid as id,sum((e->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) e
    join public.product_variants x on x.id=(e->>'variant_id')::uuid
    left join public.sizes s on s.id=x.size_id
    where not coalesce((e->>'custom_size')::boolean,false) or lower(trim(coalesce(s.name,'')))='custom size'
    group by 1 order by 1
  loop
    select * into balance from tawakkul_private.inventory_stock where variant_id=sold.id for update;
    if not found then continue; end if;
    if balance.physical-balance.reserved<sold.quantity then raise exception 'STOCK_CHANGED'; end if;
    update tawakkul_private.inventory_stock set physical=physical-sold.quantity,version=version+1,updated_at=now()
      where variant_id=sold.id;
    insert into tawakkul_private.inventory_events(variant_id,product_id,product_name,sku,color_name,size_name,currency,
      previous_physical,new_physical,previous_reserved,new_reserved,previous_threshold,new_threshold,previous_cost,new_cost,reason,note,staff_id,staff_name)
      select x.id,x.product_id,p.name,x.sku,coalesce(c.name,''),coalesce(z.name,''),p.currency,
        balance.physical,balance.physical-sold.quantity,balance.reserved,balance.reserved,balance.low_threshold,balance.low_threshold,
        balance.unit_cost,balance.unit_cost,'sale','Order #'||order_ref,'00000000-0000-0000-0000-000000000000'::uuid,'Online checkout'
      from public.product_variants x join public.products p on p.id=x.product_id
      left join public.colors c on c.id=x.color_id left join public.sizes z on z.id=x.size_id where x.id=sold.id;
    -- Sold out: only this colour/size combination becomes unavailable.
    update public.product_variants set in_stock=balance.physical-sold.quantity>balance.reserved where id=sold.id;
  end loop;
  return quote || jsonb_build_object('reference',order_ref);$deduct$);
  execute definition;
end;
$patch$;

-- ---------------------------------------------------------------------------
-- 3. Storefront add-to-bag check
-- ---------------------------------------------------------------------------
-- Returns the variant IDs that cannot supply the requested quantity (summed per
-- variant). Exact balances stay private: the answer is only yes or no per variant.
create function tawakkul_private.bag_availability(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare entry jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50
    or octet_length(p_items::text)>20000 then raise exception 'Invalid bag' using errcode='22023'; end if;
  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object'
      or coalesce(entry->>'variant_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(entry->'quantity') is distinct from 'number'
      or (entry->>'quantity')::numeric<>trunc((entry->>'quantity')::numeric)
      or (entry->>'quantity')::numeric not between 1 and 99 then
      raise exception 'Invalid bag' using errcode='22023';
    end if;
  end loop;
  return jsonb_build_object('unavailable',coalesce((
    select jsonb_agg(r.id order by r.id) from (
      select (e->>'variant_id')::uuid as id,sum((e->>'quantity')::integer) as quantity
      from jsonb_array_elements(p_items) e group by 1
    ) r
    left join public.product_variants x on x.id=r.id
    left join public.products p on p.id=x.product_id
    left join public.categories cat on cat.id=p.category_id
    left join public.colors c on c.id=x.color_id
    left join public.sizes z on z.id=x.size_id
    left join tawakkul_private.inventory_stock s on s.variant_id=r.id
    where x.id is null or not p.is_published or not x.is_published or not x.in_stock
      or not coalesce(cat.is_active,false)
      or (x.color_id is not null and not coalesce(c.is_active,false))
      or (x.size_id is not null and not coalesce(z.is_active,false))
      or (s.variant_id is not null and s.physical-s.reserved<r.quantity)),'[]'));
end;
$$;
revoke all on function tawakkul_private.bag_availability(jsonb) from public,anon,authenticated;
create function public.check_bag_availability(p_items jsonb) returns jsonb
language sql stable security definer set search_path='' as $$ select tawakkul_private.bag_availability(p_items) $$;
revoke all on function public.check_bag_availability(jsonb) from public,anon,authenticated;
grant execute on function public.check_bag_availability(jsonb) to anon,authenticated;

notify pgrst,'reload schema';
commit;
