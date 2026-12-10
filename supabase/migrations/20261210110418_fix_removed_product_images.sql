begin;

-- Removing a gallery image must clear its URL as well as unpublish it.
-- The admin detail RPC intentionally includes unpublished images so that
-- disabling a gallery item does not remove it from the editor.
-- Keep the row and Storage object; this only removes the catalog association.
do $patch$
declare
  definition text;
  old_clause constant text := 'update public.product_images set is_published=false where product_id=p_id and not(id=any(image_ids));';
begin
  definition := pg_get_functiondef('tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean)'::regprocedure);
  if strpos(definition, old_clause) = 0 then
    raise exception 'Unexpected product image removal definition';
  end if;
  execute replace(definition, old_clause,
    'update public.product_images set url=null,is_published=false where product_id=p_id and not(id=any(image_ids));');
end;
$patch$;

commit;
