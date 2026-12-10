-- Reusable measurement references. Never inserts or updates product sizes, variants or stock.
-- Review and apply to Tawakkul only, after the existing product-management migrations.
begin;
create table public.size_guides (
  id uuid primary key,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  is_published boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
create table public.size_guide_categories (
  category_id uuid primary key references public.categories(id) on delete cascade,
  guide_id uuid not null references public.size_guides(id) on delete cascade
);
create table public.size_guide_products (
  product_id uuid primary key references public.products(id) on delete cascade,
  guide_id uuid not null references public.size_guides(id) on delete cascade
);
create index on public.size_guide_categories(guide_id);
create index on public.size_guide_products(guide_id);
alter table public.size_guides enable row level security;
alter table public.size_guide_categories enable row level security;
alter table public.size_guide_products enable row level security;
revoke all on public.size_guides, public.size_guide_categories, public.size_guide_products from public, anon, authenticated;
grant select on public.size_guides, public.size_guide_categories, public.size_guide_products to anon, authenticated;
create policy "Published measurement guides" on public.size_guides for select to anon, authenticated using (is_published);
create policy "Managers read measurement drafts" on public.size_guides for select to authenticated using ((select tawakkul_private.is_product_manager()));
create policy "Published category guide assignments" on public.size_guide_categories for select to anon, authenticated
  using (exists(select 1 from public.size_guides g where g.id=guide_id and g.is_published)
    and exists(select 1 from public.categories c where c.id=category_id and c.is_active));
create policy "Published product guide assignments" on public.size_guide_products for select to anon, authenticated
  using (exists(select 1 from public.size_guides g where g.id=guide_id and g.is_published)
    and exists(select 1 from public.products p where p.id=product_id and p.is_published));
create policy "Managers read category guide assignments" on public.size_guide_categories for select to authenticated using ((select tawakkul_private.is_product_manager()));
create policy "Managers read product guide assignments" on public.size_guide_products for select to authenticated using ((select tawakkul_private.is_product_manager()));

create function tawakkul_private.size_guide_json(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',g.id,'content',g.content,'published',g.is_published,'version',g.updated_at,
    'categories',coalesce((select jsonb_agg(category_id order by category_id) from public.size_guide_categories where guide_id=g.id),'[]'::jsonb),
    'products',coalesce((select jsonb_agg(product_id order by product_id) from public.size_guide_products where guide_id=g.id),'[]'::jsonb))
  from public.size_guides g where g.id=p_id
$$;
revoke all on function tawakkul_private.size_guide_json(uuid) from public, anon, authenticated;
grant execute on function tawakkul_private.size_guide_json(uuid) to authenticated;

create function tawakkul_private.admin_size_guides() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  return jsonb_build_object(
    'guides',coalesce((select jsonb_agg(tawakkul_private.size_guide_json(id) order by content->'title'->>'en',id) from public.size_guides),'[]'::jsonb),
    'categories',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',name) order by sort_order,id) from public.categories),'[]'::jsonb),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',coalesce(nullif(name->>'en',''),name->>'ar',slug) || ' · ' || slug) order by slug,id) from public.products),'[]'::jsonb)
  );
end $$;
revoke all on function tawakkul_private.admin_size_guides() from public, anon, authenticated;
grant execute on function tawakkul_private.admin_size_guides() to authenticated;
create function public.get_admin_size_guides() returns jsonb
language sql stable security invoker set search_path='' as $$ select tawakkul_private.admin_size_guides() $$;
revoke all on function public.get_admin_size_guides() from public, anon, authenticated;
grant execute on function public.get_admin_size_guides() to authenticated;

