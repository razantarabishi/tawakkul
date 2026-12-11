-- Review and apply to Tawakkul's database. Does not modify store data or RLS.
-- Counts all products/orders and individual custom-measurement requests,
-- including closed requests, matching the unfiltered management lists.
begin;

create function tawakkul_private.admin_navigation_counts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'products', (select count(*) from public.products),
    'orders', (select count(*) from tawakkul_private.tailoring_orders),
    'customSizing', (select count(*) from tawakkul_private.tailoring_items where measurements is not null)
  );
end;
$$;
revoke all on function tawakkul_private.admin_navigation_counts() from public, anon, authenticated;
grant execute on function tawakkul_private.admin_navigation_counts() to authenticated;

create function public.get_admin_navigation_counts()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select tawakkul_private.admin_navigation_counts() $$;
revoke all on function public.get_admin_navigation_counts() from public, anon, authenticated;
grant execute on function public.get_admin_navigation_counts() to authenticated;

commit;
