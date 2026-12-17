-- Run ONLY after migration, Edge Function deployment and secret configuration.
-- This optional activation sends real mail for newly placed orders.
-- First create these named secrets in Dashboard > Database > Vault:
--   order_email_worker_url: https://<Tawakkul-project-ref>.supabase.co/functions/v1/order-emails
--   order_email_worker_secret: same random value as ORDER_EMAIL_WORKER_SECRET
-- Never paste real secret values into this repository.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

do $$ begin
  if not exists(select 1 from vault.decrypted_secrets where name='order_email_worker_url')
    or not exists(select 1 from vault.decrypted_secrets where name='order_email_worker_secret') then
    raise exception 'Configure the two order email Vault secrets before activation';
  end if;
end $$;

create or replace function tawakkul_private.dispatch_order_emails() returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from tawakkul_private.order_email_outbox
    where sent_at is null and attempts<6 and next_attempt_at<=now()
      and (leased_until is null or leased_until<now())) then return; end if;
  perform net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='order_email_worker_url'),
    headers:=jsonb_build_object('Content-Type','application/json','x-order-email-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='order_email_worker_secret')),
    body:='{}'::jsonb,timeout_milliseconds:=100000);
end $$;
revoke all on function tawakkul_private.dispatch_order_emails() from public,anon,authenticated;

create or replace function tawakkul_private.wake_order_email_worker() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- One wake-up for each pair of jobs. Network requests leave after DB commit.
  if new.audience='manager' then
    begin
      perform tawakkul_private.dispatch_order_emails();
    exception when others then
      -- A dispatch outage must never roll back the customer's accepted order.
      -- Cron retries durable queued jobs independently.
      raise warning 'Order email dispatch unavailable; queued for retry';
    end;
  end if;
  return new;
end $$;
revoke all on function tawakkul_private.wake_order_email_worker() from public,anon,authenticated;
drop trigger if exists wake_order_email_worker on tawakkul_private.order_email_outbox;
create trigger wake_order_email_worker after insert on tawakkul_private.order_email_outbox
  for each row execute function tawakkul_private.wake_order_email_worker();

select cron.schedule('tawakkul-order-email-retries','* * * * *',
  'select tawakkul_private.dispatch_order_emails()');
commit;
