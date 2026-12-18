begin;

-- Admin-controlled variant order. The admin editor saves variants in the order
-- shown on screen; the storefront lists colours in that order (the first colour
-- is selected first and each colour shows the gallery image in the same position).
alter table public.product_variants add column if not exists sort_order integer not null default 0;

-- Keep today's admin order (SKU, then id) for existing products.
update public.product_variants v
set sort_order = ranked.position
from (
  select id, row_number() over (partition by product_id order by sku, id) as position
  from public.product_variants
) ranked
where ranked.id = v.id;

create index if not exists product_variants_product_order_idx
  on public.product_variants (product_id, sort_order);

do $patch$
declare
  definition text;
  -- Replaces exactly one occurrence, or stops the migration if the live
  -- definition differs from what this patch expects.
  old_text text;
begin
  -- 1) Admin save: persist the submitted array position.
  definition := pg_get_functiondef('tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean)'::regprocedure);
  old_text := 'insert into public.product_variants(id,product_id,sku,color_id,size_id,price,in_stock,is_published)';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected save_product variant insert definition';
  end if;
  definition := replace(definition, old_text,
    'insert into public.product_variants(id,product_id,sku,color_id,size_id,price,in_stock,is_published,sort_order)');

  old_text := 'price_value,(item->>''inStock'')::boolean,enabled)';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected save_product variant values definition';
  end if;
  definition := replace(definition, old_text,
    'price_value,(item->>''inStock'')::boolean,enabled,array_length(variant_ids,1))');

  old_text := 'price=excluded.price,in_stock=excluded.in_stock,is_published=excluded.is_published;';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected save_product variant upsert definition';
  end if;
  definition := replace(definition, old_text,
    'price=excluded.price,in_stock=excluded.in_stock,is_published=excluded.is_published,sort_order=excluded.sort_order;');
  execute definition;

  -- 2) Admin detail: return variants in saved order.
  definition := pg_get_functiondef('tawakkul_private.product_detail(uuid)'::regprocedure);
  old_text := '''enabled'',v.is_published) order by v.sku,v.id)';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected admin product_detail variant order';
  end if;
  execute replace(definition, old_text, '''enabled'',v.is_published) order by v.sort_order,v.sku,v.id)');

  -- 3) Storefront detail: colours follow the admin order; sizes keep size order within it.
  definition := pg_get_functiondef('public.get_product_detail(text,text)'::regprocedure);
  old_text := 'order by s.sort_order,co.name,v.id)';
  if (length(definition) - length(replace(definition, old_text, ''))) / length(old_text) <> 1 then
    raise exception 'Unexpected storefront variant order';
  end if;
  execute replace(definition, old_text,
    'order by (select min(x.sort_order) from public.product_variants x where x.product_id=v.product_id and x.is_published and x.color_id is not distinct from v.color_id),s.sort_order,co.name,v.id)');
end;
$patch$;

notify pgrst, 'reload schema';

commit;
