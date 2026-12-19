-- Checkout in the shopper's chosen currency (e.g. EUR).
-- Requires 20261218150000_display_currency_rates.sql and the checkout migrations.
--
-- Catalog prices, delivery fees and coupon thresholds stay stored in the store
-- currency (USD). When a shopper checks out in another currency that has a saved
-- rate, the server converts the validated store-currency quote with that rate:
--   line price  = round(price * rate, 2)          (per unit)
--   subtotal    = sum(line price * quantity)
--   delivery    = round(delivery * rate, 2)
--   discount    = round(subtotal * coupon % / 100, 2)
--   total       = subtotal - discount + delivery
-- The order quote and its item snapshots are saved in that currency, so the
-- confirmation, emails, invoices, admin orders and reports all show it. The quote
-- also keeps baseCurrency, baseTotal and rate for reference.
--
-- The existing checkout functions are not changed: new wrappers call them, so
-- every price, stock, coupon and contact check still runs on the store currency.
-- Existing orders are not modified.
begin;

-- Converts a validated store-currency quote. p_items must be the same items the
-- quote was built from (their expected_price equals the live price by then).
create function tawakkul_private.convert_checkout_quote(p_quote jsonb,p_items jsonb,p_currency text,p_rate numeric)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare entry jsonb; subtotal numeric:=0; shipping numeric; discount numeric:=0; percent numeric;
  promo_code text:=coalesce(p_quote->>'code','');
begin
  for entry in select value from jsonb_array_elements(p_items) loop
    subtotal:=subtotal+round((entry->>'expected_price')::numeric*p_rate,2)*(entry->>'quantity')::integer;
  end loop;
  shipping:=round((p_quote->>'shipping')::numeric*p_rate,2);
  if promo_code<>'' then
    select percentage into percent from tawakkul_private.checkout_discounts where code=promo_code;
    if not found then raise exception 'INVALID_CODE'; end if;
    discount:=round(subtotal*percent/100,2);
  end if;
  return jsonb_build_object('subtotal',subtotal,'shipping',shipping,'discount',discount,
    'total',subtotal-discount+shipping,'currency',p_currency,'code',promo_code,
    'baseCurrency',p_quote->>'currency','baseTotal',(p_quote->>'total')::numeric,'rate',p_rate);
end $$;
revoke all on function tawakkul_private.convert_checkout_quote(jsonb,jsonb,text,numeric) from public,anon,authenticated;

-- Saved rate from p_base to p_currency; raises CONFIG_CHANGED when none exists.
create function tawakkul_private.checkout_rate(p_base text,p_currency text,p_lock boolean) returns numeric
language plpgsql volatile security definer set search_path='' as $$
declare value numeric;
begin
  if p_lock then
    select rate into value from public.currency_rates where base_currency=p_base and currency=p_currency for share;
  else
    select rate into value from public.currency_rates where base_currency=p_base and currency=p_currency;
  end if;
  if value is null then raise exception 'CONFIG_CHANGED'; end if;
  return value;
end $$;
revoke all on function tawakkul_private.checkout_rate(text,text,boolean) from public,anon,authenticated;

