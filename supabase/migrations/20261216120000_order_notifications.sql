-- Review against the target database before applying. No historical email backfill.
begin;

create table public.admin_order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references tawakkul_private.tailoring_orders(id) on delete cascade,
  reference bigint not null,
  customer_name text not null,
  created_at timestamptz not null default now()
);
create index admin_order_notifications_date_idx on public.admin_order_notifications(created_at desc,id desc);
alter table public.admin_order_notifications enable row level security;
revoke all on public.admin_order_notifications from public,anon,authenticated;
grant select on public.admin_order_notifications to authenticated;
create policy "Managers read order notifications" on public.admin_order_notifications
  for select to authenticated using ((select tawakkul_private.is_product_manager()));

create table tawakkul_private.order_notification_reads (
  notification_id uuid not null references public.admin_order_notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(user_id,notification_id)
);
alter table tawakkul_private.order_notification_reads enable row level security;
revoke all on tawakkul_private.order_notification_reads from public,anon,authenticated;

create function public.get_order_notifications(p_page integer default 1,p_size integer default 20) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 or p_size is null or p_size not in (8,20) then raise exception 'Invalid page'; end if;
  return jsonb_build_object(
    'total',(select count(*) from public.admin_order_notifications),
    'unread',(select count(*) from public.admin_order_notifications n where not exists(
      select 1 from tawakkul_private.order_notification_reads r where r.user_id=auth.uid() and r.notification_id=n.id)),
    'items',coalesce((select jsonb_agg(to_jsonb(n)||jsonb_build_object('read',exists(
      select 1 from tawakkul_private.order_notification_reads r where r.user_id=auth.uid() and r.notification_id=n.id)) order by n.created_at desc,n.id desc)
      from (select * from public.admin_order_notifications order by created_at desc,id desc limit p_size offset (p_page::bigint-1)*p_size) n),'[]'::jsonb)
  );
end $$;
revoke all on function public.get_order_notifications(integer,integer) from public,anon,authenticated;
grant execute on function public.get_order_notifications(integer,integer) to authenticated;

create function public.mark_order_notifications_read(p_id uuid default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  insert into tawakkul_private.order_notification_reads(notification_id,user_id)
    select id,auth.uid() from public.admin_order_notifications where p_id is null or id=p_id
    on conflict do nothing;
end $$;
revoke all on function public.mark_order_notifications_read(uuid) from public,anon,authenticated;
grant execute on function public.mark_order_notifications_read(uuid) to authenticated;

-- One immutable snapshot per order; two independently retried deliveries.
create table tawakkul_private.order_email_snapshots (
  order_id uuid primary key references tawakkul_private.tailoring_orders(id) on delete cascade,
  payload jsonb not null
);
create table tawakkul_private.order_email_outbox (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references tawakkul_private.order_email_snapshots(order_id) on delete cascade,
  audience text not null check(audience in ('customer','manager')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  leased_until timestamptz,
  sent_at timestamptz,
  last_error text,
  unique(order_id,audience)
);
create index order_email_outbox_pending_idx on tawakkul_private.order_email_outbox(next_attempt_at)
  where sent_at is null and attempts<6;
alter table tawakkul_private.order_email_snapshots enable row level security;
alter table tawakkul_private.order_email_outbox enable row level security;
revoke all on tawakkul_private.order_email_snapshots,tawakkul_private.order_email_outbox from public,anon,authenticated;

create function tawakkul_private.queue_order_notifications() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.admin_order_notifications(order_id,reference,customer_name,created_at)
    values(new.id,new.reference,new.customer_name,new.created_at);
  if new.checkout_contact is not null and new.checkout_quote is not null then
    insert into tawakkul_private.order_email_snapshots(order_id,payload)
      values(new.id,jsonb_build_object('id',new.id,'reference',new.reference,'created_at',new.created_at,
        'contact',new.checkout_contact,'quote',new.checkout_quote,'method',new.checkout_method,
        'items',(select coalesce(jsonb_agg(jsonb_build_object(
          'product_name',i.product_name,'color_name',i.color_name,'size_name',i.size_name,
          'quantity',i.quantity,'unit_price',i.unit_price,'currency',i.currency,
          'measurements',i.measurements,'customer_notes',i.customer_notes) order by i.id),'[]'::jsonb)
          from tawakkul_private.tailoring_items i where i.order_id=new.id)));
    insert into tawakkul_private.order_email_outbox(order_id,audience) values(new.id,'customer'),(new.id,'manager');
  end if;
  return new;
end $$;
revoke all on function tawakkul_private.queue_order_notifications() from public,anon,authenticated;
-- Deferred until all order lines have been inserted; rollback removes everything.
create constraint trigger queue_order_notifications after insert on tawakkul_private.tailoring_orders
  deferrable initially deferred for each row execute function tawakkul_private.queue_order_notifications();

create function public.claim_order_emails() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  with candidates as (
    select id from tawakkul_private.order_email_outbox
    where sent_at is null and attempts<6 and next_attempt_at<=now()
      and (leased_until is null or leased_until<now())
    order by next_attempt_at,id limit 2 for update skip locked
  ), claimed as (
    update tawakkul_private.order_email_outbox o set attempts=o.attempts+1,
      lease_token=gen_random_uuid(),leased_until=now()+interval '5 minutes'
    from candidates c where o.id=c.id returning o.*
  ) select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'token',c.lease_token,'audience',c.audience,'payload',s.payload)),'[]'::jsonb)
    into result from claimed c join tawakkul_private.order_email_snapshots s on s.order_id=c.order_id;
  return result;
end $$;
revoke all on function public.claim_order_emails() from public,anon,authenticated;
grant execute on function public.claim_order_emails() to service_role;

create function public.finish_order_email(p_id uuid,p_token uuid,p_success boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  update tawakkul_private.order_email_outbox set
    sent_at=case when p_success then now() else null end,
    last_error=case when p_success then null else 'SMTP delivery failed; check server configuration and provider limits.' end,
    next_attempt_at=now()+make_interval(mins=>least(60,power(2,attempts)::integer)),
    leased_until=null,lease_token=null
  where id=p_id and lease_token=p_token and sent_at is null;
  if not found then raise exception 'Email lease lost'; end if;
end $$;
revoke all on function public.finish_order_email(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.finish_order_email(uuid,uuid,boolean) to service_role;

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
    select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='admin_order_notifications'
  ) then alter publication supabase_realtime add table public.admin_order_notifications; end if;
end $$;
notify pgrst,'reload schema';
commit;
