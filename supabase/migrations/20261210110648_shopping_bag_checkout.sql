-- Review, then run this whole migration in Tawakkul's Supabase SQL Editor.
-- Requires custom_sizing_orders and custom_size_measurement_option migrations.
-- $4 USD delivery was supplied by the store owner. No demo discounts are seeded.
-- Orders remain requests awaiting staff confirmation; this does not charge payment,
-- reserve stock, deduct inventory, or change existing historical order prices.
begin;
create table public.checkout_delivery_methods (
  id text primary key check (id ~ '^[a-z0-9_-]{1,40}$'),
  title jsonb not null check (jsonb_typeof(title)='object'),
  amount numeric(12,2) not null check (amount>=0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  is_active boolean not null default false
);
alter table public.checkout_delivery_methods enable row level security;
revoke all on public.checkout_delivery_methods from public,anon,authenticated;
grant select on public.checkout_delivery_methods to anon,authenticated;
create policy checkout_active_delivery on public.checkout_delivery_methods for select to anon,authenticated using(is_active);
insert into public.checkout_delivery_methods(id,title,amount,currency,is_active)
values('delivery','{"en":"Delivery","ar":"التوصيل"}',4,'USD',true);

create table tawakkul_private.checkout_discounts (
  code text primary key check (code=upper(btrim(code)) and code ~ '^[A-Z0-9_-]{1,40}$'),
  percentage numeric(5,2) not null check (percentage>0 and percentage<=100),
  minimum_subtotal numeric(12,2) not null default 0 check (minimum_subtotal>=0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default false,
  check (ends_at is null or ends_at>starts_at)
);
alter table tawakkul_private.checkout_discounts enable row level security;
revoke all on tawakkul_private.checkout_discounts from public,anon,authenticated;

-- Existing manager order screens continue to receive the same order/item shape.
alter table tawakkul_private.tailoring_orders alter column user_id drop not null;
alter table tawakkul_private.tailoring_orders
  add column checkout_contact jsonb,
  add column checkout_quote jsonb,
  add column checkout_method text,
  add column checkout_hash text;
create unique index checkout_guest_retry_idx on tawakkul_private.tailoring_orders(request_key) where user_id is null;

create function public.get_checkout_options() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'methods',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'amount',amount,'currency',currency) order by id) from public.checkout_delivery_methods where is_active),'[]'::jsonb),
    'countries',coalesce((select jsonb_agg(jsonb_build_object('code',iso_code,'name',name) order by name,iso_code) from public.countries where is_active),'[]'::jsonb)
  )
$$;
revoke all on function public.get_checkout_options() from public,anon,authenticated;
grant execute on function public.get_checkout_options() to anon,authenticated;

