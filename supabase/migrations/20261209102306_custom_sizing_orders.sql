-- REVIEW, then run this whole file in Tawakkul's Supabase SQL Editor.
-- Requires existing product management and inventory migrations.
-- Creates pending order requests, NOT payment/shipping checkout. No stock is
-- reserved or deducted: staff must confirm availability before fulfillment.
-- Existing products, variants and inventory quantities are never rewritten.
begin;

-- These are size definitions only. Assign actual priced variants per product /
-- colour in the product editor. Existing S, M, L, XL variants stay untouched.
insert into public.sizes(name,sort_order) values ('S–M',10),('L–XL',20),('Custom Size',30)
on conflict(name) do nothing;

create table tawakkul_private.tailoring_orders (
  id uuid primary key default gen_random_uuid(),
  reference bigint generated always as identity unique,
  user_id uuid not null references auth.users(id),
  request_key uuid not null,
  customer_name text not null check (length(customer_name) between 1 and 120),
  phone text not null check (length(phone) between 1 and 40),
  address text not null check (length(address) between 1 and 500),
  created_at timestamptz not null default now(),
  unique(user_id,request_key)
);
create table tawakkul_private.tailoring_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references tawakkul_private.tailoring_orders(id),
  variant_id uuid not null references public.product_variants(id),
  product_name jsonb not null,
  color_name text not null,
  size_name text not null,
  quantity integer not null check (quantity between 1 and 99),
  unit_price numeric not null check (unit_price>=0),
  currency text not null,
  measurements jsonb,
  customer_notes text not null default '' check (length(customer_notes)<=1000),
  status text not null default 'submitted' check(status in ('submitted','under_review','awaiting_customer','approved','in_production','ready','completed','cancelled')),
  history jsonb not null default '[]'
);
create index tailoring_orders_user_idx on tawakkul_private.tailoring_orders(user_id);
create index tailoring_orders_date_idx on tawakkul_private.tailoring_orders(created_at desc,id);
create index tailoring_items_order_idx on tawakkul_private.tailoring_items(order_id);
alter table tawakkul_private.tailoring_orders enable row level security;
alter table tawakkul_private.tailoring_items enable row level security;
revoke all on tawakkul_private.tailoring_orders,tawakkul_private.tailoring_items from public,anon,authenticated;
revoke all on sequence tawakkul_private.tailoring_orders_reference_seq from public,anon,authenticated;

