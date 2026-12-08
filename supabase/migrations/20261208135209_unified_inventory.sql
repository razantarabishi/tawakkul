-- Run the entire file in Tawakkul's SQL Editor after review.
-- No existing quantities are inferred from in_stock. Missing balances mean NOT COUNTED.
-- Reserved units are manually managed; this does not implement order reservations.
-- Exact counts/cost/history stay private. Existing public variant columns are unchanged.
begin;

create table tawakkul_private.inventory_stock (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  physical integer not null check (physical between 0 and 1000000000),
  reserved integer not null default 0 check (reserved >= 0 and reserved <= physical),
  low_threshold integer not null default 5 check (low_threshold between 0 and 1000000000),
  unit_cost numeric(12,2) check (unit_cost >= 0),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
create table tawakkul_private.inventory_events (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid references public.product_variants(id) on delete set null,
  product_id uuid, product_name jsonb not null, sku text not null,
  color_name text not null, size_name text not null, currency text not null,
  previous_physical integer, new_physical integer not null,
  previous_reserved integer, new_reserved integer not null,
  previous_threshold integer, new_threshold integer not null,
  previous_cost numeric(12,2), new_cost numeric(12,2),
  reason text not null, note text not null default '',
  staff_id uuid not null, staff_name text not null,
  created_at timestamptz not null default now()
);
create index inventory_events_date_idx on tawakkul_private.inventory_events(created_at desc,id);
create index inventory_events_variant_idx on tawakkul_private.inventory_events(variant_id,created_at desc);
create index inventory_events_staff_idx on tawakkul_private.inventory_events(staff_id,created_at desc);
alter table tawakkul_private.inventory_stock enable row level security;
alter table tawakkul_private.inventory_events enable row level security;
revoke all on tawakkul_private.inventory_stock,tawakkul_private.inventory_events from public,anon,authenticated;

-- A product-editor availability checkbox cannot override a counted inventory balance.
create function tawakkul_private.inventory_availability() returns trigger
language plpgsql security definer set search_path='' as $$
declare available boolean;
begin
  select physical>reserved into available from tawakkul_private.inventory_stock where variant_id=new.id;
  if found then new.in_stock:=available; end if;
  return new;
end;
$$;
revoke all on function tawakkul_private.inventory_availability() from public,anon,authenticated;
create trigger inventory_availability before update of in_stock on public.product_variants
for each row execute function tawakkul_private.inventory_availability();

create function tawakkul_private.inventory_query(p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  q text:=coalesce(p_query->>'search',''); view_name text:=coalesce(p_query->>'view','overview');
  stock_filter text:=coalesce(p_query->>'stock','all'); product_filter text:=coalesce(p_query->>'product','');
  staff_filter text:=coalesce(p_query->>'staff',''); direction_filter text:=coalesce(p_query->>'direction','all');
  sort_key text:=coalesce(p_query->>'sort','available'); ascending boolean:=coalesce((p_query->>'ascending')::boolean,true);
  page_no integer:=(p_query->>'page')::integer; page_size integer:=(p_query->>'size')::integer;
  result jsonb; summary jsonb;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if jsonb_typeof(p_query)<>'object' or length(q)>120 or view_name not in ('overview','low','history')
    or stock_filter not in ('all','in','low','out','uncounted') or direction_filter not in ('all','increase','decrease','initial','settings')
    or sort_key not in ('product','sku','available','physical','reserved','updated','date','adjustment')
    or page_no is null or page_no not between 1 and 100000 or page_size is null or page_size not in (10,20,50) then
    raise exception 'Invalid inventory query' using errcode='22023';
  end if;
  with active as (
    select v.id,s.* from public.product_variants v join public.products p on p.id=v.product_id
    left join tawakkul_private.inventory_stock s on s.variant_id=v.id where p.is_published and v.is_published
  ) select jsonb_build_object(
    'physical',coalesce(sum(physical),0),'reserved',coalesce(sum(reserved),0),'available',coalesce(sum(physical-reserved),0),
    'uncounted',count(*) filter(where physical is null),'low',count(*) filter(where physical-reserved<=low_threshold and physical>reserved),
    'out',count(*) filter(where physical=reserved),
    'missingCosts',count(*) filter(where physical is not null and unit_cost is null),
    'values',coalesce((select jsonb_agg(x) from (select p.currency,sum(s.physical*s.unit_cost) as amount
      from tawakkul_private.inventory_stock s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id
      where p.is_published and v.is_published and s.unit_cost is not null group by p.currency order by p.currency) x),'[]')
  ) into summary from active;

  if view_name='history' then
    with filtered as materialized (
      select e.*,e.new_physical-e.previous_physical as delta from tawakkul_private.inventory_events e
      where (product_filter='' or e.product_id=nullif(product_filter,'')::uuid) and (staff_filter='' or e.staff_id=nullif(staff_filter,'')::uuid)
        and (q='' or strpos(lower(concat_ws(' ',e.product_name::text,e.sku,e.color_name,e.size_name,e.reason,e.note,e.staff_name)),lower(q))>0)
        and (direction_filter='all' or (direction_filter='initial' and e.previous_physical is null)
          or (direction_filter='increase' and e.new_physical>e.previous_physical)
          or (direction_filter='decrease' and e.new_physical<e.previous_physical)
          or (direction_filter='settings' and e.new_physical=e.previous_physical))
    ), paged as (
      select * from filtered order by
        case when sort_key='product' and ascending then product_name->>'en' end asc,
        case when sort_key='product' and not ascending then product_name->>'en' end desc,
        case when sort_key='adjustment' and ascending then delta end asc nulls last,
        case when sort_key='adjustment' and not ascending then delta end desc nulls last,
        case when ascending then created_at end asc,case when not ascending then created_at end desc,id
      limit page_size offset ((page_no::bigint-1)*page_size)
    ) select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'productId',product_id,'name',product_name,'sku',sku,'color',color_name,'size',size_name,'currency',currency,
      'physical',new_physical,'reserved',new_reserved,'previous',previous_physical,'delta',delta,'threshold',new_threshold,
      'cost',new_cost,'previousReserved',previous_reserved,'previousThreshold',previous_threshold,'previousCost',previous_cost,
      'reason',reason,'note',note,'staff',staff_name,'updatedAt',created_at)) from paged),'[]')) into result;
  else
    with base as materialized (
      select v.id,p.id as product_id,p.name,p.image_url,p.currency,v.sku,coalesce(c.name,'') as color,coalesce(z.name,'') as size,
        s.physical,s.reserved,s.physical-s.reserved as available,s.low_threshold,s.unit_cost,s.updated_at,coalesce(s.version,0)::text as version,
        p.is_published and v.is_published as active,
        case when s.physical is null then 'uncounted' when s.physical=s.reserved then 'out'
          when s.physical-s.reserved<=s.low_threshold then 'low' else 'in' end as status
      from public.product_variants v join public.products p on p.id=v.product_id
      left join public.colors c on c.id=v.color_id left join public.sizes z on z.id=v.size_id
      left join tawakkul_private.inventory_stock s on s.variant_id=v.id
    ), filtered as materialized (
      select * from base where (product_filter='' or product_id=nullif(product_filter,'')::uuid)
        and (view_name<>'low' or (active and status in ('low','out')))
        and (stock_filter='all' or status=stock_filter)
        and (q='' or strpos(lower(concat_ws(' ',name::text,sku,color,size)),lower(q))>0)
    ), paged as (
      select * from filtered order by
        case when sort_key='product' and ascending then name->>'en' end asc,
        case when sort_key='product' and not ascending then name->>'en' end desc,
        case when sort_key='sku' and ascending then sku end asc,
        case when sort_key='sku' and not ascending then sku end desc,
        case when sort_key='available' and ascending then available end asc nulls last,
        case when sort_key='available' and not ascending then available end desc nulls last,
        case when sort_key='physical' and ascending then physical end asc nulls last,
        case when sort_key='physical' and not ascending then physical end desc nulls last,
        case when sort_key='reserved' and ascending then reserved end asc nulls last,
        case when sort_key='reserved' and not ascending then reserved end desc nulls last,
        case when sort_key='updated' and ascending then updated_at end asc nulls last,
        case when sort_key='updated' and not ascending then updated_at end desc nulls last,id
      limit page_size offset ((page_no::bigint-1)*page_size)
    ) select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'productId',product_id,'name',name,'imageUrl',image_url,'currency',currency,'sku',sku,'color',color,'size',size,
      'physical',physical,'reserved',reserved,'available',available,'threshold',low_threshold,'cost',unit_cost,'version',version,
      'active',active,'status',status,'updatedAt',updated_at)) from paged),'[]')) into result;
  end if;
  return result || jsonb_build_object('summary',summary,
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name->>'en',id) from public.products),'[]'),
    'staff',coalesce((select jsonb_agg(jsonb_build_object('id',staff_id,'label',staff_name) order by staff_name,staff_id)
      from (select distinct on (staff_id) staff_id,staff_name from tawakkul_private.inventory_events order by staff_id,created_at desc,id) x),'[]'));
