-- Include the current linked product photo in the existing manager-only response.
-- Preserves order snapshots, pagination, authorization and the public RPC signature.
-- No order records, RLS policies or grants are changed.
create or replace function tawakkul_private.list_tailoring_orders(p_page integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 then
    raise exception 'Invalid page';
  end if;
  return coalesce((
    select jsonb_agg(
      to_jsonb(o)-'user_id'-'request_key' || jsonb_build_object('items', (
        select coalesce(jsonb_agg(
          (to_jsonb(i)-'variant_id'-'order_id') || jsonb_build_object('image_url', (
            select coalesce(p.image_url, (
              select photo.url from public.product_images photo
              where photo.product_id=p.id and photo.url is not null
              order by photo.sort_order,photo.id limit 1
            ))
            from public.product_variants v
            join public.products p on p.id=v.product_id
            where v.id=i.variant_id
          )) order by i.id
        ), '[]'::jsonb)
        from tawakkul_private.tailoring_items i where i.order_id=o.id
      )) order by o.created_at desc,o.id
    )
    from (
      select * from tawakkul_private.tailoring_orders
      order by created_at desc,id limit 20 offset ((p_page::bigint-1)*20)
    ) o
  ), '[]'::jsonb);
end;
$$;
