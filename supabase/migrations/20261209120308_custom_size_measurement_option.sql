-- Run this entire upgrade in Tawakkul's SQL Editor AFTER custom_sizing_orders.
-- No tables, inventory, catalog variants or existing requests are changed.
-- Custom Size becomes a measurement option independent of standard size names.
-- Uses the selected colour's actual variant price; an explicit Custom Size
-- variant takes precedence whenever configured. Final totals remain staff-confirmed.
begin;

create or replace function tawakkul_private.submit_tailoring_order(p_key uuid,p_contact jsonb,p_items jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare
  order_id uuid; order_ref bigint; entry jsonb; v record; m jsonb; metric record; custom boolean;
  q integer; available integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_key is null then raise exception 'Missing request key'; end if;
  -- Serialize retries, including concurrent clicks and uncertain network results.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_key::text,0));
  select reference into order_ref from tawakkul_private.tailoring_orders where user_id=auth.uid() and request_key=p_key;
  if found then return order_ref; end if;
  if jsonb_typeof(p_contact) is distinct from 'object' or
    length(trim(coalesce(p_contact->>'name',''))) not between 1 and 120 or
    length(trim(coalesce(p_contact->>'phone',''))) not between 1 and 40 or
    length(trim(coalesce(p_contact->>'address',''))) not between 1 and 500 or
    jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Invalid contact or items'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count'; end if;
  -- Lock products then variants consistently with the existing inventory editor.
  perform p.id from public.products p where p.id in (
    select x.product_id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e)
  ) order by p.id for update;
  perform x.id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e) order by x.id for update;
  insert into tawakkul_private.tailoring_orders(user_id,request_key,customer_name,phone,address)
    values(auth.uid(),p_key,trim(p_contact->>'name'),trim(p_contact->>'phone'),trim(p_contact->>'address')) returning id,reference into order_id,order_ref;
  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object' or jsonb_typeof(entry->'quantity') is distinct from 'number'
      or (entry->>'quantity')::numeric<>trunc((entry->>'quantity')::numeric)
      or (entry->>'quantity')::numeric not between 1 and 99
      or jsonb_typeof(entry->'expected_price') is distinct from 'number'
      or jsonb_typeof(entry->'notes') is distinct from 'string' or length(entry->>'notes')>1000
      then raise exception 'Invalid line'; end if;
    q:=(entry->>'quantity')::integer;
    select x.*,p.name as product_name,p.currency,p.is_published as product_published,
      coalesce(c.name,'') as color_name,coalesce(s.name,'') as size_name,
      (x.color_id is null or c.is_active) as color_active,(x.size_id is null or s.is_active) as size_active
      into v from public.product_variants x join public.products p on p.id=x.product_id
      left join public.colors c on c.id=x.color_id left join public.sizes s on s.id=x.size_id
      where x.id=(entry->>'variant_id')::uuid;
    if not found then raise exception 'Variant unavailable'; end if;
    if not v.product_published or not v.is_published or not v.in_stock or not coalesce(v.color_active,false) or not coalesce(v.size_active,false)
      then raise exception 'Variant unavailable'; end if;
    if v.price<>(entry->>'expected_price')::numeric then raise exception 'Price changed. Review bag.'; end if;
    -- Check the aggregate requested quantity for each variant, including separate measurements.
    select physical-reserved into available from tawakkul_private.inventory_stock where variant_id=v.id;
    if found and available < (select sum((e->>'quantity')::integer) from jsonb_array_elements(p_items) e where (e->>'variant_id')::uuid=v.id)
      then raise exception 'Insufficient availability'; end if;
    if entry ? 'custom_size' and jsonb_typeof(entry->'custom_size') is distinct from 'boolean' then
      raise exception 'Invalid custom size selection';
    end if;
    custom:=lower(trim(v.size_name))='custom size' or coalesce((entry->>'custom_size')::boolean,false);
    -- A separately configured custom price/availability takes precedence. A client
    -- cannot bypass that variant by sending a cheaper standard size as custom.
    if custom and lower(trim(v.size_name))<>'custom size' and exists(
      select 1 from public.product_variants x join public.sizes s on s.id=x.size_id
      where x.product_id=v.product_id and x.color_id is not distinct from v.color_id
        and x.is_published and s.is_active and lower(trim(s.name))='custom size'
    ) then raise exception 'Select the configured custom variant'; end if;
    m:=entry->'measurements';
    if custom then
      if jsonb_typeof(m) is distinct from 'object' then raise exception 'Measurements required'; end if;
      if (select count(*) from jsonb_object_keys(m))<>8 then raise exception 'Invalid measurement fields'; end if;
      for metric in select * from (values ('height',50,250),('weight',10,350),('bust',20,250),('waist',20,250),
        ('hips',20,250),('shoulder',10,100),('sleeve',10,120),('length',20,220)) as limits(key,minimum,maximum) loop
        if jsonb_typeof(m->metric.key) is distinct from 'number' then raise exception 'Invalid measurement'; end if;
        if (m->>metric.key)::numeric not between metric.minimum and metric.maximum then raise exception 'Measurement out of range'; end if;
      end loop;
    elsif m is not null and m<>'null'::jsonb then raise exception 'Measurements only allowed for Custom Size';
    end if;
    insert into tawakkul_private.tailoring_items(order_id,variant_id,product_name,color_name,size_name,quantity,unit_price,currency,measurements,customer_notes,history)
      values(order_id,v.id,v.product_name,v.color_name,case when custom then 'Custom Size' else v.size_name end,q,v.price,v.currency,case when custom then m else null end,trim(entry->>'notes'),
        jsonb_build_array(jsonb_build_object('status','submitted','at',now(),'note','')));
  end loop;
  return order_ref;
end;
$$;

-- Keep the original authenticated-only permissions explicit.
revoke all on function tawakkul_private.submit_tailoring_order(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.submit_tailoring_order(uuid,jsonb,jsonb) to authenticated;

-- Restore the Data API entry point too if it was omitted during manual setup.
-- Re-running this upgrade is safe; existing orders and measurements stay intact.
create or replace function public.submit_tailoring_order(p_key uuid,p_contact jsonb,p_items jsonb) returns bigint
language sql security invoker set search_path='' as $$
  select tawakkul_private.submit_tailoring_order(p_key,p_contact,p_items)
$$;
revoke all on function public.submit_tailoring_order(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.submit_tailoring_order(uuid,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

-- Expected: submit_rpc is not NULL and custom_size_enabled is TRUE.
select to_regprocedure('public.submit_tailoring_order(uuid,jsonb,jsonb)') as submit_rpc,
  position('custom_size' in pg_get_functiondef(
    to_regprocedure('tawakkul_private.submit_tailoring_order(uuid,jsonb,jsonb)')
  )) > 0 as custom_size_enabled;
