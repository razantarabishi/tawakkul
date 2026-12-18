-- Stock quantity controls colour/size availability.
-- Requires 20261218120000_color_size_inventory.sql.
--
--   quantity > reserved  -> the colour/size is purchasable
--   quantity = reserved  -> the colour/size is sold out (0 available)
-- A restock above 0 makes it purchasable again. Every path that changes a balance
-- (product editor, inventory screen, checkout) goes through inventory_stock, so a
-- trigger there keeps product_variants.in_stock in step with the real quantity.
begin;

create function tawakkul_private.sync_variant_availability() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.product_variants set in_stock=new.physical>new.reserved
    where id=new.variant_id and in_stock is distinct from (new.physical>new.reserved);
  return null;
end;
$$;
revoke all on function tawakkul_private.sync_variant_availability() from public,anon,authenticated;
create trigger inventory_stock_availability
  after insert or update of physical,reserved on tawakkul_private.inventory_stock
  for each row execute function tawakkul_private.sync_variant_availability();

-- Bring every counted variant in line with its balance now.
update public.product_variants v set in_stock=s.physical>s.reserved
from tawakkul_private.inventory_stock s
where s.variant_id=v.id and v.in_stock is distinct from (s.physical>s.reserved);

-- The earlier tailoring-order endpoint checks availability but never deducts stock,
-- so repeated calls could buy past the quantity. The storefront uses
-- submit_checkout_order, which deducts atomically; close the old entry point.
revoke execute on function public.submit_tailoring_order(uuid,jsonb,jsonb) from public,anon,authenticated;

-- Live availability of a published product's colour/size variants (not cached by
-- the storefront). Only yes/no per variant is returned; exact counts stay private.
create function tawakkul_private.product_availability(p_product_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,
      'inStock',x.in_stock and (s.variant_id is null or s.physical>s.reserved)) order by x.id),'[]')
  from public.product_variants x join public.products p on p.id=x.product_id
  left join tawakkul_private.inventory_stock s on s.variant_id=x.id
  where x.product_id=p_product_id and x.is_published and p.is_published
$$;
revoke all on function tawakkul_private.product_availability(uuid) from public,anon,authenticated;
create function public.get_product_availability(p_product_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$ select tawakkul_private.product_availability(p_product_id) $$;
revoke all on function public.get_product_availability(uuid) from public,anon,authenticated;
grant execute on function public.get_product_availability(uuid) to anon,authenticated;

notify pgrst,'reload schema';
commit;