create function tawakkul_private.submit_tailoring_order(p_key uuid,p_contact jsonb,p_items jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare
  order_id uuid; order_ref bigint; entry jsonb; v record; m jsonb; metric record; custom boolean;
  q integer; available integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_key is null then raise exception 'Missing request key'; end if;
  -- Serialize retries, including concurrent clicks and uncertain network results.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_key::text,0));
  select reference into order_ref from tawakkul_private.tailoring_orders where user_id=auth.uid() and request_key=p_key;
  if found then return order_ref; end if;
  if jsonb_typeof(p_contact) is distinct from 'object' or
    length(trim(coalesce(p_contact->>'name',''))) not between 1 and 120 or
    length(trim(coalesce(p_contact->>'phone',''))) not between 1 and 40 or
    length(trim(coalesce(p_contact->>'address',''))) not between 1 and 500 or
    jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Invalid contact or items'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid item count'; end if;
  -- Lock products then variants consistently with the existing inventory editor.
  perform p.id from public.products p where p.id in (
    select x.product_id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e)
  ) order by p.id for update;
  perform x.id from public.product_variants x where x.id in
    (select (e->>'variant_id')::uuid from jsonb_array_elements(p_items) e) order by x.id for update;
  insert into tawakkul_private.tailoring_orders(user_id,request_key,customer_name,phone,address)
    values(auth.uid(),p_key,trim(p_contact->>'name'),trim(p_contact->>'phone'),trim(p_contact->>'address')) returning id,reference into order_id,order_ref;
  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object' or jsonb_typeof(entry->'quantity') is distinct from 'number'
      or (entry->>'quantity')::numeric<>trunc((entry->>'quantity')::numeric)
      or (entry->>'quantity')::numeric not between 1 and 99
      or jsonb_typeof(entry->'expected_price') is distinct from 'number'
      or jsonb_typeof(entry->'notes') is distinct from 'string' or length(entry->>'notes')>1000
      then raise exception 'Invalid line'; end if;
    q:=(entry->>'quantity')::integer;
    select x.*,p.name as product_name,p.currency,p.is_published as product_published,
      coalesce(c.name,'') as color_name,coalesce(s.name,'') as size_name,
      (x.color_id is null or c.is_active) as color_active,(x.size_id is null or s.is_active) as size_active
      into v from public.product_variants x join public.products p on p.id=x.product_id
      left join public.colors c on c.id=x.color_id left join public.sizes s on s.id=x.size_id
      where x.id=(entry->>'variant_id')::uuid;
    if not found then raise exception 'Variant unavailable'; end if;
    if not v.product_published or not v.is_published or not v.in_stock or not coalesce(v.color_active,false) or not coalesce(v.size_active,false)
      then raise exception 'Variant unavailable'; end if;
    if v.price<>(entry->>'expected_price')::numeric then raise exception 'Price changed. Review bag.'; end if;
    -- Check the aggregate requested quantity for each variant, including separate measurements.
    select physical-reserved into available from tawakkul_private.inventory_stock where variant_id=v.id;
    if found and available < (select sum((e->>'quantity')::integer) from jsonb_array_elements(p_items) e where (e->>'variant_id')::uuid=v.id)
      then raise exception 'Insufficient availability'; end if;
    custom:=lower(trim(v.size_name))='custom size';
    m:=entry->'measurements';
    if custom then
      if jsonb_typeof(m) is distinct from 'object' then raise exception 'Measurements required'; end if;
      if (select count(*) from jsonb_object_keys(m))<>8 then raise exception 'Invalid measurement fields'; end if;
      for metric in select * from (values ('height',50,250),('weight',10,350),('bust',20,250),('waist',20,250),
        ('hips',20,250),('shoulder',10,100),('sleeve',10,120),('length',20,220)) as limits(key,minimum,maximum) loop
        if jsonb_typeof(m->metric.key) is distinct from 'number' then raise exception 'Invalid measurement'; end if;
        if (m->>metric.key)::numeric not between metric.minimum and metric.maximum then raise exception 'Measurement out of range'; end if;
      end loop;
    elsif m is not null and m<>'null'::jsonb then raise exception 'Measurements only allowed for Custom Size';
    end if;
    insert into tawakkul_private.tailoring_items(order_id,variant_id,product_name,color_name,size_name,quantity,unit_price,currency,measurements,customer_notes,history)
      values(order_id,v.id,v.product_name,v.color_name,v.size_name,q,v.price,v.currency,case when custom then m else null end,trim(entry->>'notes'),
        jsonb_build_array(jsonb_build_object('status','submitted','at',now(),'note','')));
  end loop;
  return order_ref;
end;
$$;