create function tawakkul_private.checkout_quote(p_items jsonb,p_method text,p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare entry jsonb; v record; method public.checkout_delivery_methods%rowtype;
  promo tawakkul_private.checkout_discounts%rowtype; promo_code text:=upper(btrim(coalesce(p_code,'')));
  subtotal numeric:=0; discount numeric:=0; currency_code text; available integer;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or octet_length(p_items::text)>200000 then raise exception 'STOCK_CHANGED'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'STOCK_CHANGED'; end if;
  select * into method from public.checkout_delivery_methods where id=p_method and is_active;
  if not found then raise exception 'CONFIG_CHANGED'; end if;
  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object' or jsonb_typeof(entry->'quantity') is distinct from 'number'
      or jsonb_typeof(entry->'expected_price') is distinct from 'number' then raise exception 'STOCK_CHANGED'; end if;
    if (entry->>'quantity')::numeric<>trunc((entry->>'quantity')::numeric) or (entry->>'quantity')::numeric not between 1 and 99 then raise exception 'STOCK_CHANGED'; end if;
    select x.*,p.currency,p.is_published as product_published,cat.is_active as category_active,
      (x.color_id is null or c.is_active) as color_active,(x.size_id is null or s.is_active) as size_active
    into v from public.product_variants x join public.products p on p.id=x.product_id
      join public.categories cat on cat.id=p.category_id
      left join public.colors c on c.id=x.color_id left join public.sizes s on s.id=x.size_id
      where x.id=(entry->>'variant_id')::uuid;
    if not found or not v.product_published or not v.is_published or not v.in_stock or not coalesce(v.category_active,false)
      or not coalesce(v.color_active,false) or not coalesce(v.size_active,false) then raise exception 'STOCK_CHANGED'; end if;
    if v.price<>(entry->>'expected_price')::numeric then raise exception 'PRICE_CHANGED'; end if;
    if currency_code is not null and currency_code<>v.currency then raise exception 'CURRENCY_MISMATCH'; end if;
    currency_code:=v.currency;
    if (select sum((e->>'quantity')::numeric) from jsonb_array_elements(p_items) e where e->>'variant_id'=entry->>'variant_id')>99 then raise exception 'STOCK_CHANGED'; end if;
    select physical-reserved into available from tawakkul_private.inventory_stock where variant_id=v.id;
    if found and available<(select sum((e->>'quantity')::numeric) from jsonb_array_elements(p_items) e where e->>'variant_id'=entry->>'variant_id') then raise exception 'STOCK_CHANGED'; end if;
    subtotal:=subtotal+v.price*(entry->>'quantity')::integer;
  end loop;
  if currency_code<>method.currency then raise exception 'CURRENCY_MISMATCH'; end if;
  subtotal:=round(subtotal,2);
  if length(promo_code)>40 then raise exception 'INVALID_CODE'; end if;
  if promo_code<>'' then
    select * into promo from tawakkul_private.checkout_discounts where checkout_discounts.code=promo_code and is_active
      and starts_at<=now() and (ends_at is null or ends_at>now()) and currency=currency_code and minimum_subtotal<=subtotal;
    if not found then raise exception 'INVALID_CODE'; end if;
    discount:=round(subtotal*promo.percentage/100,2);
  end if;
  return jsonb_build_object('subtotal',subtotal,'shipping',method.amount,'discount',discount,'total',subtotal-discount+method.amount,'currency',currency_code,'code',promo_code);
end $$;
revoke all on function tawakkul_private.checkout_quote(jsonb,text,text) from public,anon,authenticated;
-- Narrow public definer wrappers allow guests to quote/submit without granting
-- anonymous users access to the private schema or any order/customer tables.
create function public.get_checkout_quote(p_items jsonb,p_method text,p_code text default '') returns jsonb
language sql stable security definer set search_path='' as $$ select tawakkul_private.checkout_quote(p_items,p_method,p_code) $$;
revoke all on function public.get_checkout_quote(jsonb,text,text) from public,anon,authenticated;
grant execute on function public.get_checkout_quote(jsonb,text,text) to anon,authenticated;

create function tawakkul_private.submit_checkout_order(p_key uuid,p_contact jsonb,p_items jsonb,p_method text,p_code text,p_expected_total numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  order_id uuid; order_ref bigint; entry jsonb; v record; m jsonb; metric record; custom boolean;
  q integer; available integer; saved tawakkul_private.tailoring_orders%rowtype; quote jsonb; fingerprint text; field text;
begin

  if p_key is null or jsonb_typeof(p_contact) is distinct from 'object' or octet_length(p_contact::text)>12000 then raise exception 'INVALID_CONTACT'; end if;
  fingerprint:=encode(sha256(convert_to(jsonb_build_object('contact',p_contact,'items',p_items,'method',p_method,'code',upper(btrim(coalesce(p_code,''))))::text,'UTF8')),'hex');
  perform pg_advisory_xact_lock(hashtextextended(coalesce(auth.uid()::text,'guest')||p_key::text,0));
  if auth.uid() is null then
    select * into saved from tawakkul_private.tailoring_orders where user_id is null and request_key=p_key;
  else
    select * into saved from tawakkul_private.tailoring_orders where user_id=auth.uid() and request_key=p_key;
  end if;
  if found then
    if saved.checkout_hash is distinct from fingerprint or saved.checkout_quote is null then raise exception 'CONFIG_CHANGED'; end if;
    return saved.checkout_quote || jsonb_build_object('reference',saved.reference);
  end if;
  foreach field in array array['name','email','phone','address','apartment','city','region','postal','country','notes'] loop
    if jsonb_typeof(p_contact->field) is distinct from 'string' then raise exception 'INVALID_CONTACT'; end if;
  end loop;
  if length(btrim(p_contact->>'name')) not between 1 and 120
    or length(p_contact->>'email')>254 or p_contact->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_contact->>'phone' !~ '^[+]?[0-9][0-9 ()-]{5,38}$'
    or length(btrim(p_contact->>'address')) not between 1 and 200
    or length(btrim(p_contact->>'city')) not between 1 and 100
    or length(p_contact->>'apartment')>100 or length(p_contact->>'region')>100 or length(p_contact->>'postal')>30 or length(p_contact->>'notes')>1000
    or not exists(select 1 from public.countries where iso_code=p_contact->>'country' and is_active)
    then raise exception 'INVALID_CONTACT'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or octet_length(p_items::text)>200000 then raise exception 'STOCK_CHANGED'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'STOCK_CHANGED'; end if;
  -- Lock products then variants consistently with the existing inventory editor.
  perform p.id from public.products p where p.id in (
    select x.product_id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e)
  ) order by p.id for update;
  perform x.id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e) order by x.id for update;

  -- Snapshot delivery configuration while holding its row lock through commit.
  perform id from public.checkout_delivery_methods where id=p_method for share;
  if btrim(coalesce(p_code,''))<>'' then perform code from tawakkul_private.checkout_discounts where code=upper(btrim(p_code)) for share; end if;
  quote:=tawakkul_private.checkout_quote(p_items,p_method,p_code);
  if p_expected_total is null or (quote->>'total')::numeric<>p_expected_total then raise exception 'CONFIG_CHANGED'; end if;
  insert into tawakkul_private.tailoring_orders(user_id,request_key,customer_name,phone,address,checkout_contact,checkout_quote,checkout_method,checkout_hash)
    values(auth.uid(),p_key,btrim(p_contact->>'name'),btrim(p_contact->>'phone'),concat_ws(', ',p_contact->>'address',p_contact->>'city',p_contact->>'country'),p_contact,quote,p_method,fingerprint)
    returning id,reference into order_id,order_ref;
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
  return quote || jsonb_build_object('reference',order_ref);
end;
$$;


revoke all on function tawakkul_private.submit_checkout_order(uuid,jsonb,jsonb,text,text,numeric) from public,anon,authenticated;
create function public.submit_checkout_order(p_key uuid,p_contact jsonb,p_items jsonb,p_method text,p_code text,p_expected_total numeric) returns jsonb
language sql security definer set search_path='' as $$
  select tawakkul_private.submit_checkout_order(p_key,p_contact,p_items,p_method,p_code,p_expected_total)
$$;
revoke all on function public.submit_checkout_order(uuid,jsonb,jsonb,text,text,numeric) from public,anon,authenticated;
grant execute on function public.submit_checkout_order(uuid,jsonb,jsonb,text,text,numeric) to anon,authenticated;
notify pgrst,'reload schema';
commit;
-- Check after applying: all three signatures should be present.
select to_regprocedure('public.get_checkout_options()') as checkout_options,
  to_regprocedure('public.get_checkout_quote(jsonb,text,text)') as checkout_quote,
  to_regprocedure('public.submit_checkout_order(uuid,jsonb,jsonb,text,text,numeric)') as checkout_submit;