end;
$$;

create function tawakkul_private.inventory_adjust(p_entries jsonb,p_mode text,p_quantity integer,p_reason text,p_note text,
  p_threshold integer,p_cost numeric,p_set_cost boolean) returns void
language plpgsql security definer set search_path='' as $$
declare entry jsonb; v record; old tawakkul_private.inventory_stock%rowtype;
  next_physical integer; next_reserved integer; next_threshold integer; next_cost numeric(12,2); staff_label text;
begin
  if not tawakkul_private.is_product_manager() then raise exception 'Manager access required' using errcode='42501'; end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) not between 1 and 50
    or p_mode is null or p_mode not in ('set','delta','reserved') or p_quantity is null or abs(p_quantity::bigint)>1000000000
    or p_reason is null or p_reason not in ('count','received','returned','damaged','correction','reservation')
    or p_note is null or length(p_note)>500 or (p_threshold is not null and p_threshold not between 0 and 1000000000)
    or (p_cost is not null and (p_cost<0 or p_cost>9999999999.99)) or p_set_cost is null
    or (select count(distinct value->>'id') from jsonb_array_elements(p_entries))<>jsonb_array_length(p_entries) then
    raise exception 'Invalid adjustment' using errcode='22023';
  end if;
  if p_set_cost and (select count(distinct p.currency) from public.products p join public.product_variants pv on pv.product_id=p.id
    where pv.id in (select (value->>'id')::uuid from jsonb_array_elements(p_entries)))>1 then
    raise exception 'Mixed cost currencies' using errcode='22023';
  end if;
  -- Same parent-first order as product editing. Lock all affected products and variants.
  perform p.id from public.products p where p.id in (
    select x.product_id from public.product_variants x where x.id in (select (value->>'id')::uuid from jsonb_array_elements(p_entries)))
    order by p.id for update;
  select coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),auth.uid()::text) into staff_label from public.profiles where id=auth.uid();
  staff_label:=coalesce(staff_label,auth.uid()::text);
  for entry in select value from jsonb_array_elements(p_entries) order by value->>'id' loop
    select x.*,p.name,p.currency,coalesce(c.name,'') as color_name,coalesce(z.name,'') as size_name
      into v from public.product_variants x join public.products p on p.id=x.product_id
      left join public.colors c on c.id=x.color_id left join public.sizes z on z.id=x.size_id
      where x.id=(entry->>'id')::uuid for update of x;
    if not found then raise exception 'Variant changed or deleted' using errcode='40001'; end if;
    select * into old from tawakkul_private.inventory_stock where variant_id=v.id for update;
    if entry->>'version' is null or coalesce(old.version,0)::text<>entry->>'version' then
      raise exception 'Inventory changed. Reload before adjusting.' using errcode='40001';
    end if;
    if old.physical is null and p_mode<>'set' then raise exception 'Count stock first' using errcode='22023'; end if;
    next_physical:=case when p_mode='set' then p_quantity when p_mode='delta' then old.physical+p_quantity else old.physical end;
    next_reserved:=case when p_mode='reserved' then p_quantity else coalesce(old.reserved,0) end;
    next_threshold:=coalesce(p_threshold,old.low_threshold,5);
    next_cost:=case when p_set_cost then p_cost else old.unit_cost end;
    if next_physical not between 0 and 1000000000 or next_reserved<0 or next_reserved>next_physical then
      raise exception 'Physical stock must cover reserved stock' using errcode='22023';
    end if;
    if old.physical is not distinct from next_physical and old.reserved is not distinct from next_reserved
      and old.low_threshold is not distinct from next_threshold and old.unit_cost is not distinct from next_cost then continue; end if;
    insert into tawakkul_private.inventory_stock(variant_id,physical,reserved,low_threshold,unit_cost,version)
      values(v.id,next_physical,next_reserved,next_threshold,next_cost,coalesce(old.version,0)+1)
      on conflict(variant_id) do update set physical=excluded.physical,reserved=excluded.reserved,low_threshold=excluded.low_threshold,
        unit_cost=excluded.unit_cost,version=excluded.version,updated_at=now();
    insert into tawakkul_private.inventory_events(variant_id,product_id,product_name,sku,color_name,size_name,currency,
      previous_physical,new_physical,previous_reserved,new_reserved,previous_threshold,new_threshold,previous_cost,new_cost,reason,note,staff_id,staff_name)
      values(v.id,v.product_id,v.name,v.sku,v.color_name,v.size_name,v.currency,old.physical,next_physical,old.reserved,next_reserved,
        old.low_threshold,next_threshold,old.unit_cost,next_cost,p_reason,trim(p_note),auth.uid(),staff_label);
    update public.product_variants set in_stock=next_physical>next_reserved where id=v.id;
    update public.products set updated_at=now() where id=v.product_id;
  end loop;
