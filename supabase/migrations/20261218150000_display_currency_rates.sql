-- Display currencies (e.g. EUR) for the storefront.
--
-- Prices stay stored and charged in the store currency (the Shop catalog
-- currency, e.g. USD). A manager sets an exchange rate per extra currency;
-- shoppers may view prices converted with it. Checkout, orders, coupons and
-- delivery fees are unchanged and keep using the store currency.
--
-- No rate is seeded: the extra currency appears once a manager saves its rate.
begin;

create table public.currency_rates (
  base_currency text not null check (base_currency ~ '^[A-Z]{3}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- Units of `currency` for one unit of `base_currency`.
  rate numeric(14, 6) not null check (rate > 0 and rate <= 1000000),
  updated_at timestamptz not null default now(),
  primary key (base_currency, currency),
  check (currency <> base_currency)
);

-- Public read (rates are not secret); writes only through the manager RPC below.
alter table public.currency_rates enable row level security;
revoke all on table public.currency_rates from public, anon, authenticated;
grant select on table public.currency_rates to anon, authenticated;
create policy currency_rates_public_read on public.currency_rates
  for select to anon, authenticated using (true);

-- Saves (or, with a null rate, removes) the rate from the store currency to p_currency.
create function tawakkul_private.save_currency_rate(p_currency text, p_rate numeric)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  store_currency text;
begin
  if not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  select currency into store_currency from public.catalog_pages where slug = 'shop';
  if store_currency is null then
    raise exception 'Configure Shop currency first' using errcode = '22023';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' or p_currency = store_currency then
    raise exception 'Invalid currency' using errcode = '22023';
  end if;
  if p_rate is null then
    delete from public.currency_rates where base_currency = store_currency and currency = p_currency;
    return jsonb_build_object('baseCurrency', store_currency, 'currency', p_currency, 'rate', null);
  end if;
  if p_rate <= 0 or p_rate > 1000000 then
    raise exception 'Invalid rate' using errcode = '22023';
  end if;
  insert into public.currency_rates (base_currency, currency, rate, updated_at)
  values (store_currency, p_currency, round(p_rate, 6), now())
  on conflict (base_currency, currency)
  do update set rate = excluded.rate, updated_at = excluded.updated_at;
  return jsonb_build_object('baseCurrency', store_currency, 'currency', p_currency,
    'rate', round(p_rate, 6));
end;
$$;
revoke all on function tawakkul_private.save_currency_rate(text, numeric) from public, anon, authenticated;

create function public.save_currency_rate(p_currency text, p_rate numeric) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select tawakkul_private.save_currency_rate(p_currency, p_rate)
$$;
revoke all on function public.save_currency_rate(text, numeric) from public, anon, authenticated;
grant execute on function public.save_currency_rate(text, numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