create function tawakkul_private.list_tailoring_orders(p_page integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_page is null or p_page not between 1 and 100000 then raise exception 'Invalid page'; end if;
  return coalesce((select jsonb_agg(to_jsonb(o)-'user_id'-'request_key'||jsonb_build_object('items',
    (select coalesce(jsonb_agg(to_jsonb(i)-'variant_id'-'order_id' order by i.id),'[]') from tawakkul_private.tailoring_items i where i.order_id=o.id)) order by o.created_at desc,o.id)
    from (select * from tawakkul_private.tailoring_orders order by created_at desc,id limit 20 offset ((p_page::bigint-1)*20)) o),'[]');
end;
$$;

create function tawakkul_private.update_tailoring_request(p_id uuid,p_expected text,p_status text,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare current_status text;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_note is null or length(p_note)>1000 then raise exception 'Invalid note'; end if;
  select status into current_status from tawakkul_private.tailoring_items where id=p_id for update;
  if not found or current_status is distinct from p_expected then raise exception 'Request changed. Reload.' using errcode='40001'; end if;
  if current_status in ('completed','cancelled') then raise exception 'Request closed'; end if;
  if p_status is null or not (
    p_status=current_status or p_status='cancelled' or
    (current_status='submitted' and p_status='under_review') or
    (current_status='under_review' and p_status in ('awaiting_customer','approved')) or
    (current_status='awaiting_customer' and p_status='under_review') or
    (current_status='approved' and p_status='in_production') or
    (current_status='in_production' and p_status='ready') or
    (current_status='ready' and p_status='completed')) then raise exception 'Invalid workflow transition'; end if;
  if p_status=current_status and trim(p_note)='' then raise exception 'Add a note or change status'; end if;
  update tawakkul_private.tailoring_items set status=p_status,
    history=history||jsonb_build_array(jsonb_build_object('status',p_status,'at',now(),'note',trim(p_note),'staff',auth.uid())) where id=p_id;
end;
$$;

create function tawakkul_private.manage_catalog_options(p_kind text,p_option jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare option_id uuid;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if p_kind is null or p_kind not in ('colors','sizes') then raise exception 'Invalid option kind'; end if;
  if p_option is not null then
    if jsonb_typeof(p_option) is distinct from 'object' or length(trim(coalesce(p_option->>'name',''))) not between 1 and 80
      or jsonb_typeof(p_option->'is_active') is distinct from 'boolean' then raise exception 'Invalid option'; end if;
    option_id:=coalesce((p_option->>'id')::uuid,gen_random_uuid());
    if (p_kind='colors' and exists(select 1 from public.colors where id<>option_id and lower(trim(name))=lower(trim(p_option->>'name'))))
      or (p_kind='sizes' and exists(select 1 from public.sizes where id<>option_id and lower(trim(name))=lower(trim(p_option->>'name'))))
      then raise exception 'Option name already exists'; end if;
    if p_kind='colors' then
      if p_option->>'hex_code' is not null and p_option->>'hex_code' !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Invalid hex'; end if;
      insert into public.colors(id,name,hex_code,is_active) values(option_id,trim(p_option->>'name'),p_option->>'hex_code',(p_option->>'is_active')::boolean)
        on conflict(id) do update set name=excluded.name,hex_code=excluded.hex_code,is_active=excluded.is_active;
    else
      if jsonb_typeof(p_option->'sort_order') is distinct from 'number' or (p_option->>'sort_order')::numeric<>trunc((p_option->>'sort_order')::numeric)
        or (p_option->>'sort_order')::numeric not between 0 and 10000 then raise exception 'Invalid sort'; end if;
      -- Custom Size has semantic meaning in validation; keep its canonical name.
      if exists(select 1 from public.sizes where id=option_id and lower(trim(name))='custom size') and trim(p_option->>'name')<>'Custom Size'
        then raise exception 'Custom Size cannot be renamed'; end if;
      insert into public.sizes(id,name,sort_order,is_active) values(option_id,trim(p_option->>'name'),(p_option->>'sort_order')::integer,(p_option->>'is_active')::boolean)
        on conflict(id) do update set name=excluded.name,sort_order=excluded.sort_order,is_active=excluded.is_active;
    end if;
  end if;
  if p_kind='colors' then return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('sort_order',0) order by name,id) from public.colors c),'[]');
  else return coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('hex_code',null) order by sort_order,id) from public.sizes s),'[]'); end if;
end;
$$;

revoke all on function tawakkul_private.submit_tailoring_order(uuid,jsonb,jsonb),tawakkul_private.list_tailoring_orders(integer),
  tawakkul_private.update_tailoring_request(uuid,text,text,text),tawakkul_private.manage_catalog_options(text,jsonb) from public,anon,authenticated;
grant execute on function tawakkul_private.submit_tailoring_order(uuid,jsonb,jsonb),tawakkul_private.list_tailoring_orders(integer),
  tawakkul_private.update_tailoring_request(uuid,text,text,text),tawakkul_private.manage_catalog_options(text,jsonb) to authenticated;

create function public.submit_tailoring_order(p_key uuid,p_contact jsonb,p_items jsonb) returns bigint
language sql security invoker set search_path='' as $$ select tawakkul_private.submit_tailoring_order(p_key,p_contact,p_items) $$;
create function public.list_tailoring_orders(p_page integer default 1) returns jsonb
language sql stable security invoker set search_path='' as $$ select tawakkul_private.list_tailoring_orders(p_page) $$;
create function public.update_tailoring_request(p_id uuid,p_expected text,p_status text,p_note text) returns void
language sql security invoker set search_path='' as $$ select tawakkul_private.update_tailoring_request(p_id,p_expected,p_status,p_note) $$;
create function public.manage_catalog_options(p_kind text,p_option jsonb default null) returns jsonb
language sql security invoker set search_path='' as $$ select tawakkul_private.manage_catalog_options(p_kind,p_option) $$;
revoke all on function public.submit_tailoring_order(uuid,jsonb,jsonb),public.list_tailoring_orders(integer),
  public.update_tailoring_request(uuid,text,text,text),public.manage_catalog_options(text,jsonb) from public,anon,authenticated;
grant execute on function public.submit_tailoring_order(uuid,jsonb,jsonb),public.list_tailoring_orders(integer),
  public.update_tailoring_request(uuid,text,text,text),public.manage_catalog_options(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
