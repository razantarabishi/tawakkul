-- Run after the existing admin catalog/product management migrations.
-- Adds collection editing fields, protected RPCs, ordered manual membership and
-- category/new-arrival automatic rules. No sample products or public write grants.
begin;
alter table public.collections
  add column is_featured boolean not null default false,
  add column editorial jsonb not null default '{"en":"","ar":""}',
  add column campaign_images jsonb not null default '[]',
  add column seo_title jsonb not null default '{"en":"","ar":""}',
  add column seo_description jsonb not null default '{"en":"","ar":""}',
  add column selection_mode text not null default 'manual' check(selection_mode in ('manual','automatic')),
  add column rule_category_id uuid references public.categories(id),
  add column rule_new_arrivals boolean not null default false,
  add column updated_at timestamptz;
alter table public.collection_products add column sort_order integer not null default 0;
-- Preserve the existing homepage curation rather than guessing Featured flags.
update public.collections c set is_featured=exists(select 1 from public.home_collections h where h.collection_id=c.id and h.is_published);

-- Enrich the existing snapshot without exposing any new drafts to public reads.
do $patch$
declare f text; old_clause text := '''version'',md5(jsonb_build_array(to_jsonb(c),to_jsonb(p))::text))';
begin
  f:=pg_get_functiondef('tawakkul_private.catalog_management()'::regprocedure);
  if strpos(f,old_clause)=0 then raise exception 'Unexpected catalog_management definition'; end if;
  execute replace(f,old_clause,'''featured'',c.is_featured,''updatedAt'',c.updated_at,''automatic'',c.selection_mode=''automatic'','||old_clause);
end;
$patch$;

create function tawakkul_private.collection_editor(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb; item jsonb;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  snapshot:=tawakkul_private.catalog_management();
  if p_id is not null then
    select entry into item from jsonb_array_elements(snapshot->'collections') entry where entry->>'id'=p_id::text;
    if item is null then raise exception 'Collection no longer exists' using errcode='22023'; end if;
    select item||jsonb_build_object('editorial',c.editorial,'campaignImages',c.campaign_images,
      'seoTitle',c.seo_title,'seoDescription',c.seo_description,'displayOrder',c.sort_order,
      'ruleCategoryId',c.rule_category_id,'ruleNewArrivals',c.rule_new_arrivals)
    into item from public.collections c where c.id=p_id;
  end if;
  return jsonb_build_object('collection',item,'categories',snapshot->'categories',
    'membershipVersion',md5(coalesce((select jsonb_agg(jsonb_build_array(cp.product_id,cp.sort_order) order by cp.product_id)::text from public.collection_products cp where cp.collection_id=p_id),'[]')),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'imageUrl',p.image_url,
      'currency',p.currency,'published',p.is_published,'price',(select min(price) from public.product_variants where product_id=p.id),
      'available',exists(select 1 from public.product_variants v where v.product_id=p.id and v.is_published and v.in_stock))
      order by cp.sort_order,p.id) from public.collection_products cp join public.products p on p.id=cp.product_id where cp.collection_id=p_id),'[]'));
end;
$$;