end;
$$;

revoke all on function tawakkul_private.inventory_query(jsonb) from public,anon,authenticated;
revoke all on function tawakkul_private.inventory_adjust(jsonb,text,integer,text,text,integer,numeric,boolean) from public,anon,authenticated;
grant execute on function tawakkul_private.inventory_query(jsonb),
  tawakkul_private.inventory_adjust(jsonb,text,integer,text,text,integer,numeric,boolean) to authenticated;
create function public.get_admin_inventory(p_query jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$ select tawakkul_private.inventory_query(p_query) $$;
create function public.adjust_admin_inventory(p_entries jsonb,p_mode text,p_quantity integer,p_reason text,p_note text,
  p_threshold integer default null,p_cost numeric default null,p_set_cost boolean default false) returns void
language sql security invoker set search_path='' as $$
  select tawakkul_private.inventory_adjust(p_entries,p_mode,p_quantity,p_reason,p_note,p_threshold,p_cost,p_set_cost)
$$;
revoke all on function public.get_admin_inventory(jsonb) from public,anon,authenticated;
revoke all on function public.adjust_admin_inventory(jsonb,text,integer,text,text,integer,numeric,boolean) from public,anon,authenticated;
grant execute on function public.get_admin_inventory(jsonb),
  public.adjust_admin_inventory(jsonb,text,integer,text,text,integer,numeric,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
