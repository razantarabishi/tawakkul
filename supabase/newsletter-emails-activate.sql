-- Run ONLY after the 20261221090000_newsletter_campaigns migration, the newsletter-emails
-- Edge Function deployment and its secrets (see newsletter.md).
-- This enables real delivery of newsletter campaigns sent from Admin > Newsletter.
-- First create these named secrets in Dashboard > Database > Vault:
--   newsletter_worker_url:    https://<Tawakkul-project-ref>.supabase.co/functions/v1/newsletter-emails
--   newsletter_worker_secret: same random value as the NEWSLETTER_WORKER_SECRET function secret
-- Never paste real secret values into this repository.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

do $$ begin
  if not exists(select 1 from vault.decrypted_secrets where name='newsletter_worker_url')
    or not exists(select 1 from vault.decrypted_secrets where name='newsletter_worker_secret') then
    raise exception 'Configure the two newsletter Vault secrets before activation';
  end if;
end $$;

create or replace function tawakkul_private.dispatch_newsletter_emails() returns void
language plpgsql security definer set search_path='' as $$
declare request_id bigint;
begin
  if not exists(select 1 from tawakkul_private.newsletter_deliveries
    where sent_at is null and cancelled_at is null and attempts<6 and next_attempt_at<=now()
      and (leased_until is null or leased_until<now())) then return; end if;
  request_id := net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='newsletter_worker_url'),
    headers:=jsonb_build_object('Content-Type','application/json','x-newsletter-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='newsletter_worker_secret')),
    body:='{}'::jsonb,timeout_milliseconds:=140000);
  -- Lets Admin > Newsletter show the worker's latest answer (requires the
  -- 20261221140000_newsletter_campaign_details migration); keep one day of ids.
  if to_regclass('tawakkul_private.newsletter_dispatches') is not null then
    insert into tawakkul_private.newsletter_dispatches(request_id) values (request_id)
      on conflict do nothing;
    delete from tawakkul_private.newsletter_dispatches where created_at < now() - interval '1 day';
  end if;
end $$;
revoke all on function tawakkul_private.dispatch_newsletter_emails() from public,anon,authenticated;

create or replace function tawakkul_private.wake_newsletter_worker() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- One wake-up per sent campaign; the request leaves after the campaign commits.
  begin
    perform tawakkul_private.dispatch_newsletter_emails();
  exception when others then
    -- A dispatch outage must never roll back the campaign; cron retries the queued jobs.
    raise warning 'Newsletter dispatch unavailable; queued for retry';
  end;
  return null;
end $$;
revoke all on function tawakkul_private.wake_newsletter_worker() from public,anon,authenticated;
drop trigger if exists wake_newsletter_worker on tawakkul_private.newsletter_deliveries;
create trigger wake_newsletter_worker after insert on tawakkul_private.newsletter_deliveries
  for each statement execute function tawakkul_private.wake_newsletter_worker();

-- Each run sends one batch (20 emails); a large campaign drains over consecutive minutes.
select cron.schedule('tawakkul-newsletter-emails','* * * * *',
  'select tawakkul_private.dispatch_newsletter_emails()');
commit;