-- Quote in p_currency (empty or the store currency returns the store-currency quote).
create function tawakkul_private.currency_checkout_quote(p_items jsonb,p_method text,p_code text,p_currency text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare quote jsonb:=tawakkul_private.checkout_quote(p_items,p_method,p_code);
  target text:=upper(btrim(coalesce(p_currency,'')));
  rate numeric;
begin
  if target='' or target=quote->>'currency' then return quote; end if;
  if target !~ '^[A-Z]{3}$' then raise exception 'CURRENCY_MISMATCH'; end if;
  select r.rate into rate from public.currency_rates r where r.base_currency=quote->>'currency' and r.currency=target;
  if rate is null then raise exception 'CONFIG_CHANGED'; end if;
  return tawakkul_private.convert_checkout_quote(quote,p_items,target,rate);
end $$;
revoke all on function tawakkul_private.currency_checkout_quote(jsonb,text,text,text) from public,anon,authenticated;

create function public.get_currency_checkout_quote(p_items jsonb,p_method text,p_code text,p_currency text) returns jsonb
language sql stable security definer set search_path='' as $$
  select tawakkul_private.currency_checkout_quote(p_items,p_method,p_code,p_currency)
$$;
revoke all on function public.get_currency_checkout_quote(jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.get_currency_checkout_quote(jsonb,text,text,text) to anon,authenticated;

-- Places the order through the existing submit_checkout_order, then stores its
-- quote and item prices in p_currency. p_expected_total is in p_currency.
create function tawakkul_private.submit_currency_checkout_order(p_key uuid,p_contact jsonb,p_items jsonb,
  p_method text,p_code text,p_currency text,p_expected_total numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target text:=upper(btrim(coalesce(p_currency,'')));
  base_quote jsonb; quote jsonb; result jsonb; rate numeric; placed_id uuid;
begin
  if p_key is null then raise exception 'INVALID_CONTACT'; end if;
  -- Same lock submit_checkout_order takes, so a retry cannot race the first call.
  perform pg_advisory_xact_lock(hashtextextended(coalesce(auth.uid()::text,'guest')||p_key::text,0));
  -- A retry of a saved order returns it unchanged, whatever currency it was placed in.
  if exists(select 1 from tawakkul_private.tailoring_orders
    where request_key=p_key and user_id is not distinct from auth.uid()) then
    return tawakkul_private.submit_checkout_order(p_key,p_contact,p_items,p_method,p_code,null);
  end if;

  base_quote:=tawakkul_private.checkout_quote(p_items,p_method,p_code);
  if target='' or target=base_quote->>'currency' then
    return tawakkul_private.submit_checkout_order(p_key,p_contact,p_items,p_method,p_code,p_expected_total);
  end if;
  if target !~ '^[A-Z]{3}$' then raise exception 'CURRENCY_MISMATCH'; end if;

  -- Hold the rate until commit so the charged amount matches the quote shown.
  rate:=tawakkul_private.checkout_rate(base_quote->>'currency',target,true);
  quote:=tawakkul_private.convert_checkout_quote(base_quote,p_items,target,rate);
  if p_expected_total is null or (quote->>'total')::numeric<>p_expected_total then raise exception 'CONFIG_CHANGED'; end if;

  -- Re-validates everything under its own locks; a change since base_quote fails here.
  result:=tawakkul_private.submit_checkout_order(p_key,p_contact,p_items,p_method,p_code,(base_quote->>'total')::numeric);
  select id into placed_id from tawakkul_private.tailoring_orders
    where request_key=p_key and user_id is not distinct from auth.uid() and reference=(result->>'reference')::bigint;
  if placed_id is null then raise exception 'CONFIG_CHANGED'; end if;

  update tawakkul_private.tailoring_orders set checkout_quote=quote where id=placed_id;
  update tawakkul_private.tailoring_items set unit_price=round(unit_price*rate,2),currency=target where order_id=placed_id;
  return quote || jsonb_build_object('reference',result->'reference');
end $$;
revoke all on function tawakkul_private.submit_currency_checkout_order(uuid,jsonb,jsonb,text,text,text,numeric) from public,anon,authenticated;

create function public.submit_currency_checkout_order(p_key uuid,p_contact jsonb,p_items jsonb,
  p_method text,p_code text,p_currency text,p_expected_total numeric) returns jsonb
language sql security definer set search_path='' as $$
  select tawakkul_private.submit_currency_checkout_order(p_key,p_contact,p_items,p_method,p_code,p_currency,p_expected_total)
$$;
revoke all on function public.submit_currency_checkout_order(uuid,jsonb,jsonb,text,text,text,numeric) from public,anon,authenticated;
grant execute on function public.submit_currency_checkout_order(uuid,jsonb,jsonb,text,text,text,numeric) to anon,authenticated;

-- The order email snapshot is taken by a deferred trigger at commit. Read the
-- committed-to-be order row instead of the trigger's insert-time copy, so the
-- email shows the converted quote saved above. Otherwise unchanged.
create or replace function tawakkul_private.queue_order_notifications() returns trigger
language plpgsql security definer set search_path='' as $$
declare current_order tawakkul_private.tailoring_orders%rowtype;
begin
  select * into current_order from tawakkul_private.tailoring_orders where id=new.id;
  if not found then current_order:=new; end if;
  insert into public.admin_order_notifications(order_id,reference,customer_name,created_at)
    values(current_order.id,current_order.reference,current_order.customer_name,current_order.created_at);
  if current_order.checkout_contact is not null and current_order.checkout_quote is not null then
    insert into tawakkul_private.order_email_snapshots(order_id,payload)
      values(current_order.id,jsonb_build_object('id',current_order.id,'reference',current_order.reference,'created_at',current_order.created_at,
        'contact',current_order.checkout_contact,'quote',current_order.checkout_quote,'method',current_order.checkout_method,
        'items',(select coalesce(jsonb_agg(jsonb_build_object(
          'product_name',i.product_name,'color_name',i.color_name,'size_name',i.size_name,
          'quantity',i.quantity,'unit_price',i.unit_price,'currency',i.currency,
          'measurements',i.measurements,'customer_notes',i.customer_notes) order by i.id),'[]'::jsonb)
          from tawakkul_private.tailoring_items i where i.order_id=current_order.id)));
    insert into tawakkul_private.order_email_outbox(order_id,audience) values(current_order.id,'customer'),(current_order.id,'manager');
  end if;
  return new;
end $$;
revoke all on function tawakkul_private.queue_order_notifications() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;

-- Check after applying: both signatures should be present.
select to_regprocedure('public.get_currency_checkout_quote(jsonb,text,text,text)') as currency_quote,
  to_regprocedure('public.submit_currency_checkout_order(uuid,jsonb,jsonb,text,text,text,numeric)') as currency_submit;