create function tawakkul_private.save_size_guide(p_id uuid,p_expected timestamptz,p_guide jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  existing public.size_guides%rowtype;
  c jsonb; item jsonb; pair jsonb; v jsonb; field text; n text; published boolean;
  ids text[]; labels text[] := '{}'; category_ids uuid[]; product_ids uuid[];
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_id is null then raise exception 'Guide id required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,791));
  select * into existing from public.size_guides where id=p_id for update;
  if (found and (p_expected is null or existing.updated_at<>p_expected)) or (not found and p_expected is not null) then
    raise exception 'Guide changed elsewhere' using errcode='40001';
  end if;
  if jsonb_typeof(p_guide) is distinct from 'object' or octet_length(p_guide::text)>500000
    or jsonb_typeof(p_guide->'published') is distinct from 'boolean'
    or jsonb_typeof(p_guide->'categories') is distinct from 'array'
    or jsonb_typeof(p_guide->'products') is distinct from 'array'
    then raise exception 'Invalid guide' using errcode='22023'; end if;
  c := p_guide->'content'; published := (p_guide->>'published')::boolean;
  if jsonb_typeof(c) is distinct from 'object'
    or coalesce(c->>'unit','') not in ('cm','in') or coalesce(c->>'basis','') not in ('body','garment')
    or jsonb_typeof(c->'image') is distinct from 'string' or length(c->>'image')>2048
    or (c->>'image'<>'' and c->>'image' !~ '^https://[^[:space:]]+$')
    or jsonb_typeof(c->'columns') is distinct from 'array' or jsonb_typeof(c->'rows') is distinct from 'array'
    then raise exception 'Invalid measurements' using errcode='22023'; end if;
  foreach field in array array['title','instructions'] loop
    pair := c->field;
    if jsonb_typeof(pair) is distinct from 'object' then raise exception 'Invalid text' using errcode='22023'; end if;
    foreach n in array array['en','ar'] loop
      if jsonb_typeof(pair->n) is distinct from 'string' or length(pair->>n)>(case when field='title' then 200 else 10000 end)
        then raise exception 'Invalid text' using errcode='22023'; end if;
    end loop;
  end loop;
  if btrim(c->'title'->>'en')='' and btrim(c->'title'->>'ar')='' then raise exception 'Title required' using errcode='22023'; end if;
  if jsonb_array_length(c->'columns')>12 or jsonb_array_length(c->'rows')>100
    or (published and (jsonb_array_length(c->'columns')=0 or jsonb_array_length(c->'rows')=0))
    then raise exception 'Invalid table dimensions' using errcode='22023'; end if;
  ids := '{}';
  for item in select value from jsonb_array_elements(c->'columns') loop
    if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or item->>'id'=any(ids) then raise exception 'Invalid column id' using errcode='22023'; end if;
    ids := array_append(ids,item->>'id'); pair := item->'title';
    if jsonb_typeof(pair) is distinct from 'object' or jsonb_typeof(pair->'en') is distinct from 'string'
      or jsonb_typeof(pair->'ar') is distinct from 'string' or length(pair->>'en')>200 or length(pair->>'ar')>200
      or (btrim(pair->>'en')='' and btrim(pair->>'ar')='') then raise exception 'Column title required' using errcode='22023'; end if;
  end loop;
  ids := '{}';
  for item in select value from jsonb_array_elements(c->'rows') loop
    if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$'
      or item->>'id'=any(ids) or jsonb_typeof(item->'label') is distinct from 'string'
      or length(btrim(item->>'label')) not between 1 and 50 or lower(btrim(item->>'label'))=any(labels)
      or jsonb_typeof(item->'values') is distinct from 'array'
      then raise exception 'Invalid size row' using errcode='22023'; end if;
    ids := array_append(ids,item->>'id'); labels := array_append(labels,lower(btrim(item->>'label')));
    if jsonb_array_length(item->'values')<>jsonb_array_length(c->'columns') then raise exception 'Missing cells' using errcode='22023'; end if;
    for v in select value from jsonb_array_elements(item->'values') loop
      if v='null'::jsonb and not published then continue; end if;
      if jsonb_typeof(v) is distinct from 'number' then raise exception 'Numeric measurement required' using errcode='22023'; end if;
      if (v::text)::numeric<0.001 or (v::text)::numeric>10000 then raise exception 'Invalid measurement' using errcode='22023'; end if;
    end loop;
  end loop;
  select coalesce(array_agg(value::uuid),'{}'::uuid[]) into category_ids from jsonb_array_elements_text(p_guide->'categories');
  select coalesce(array_agg(value::uuid),'{}'::uuid[]) into product_ids from jsonb_array_elements_text(p_guide->'products');
  if exists(select 1 from unnest(category_ids) t(id) where id is null or not exists(select 1 from public.categories c where c.id=t.id))
    or exists(select 1 from unnest(product_ids) t(id) where id is null or not exists(select 1 from public.products p where p.id=t.id))
    then raise exception 'Invalid assignment' using errcode='22023'; end if;
  insert into public.size_guides(id,content,is_published) values(p_id,c,published)
  on conflict(id) do update set content=excluded.content,is_published=excluded.is_published,updated_at=clock_timestamp();
  delete from public.size_guide_categories where guide_id=p_id;
  delete from public.size_guide_products where guide_id=p_id;
  -- Unique targets reject accidental reassignment from another guide; the transaction rolls back.
  insert into public.size_guide_categories(category_id,guide_id) select distinct id,p_id from unnest(category_ids) t(id);
  insert into public.size_guide_products(product_id,guide_id) select distinct id,p_id from unnest(product_ids) t(id);
  return tawakkul_private.size_guide_json(p_id);
end $$;
revoke all on function tawakkul_private.save_size_guide(uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function tawakkul_private.save_size_guide(uuid,timestamptz,jsonb) to authenticated;
create function public.save_admin_size_guide(p_id uuid,p_expected timestamptz,p_guide jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select tawakkul_private.save_size_guide(p_id,p_expected,p_guide) $$;
revoke all on function public.save_admin_size_guide(uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.save_admin_size_guide(uuid,timestamptz,jsonb) to authenticated;

create function tawakkul_private.delete_size_guide(p_id uuid,p_expected timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare existing public.size_guides%rowtype;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,791));
  select * into existing from public.size_guides where id=p_id for update;
  if not found or p_expected is null or existing.updated_at<>p_expected then raise exception 'Guide changed elsewhere' using errcode='40001'; end if;
  delete from public.size_guides where id=p_id;
end $$;
revoke all on function tawakkul_private.delete_size_guide(uuid,timestamptz) from public, anon, authenticated;
grant execute on function tawakkul_private.delete_size_guide(uuid,timestamptz) to authenticated;
create function public.delete_admin_size_guide(p_id uuid,p_expected timestamptz) returns void
language sql security invoker set search_path='' as $$ select tawakkul_private.delete_size_guide(p_id,p_expected) $$;
revoke all on function public.delete_admin_size_guide(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.delete_admin_size_guide(uuid,timestamptz) to authenticated;

-- Invoker permissions preserve the catalog's existing product visibility policies.
-- A published direct product guide wins over the published category guide.
create function public.get_size_guides(p_product uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  with target as (
    select p.id,p.category_id from public.products p join public.categories c on c.id=p.category_id and c.is_active
    where p.id=p_product and p.is_published
  ), direct as (
    select a.guide_id from public.size_guide_products a join target p on p.id=a.product_id
    join public.size_guides g on g.id=a.guide_id and g.is_published
  ), chosen as (
    select guide_id from direct
    union all
    select a.guide_id from public.size_guide_categories a join target p on p.category_id=a.category_id
    where not exists(select 1 from direct)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'content',g.content,'published',true,'version',g.updated_at)
    order by g.content->'title'->>'en',g.id),'[]'::jsonb)
  from public.size_guides g where g.is_published and (p_product is null or g.id in (select guide_id from chosen))
$$;
revoke all on function public.get_size_guides(uuid) from public, anon, authenticated;
grant execute on function public.get_size_guides(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
