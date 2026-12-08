-- Run once after 20261208092013_admin_categories_collections.sql.
-- Keeps the original reorder endpoint compatible. The new endpoint saves and
-- returns the authoritative order/versions in one transaction and one request.
begin;
create function public.reorder_admin_categories_and_load(p_ids uuid[],p_expected jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  perform tawakkul_private.reorder_categories(p_ids,p_expected);
  return tawakkul_private.catalog_management();
end;
$$;
revoke all on function public.reorder_admin_categories_and_load(uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.reorder_admin_categories_and_load(uuid[],jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