-- Owner-only helpers used by trusted write functions and table triggers.
create function tawakkul_private.sync_collection(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare c record; removed integer; added integer;
begin
  select co.*,pg.currency into c from public.collections co join public.catalog_pages pg on pg.slug=co.page_slug where co.id=p_id;
  if not found or c.selection_mode<>'automatic' then return; end if;
  delete from public.collection_products cp where cp.collection_id=p_id and not exists(
    select 1 from public.products p where p.id=cp.product_id and p.currency=c.currency
      and (c.rule_category_id is null or p.category_id=c.rule_category_id)
      and (not c.rule_new_arrivals or p.is_new_arrival));
  get diagnostics removed=row_count;
  insert into public.collection_products(collection_id,product_id,sort_order)
    select p_id,p.id,p.featured_order from public.products p where p.currency=c.currency
      and (c.rule_category_id is null or p.category_id=c.rule_category_id)
      and (not c.rule_new_arrivals or p.is_new_arrival) on conflict(collection_id,product_id) do nothing;
  get diagnostics added=row_count;
  if removed+added>0 then update public.collections set updated_at=clock_timestamp() where id=p_id; end if;
end;
$$;
create function tawakkul_private.sync_product_collections() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  for target in select id from public.collections where selection_mode='automatic' loop
    perform tawakkul_private.sync_collection(target);
  end loop;
  return new;
end;
$$;
revoke all on function tawakkul_private.sync_collection(uuid),tawakkul_private.sync_product_collections() from public,anon,authenticated;
create trigger sync_automatic_collection_membership after insert or update of category_id,is_new_arrival,currency on public.products
for each row execute function tawakkul_private.sync_product_collections();

create function tawakkul_private.save_collection_editor(p_id uuid,p_expected text,p_membership text,p_value jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.collections%rowtype; page public.catalog_pages%rowtype; ids uuid[]; field text; bound integer; actual text;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_id is null or p_value is null or jsonb_typeof(p_value)<>'object' or octet_length(p_value::text)>200000 then
    raise exception 'Invalid collection' using errcode='22023'; end if;
  foreach field in array array['editorial','seoTitle','seoDescription'] loop
    bound:=case field when 'editorial' then 20000 when 'seoTitle' then 200 else 160 end;
    if jsonb_typeof(p_value->field) is distinct from 'object'
      or jsonb_typeof(p_value->field->'en') is distinct from 'string' or jsonb_typeof(p_value->field->'ar') is distinct from 'string'
      or length(p_value->field->>'en')>bound or length(p_value->field->>'ar')>bound then raise exception 'Invalid collection text' using errcode='22023'; end if;
  end loop;
  if jsonb_typeof(p_value->'featured') is distinct from 'boolean' or jsonb_typeof(p_value->'automatic') is distinct from 'boolean'
    or jsonb_typeof(p_value->'ruleNewArrivals') is distinct from 'boolean'
    or jsonb_typeof(p_value->'displayOrder') is distinct from 'number'
    or (p_value->>'displayOrder') !~ '^[0-9]{1,7}$' or (p_value->>'displayOrder')::integer>1000000
    or jsonb_typeof(p_value->'campaignImages') is distinct from 'array' or jsonb_array_length(p_value->'campaignImages')>8
    or jsonb_typeof(p_value->'productIds') is distinct from 'array' or jsonb_array_length(p_value->'productIds')>200 then
    raise exception 'Invalid collection settings' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_value->'campaignImages') e where jsonb_typeof(e)<>'string'
    or length(e #>> '{}')>2048 or (e #>> '{}') !~ '^https://[^[:space:]]+$')
    or (select count(distinct value) from jsonb_array_elements_text(p_value->'campaignImages'))<>jsonb_array_length(p_value->'campaignImages') then
    raise exception 'Invalid campaign images' using errcode='22023'; end if;
  if nullif(p_value->>'ruleCategoryId','') is not null and not exists(select 1 from public.categories where id=(p_value->>'ruleCategoryId')::uuid) then
    raise exception 'Invalid rule category' using errcode='22023'; end if;
  if (p_value->>'automatic')::boolean and nullif(p_value->>'ruleCategoryId','') is null and not (p_value->>'ruleNewArrivals')::boolean then
    raise exception 'Automatic collection needs a rule' using errcode='22023'; end if;
  -- Serializes membership changes with the existing product-save transaction.
  lock table public.collection_products in share row exclusive mode;
  select * into c from public.collections where id=p_id;
  if found then
    select md5(coalesce(jsonb_agg(jsonb_build_array(cp.product_id,cp.sort_order) order by cp.product_id)::text,'[]')) into actual
      from public.collection_products cp where cp.collection_id=p_id;
    if p_membership is null or p_membership<>actual then raise exception 'COLLECTION_MEMBERSHIP_CONFLICT' using errcode='40001'; end if;
  end if;
  perform tawakkul_private.save_collection(p_id,p_expected,p_value);
  select pg.* into strict page from public.catalog_pages pg join public.collections co on co.page_slug=pg.slug where co.id=p_id;
  select coalesce(array_agg(value::uuid),'{}') into ids from jsonb_array_elements_text(p_value->'productIds');
  if (select count(distinct i) from unnest(ids) i)<>cardinality(ids)
    or exists(select 1 from unnest(ids) i where not exists(select 1 from public.products p where p.id=i and p.currency=page.currency)) then
    raise exception 'Invalid product membership or currency' using errcode='22023'; end if;
  update public.collections set is_featured=(p_value->>'featured')::boolean,editorial=p_value->'editorial',campaign_images=p_value->'campaignImages',
    seo_title=p_value->'seoTitle',seo_description=p_value->'seoDescription',sort_order=(p_value->>'displayOrder')::integer,
    selection_mode=case when (p_value->>'automatic')::boolean then 'automatic' else 'manual' end,
    rule_category_id=nullif(p_value->>'ruleCategoryId','')::uuid,rule_new_arrivals=(p_value->>'ruleNewArrivals')::boolean,updated_at=clock_timestamp() where id=p_id;
  if (p_value->>'automatic')::boolean then
    perform tawakkul_private.sync_collection(p_id);
  else
    delete from public.collection_products where collection_id=p_id and not(product_id=any(ids));
    insert into public.collection_products(collection_id,product_id,sort_order)
      select p_id,i.id,(i.position-1)::integer from unnest(ids) with ordinality i(id,position)
      on conflict(collection_id,product_id) do update set sort_order=excluded.sort_order;
  end if;
  if (p_value->>'featured')::boolean then
    insert into public.home_collections(collection_id,sort_order,is_published)
      values(p_id,(p_value->>'displayOrder')::integer,(p_value->>'published')::boolean)
      on conflict(collection_id) do update set sort_order=excluded.sort_order,is_published=excluded.is_published;
  else
    update public.home_collections set is_published=false where collection_id=p_id;
  end if;
  return tawakkul_private.collection_editor(p_id);
end;
$$;
revoke all on function tawakkul_private.collection_editor(uuid),tawakkul_private.save_collection_editor(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.collection_editor(uuid),tawakkul_private.save_collection_editor(uuid,text,text,jsonb) to authenticated;
create function public.get_admin_collection_editor(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$ select tawakkul_private.collection_editor(p_id) $$;
create function public.save_admin_collection_editor(p_id uuid,p_expected text,p_membership text,p_value jsonb) returns jsonb language sql security invoker set search_path='' as $$ select tawakkul_private.save_collection_editor(p_id,p_expected,p_membership,p_value) $$;
revoke all on function public.get_admin_collection_editor(uuid),public.save_admin_collection_editor(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.get_admin_collection_editor(uuid),public.save_admin_collection_editor(uuid,text,text,jsonb) to authenticated;
-- Product saves retain rule-managed memberships and allow publishing products
-- whose category/new-arrival fields match a published automatic collection.
do $patch$
declare f text; old_clause text; replacement text;
begin
  f:=pg_get_functiondef('tawakkul_private.product_options()'::regprocedure);
  old_clause:='''active'',c.is_active and p.is_published';
  if strpos(f,old_clause)=0 then raise exception 'Unexpected product_options definition'; end if;
  execute replace(f,old_clause,old_clause||',''automatic'',c.selection_mode=''automatic'',''ruleCategoryId'',c.rule_category_id,''ruleNewArrivals'',c.rule_new_arrivals');
  f:=pg_get_functiondef('tawakkul_private.save_product(uuid,timestamptz,jsonb,boolean)'::regprocedure);
  old_clause:='where c.id=any(collection_ids) and c.audience=''women''';
  replacement:='where (c.id=any(collection_ids) or (c.selection_mode=''automatic'' and (c.rule_category_id is null or c.rule_category_id=category) and (not c.rule_new_arrivals or (p_product->>''isNewArrival'')::boolean))) and c.audience=''women''';
  if strpos(f,old_clause)=0 then raise exception 'Unexpected product publish requirements'; end if;
  f:=replace(f,old_clause,replacement);
  old_clause:='delete from public.collection_products where product_id=p_id and not(collection_id=any(collection_ids));';
  if strpos(f,old_clause)=0 then raise exception 'Unexpected product membership deletion'; end if;
  f:=replace(f,old_clause,'delete from public.collection_products cp where cp.product_id=p_id and not(cp.collection_id=any(collection_ids)) and exists(select 1 from public.collections c where c.id=cp.collection_id and c.selection_mode=''manual'');');
  old_clause:='select p_id,i from unnest(collection_ids) i on conflict do nothing';
  if strpos(f,old_clause)=0 then raise exception 'Unexpected product membership insertion'; end if;
  f:=replace(f,old_clause,'select p_id,i from unnest(collection_ids) i join public.collections c on c.id=i where c.selection_mode=''manual'' on conflict do nothing');
  execute f;
end;
$patch$;

-- Existing customer endpoint gains saved editorial/media/SEO content and uses
-- per-collection product order only when the customer selects Featured sorting.
do $patch$
declare f text; old_clause text;
begin
  f:=pg_get_functiondef('public.get_catalog(text,text,jsonb,text,integer)'::regprocedure);
  old_clause:='case when sort_code=''featured'' then e.featured_order end';
  if strpos(f,old_clause)=0 then raise exception 'Unexpected catalog Featured sort'; end if;
  f:=replace(f,old_clause,'case when sort_code=''featured'' then coalesce((select cp.sort_order from public.collection_products cp join public.collections c on c.id=cp.collection_id where cp.product_id=e.id and c.page_slug=cfg.slug),e.featured_order) end');
  if strpos(f,'  return result;')=0 then raise exception 'Unexpected catalog return'; end if;
  f:=replace(f,'  return result;', $replacement$
  result:=result||coalesce((select jsonb_build_object('editorial',public.catalog_text(c.editorial,locale),
    'campaign_images',c.campaign_images,'seo_title',public.catalog_text(c.seo_title,locale),
    'seo_description',public.catalog_text(c.seo_description,locale)) from public.collections c where c.page_slug=cfg.slug and c.is_active),'{}'::jsonb);
  return result;$replacement$);
  execute f;
end;
$patch$;
alter table public.collections add constraint automatic_collection_requires_rule check(selection_mode='manual' or rule_category_id is not null or rule_new_arrivals);
notify pgrst, 'reload schema';
commit;
-- Validate in staging before production: anonymous/customer editor RPC calls denied;
-- manager draft/publish, ordered products, concurrent membership conflict, rule changes,
-- product edits updating automatic membership, featured homepage placement and SEO.
