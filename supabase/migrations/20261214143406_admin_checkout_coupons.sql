-- Apply after 20261210110648_shopping_bag_checkout.sql.
-- Reuses the private coupon table and existing server-side checkout validation.
-- No coupon codes are seeded, no orders or historical prices are changed.
begin;

alter table tawakkul_private.checkout_discounts
  add column version bigint not null default 1 check (version > 0);

create function tawakkul_private.admin_coupons(p_search text,p_page integer,p_size integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_page is null or p_page not between 1 and 1000000 or p_size is null or p_size not in (10,20,50)
    or p_search is null or length(p_search)>40 then
    raise exception 'Invalid coupon query' using errcode='22023';
  end if;
  select jsonb_build_object(
    'total',(select count(*) from tawakkul_private.checkout_discounts where position(upper(btrim(p_search)) in code)>0),
    'items',coalesce((select jsonb_agg(to_jsonb(c) order by c.starts_at desc,c.code)
      from (select code,percentage,minimum_subtotal,currency,starts_at,ends_at,is_active,version
        from tawakkul_private.checkout_discounts where position(upper(btrim(p_search)) in code)>0
        order by starts_at desc,code limit p_size offset (p_page-1)*p_size) c),'[]'::jsonb),
    'currencies',coalesce((select jsonb_agg(currency order by currency) from
      (select distinct currency from public.checkout_delivery_methods where is_active) c),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create function tawakkul_private.save_coupon(p_code text,p_expected bigint,p_value jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare code_value text:=upper(btrim(p_code)); percentage_value numeric; minimum_value numeric;
  currency_value text; start_value timestamptz; end_value timestamptz; active_value boolean;
begin
  if not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if code_value is null or code_value !~ '^[A-Z0-9_-]{1,40}$'
    or jsonb_typeof(p_value) is distinct from 'object'
    or jsonb_typeof(p_value->'percentage') is distinct from 'number'
    or jsonb_typeof(p_value->'minimum_subtotal') is distinct from 'number'
    or jsonb_typeof(p_value->'currency') is distinct from 'string'
    or jsonb_typeof(p_value->'starts_at') is distinct from 'string'
    or jsonb_typeof(p_value->'is_active') is distinct from 'boolean'
    or (p_value->'ends_at' is distinct from 'null'::jsonb and jsonb_typeof(p_value->'ends_at') is distinct from 'string') then
    raise exception 'Invalid coupon' using errcode='22023';
  end if;
  percentage_value:=(p_value->>'percentage')::numeric;
  minimum_value:=(p_value->>'minimum_subtotal')::numeric;
  currency_value:=p_value->>'currency';
  start_value:=(p_value->>'starts_at')::timestamptz;
  end_value:=(p_value->>'ends_at')::timestamptz;
  active_value:=(p_value->>'is_active')::boolean;
  if percentage_value not between 0.01 and 100 or percentage_value<>round(percentage_value,2)
    or minimum_value not between 0 and 9999999999.99 or minimum_value<>round(minimum_value,2)
    or start_value is null or not isfinite(start_value)
    or (end_value is not null and (not isfinite(end_value) or end_value<=start_value))
    or currency_value !~ '^[A-Z]{3}$'
    or not exists (select 1 from public.checkout_delivery_methods where currency=currency_value and is_active) then
    raise exception 'Invalid coupon values' using errcode='22023';
  end if;
  if p_expected is null then
    insert into tawakkul_private.checkout_discounts(code,percentage,minimum_subtotal,currency,starts_at,ends_at,is_active)
      values(code_value,percentage_value,minimum_value,currency_value,start_value,end_value,active_value);
  else
    update tawakkul_private.checkout_discounts set percentage=percentage_value,minimum_subtotal=minimum_value,
      currency=currency_value,starts_at=start_value,ends_at=end_value,is_active=active_value,version=version+1
      where code=code_value and version=p_expected;
    if not found then raise exception 'Coupon changed. Reload and retry.' using errcode='40001'; end if;
  end if;
end;
$$;

revoke all on function tawakkul_private.admin_coupons(text,integer,integer),tawakkul_private.save_coupon(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.admin_coupons(text,integer,integer),tawakkul_private.save_coupon(text,bigint,jsonb) to authenticated;

create function public.get_admin_coupons(p_search text default '',p_page integer default 1,p_size integer default 10)
returns jsonb language sql stable security invoker set search_path='' as $$
  select tawakkul_private.admin_coupons(p_search,p_page,p_size)
$$;
create function public.save_admin_coupon(p_code text,p_expected bigint,p_value jsonb)
returns void language sql security invoker set search_path='' as $$
  select tawakkul_private.save_coupon(p_code,p_expected,p_value)
$$;
revoke all on function public.get_admin_coupons(text,integer,integer),public.save_admin_coupon(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.get_admin_coupons(text,integer,integer),public.save_admin_coupon(text,bigint,jsonb) to authenticated;
-- Autofill only the signed-in customer's latest checkout address; never expose
-- another customer's orders or reuse order-specific delivery notes.
create index checkout_customer_contact_idx on tawakkul_private.tailoring_orders(user_id,created_at desc,id desc)
  where checkout_contact is not null;
create function tawakkul_private.saved_checkout_contact()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare contact jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select jsonb_build_object(
    'name',coalesce(checkout_contact->>'name',''), 'email',coalesce(checkout_contact->>'email',''),
    'phone',coalesce(checkout_contact->>'phone',''), 'address',coalesce(checkout_contact->>'address',''),
    'apartment',coalesce(checkout_contact->>'apartment',''), 'city',coalesce(checkout_contact->>'city',''),
    'region',coalesce(checkout_contact->>'region',''), 'postal',coalesce(checkout_contact->>'postal',''),
    'country',coalesce(checkout_contact->>'country','')
  ) into contact from tawakkul_private.tailoring_orders
    where user_id=auth.uid() and checkout_contact is not null order by created_at desc,id desc limit 1;
  return contact;
end;
$$;
revoke all on function tawakkul_private.saved_checkout_contact() from public,anon,authenticated;
grant execute on function tawakkul_private.saved_checkout_contact() to authenticated;
create function public.get_saved_checkout_contact()
returns jsonb language sql stable security invoker set search_path='' as $$ select tawakkul_private.saved_checkout_contact() $$;
revoke all on function public.get_saved_checkout_contact() from public,anon,authenticated;
grant execute on function public.get_saved_checkout_contact() to authenticated;
notify pgrst,'reload schema';
commit;
