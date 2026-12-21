-- Newsletter campaigns: managers see subscribers and email them (new collections, discounts, news).
-- Review against the target database before applying. Requires 20261220120000_newsletter_already_subscribed.
--
-- * Subscribers get a private unsubscribe token and an unsubscribed_at mark (rows are kept, so
--   campaign history stays intact and a returning visitor can subscribe again).
-- * A campaign is immutable once sent. Sending queues one delivery per active subscriber in the
--   same transaction; the newsletter-emails Edge Function claims and sends them in small batches.
-- * Managers use the get_/send_/unsubscribe_ RPCs below; only service_role can claim/finish jobs.
-- No email is sent by this migration and no existing subscriber, order or policy is changed
-- other than the two added subscriber columns.
begin;

alter table public.newsletter_subscribers
  add column unsubscribe_token uuid not null default gen_random_uuid(),
  add column unsubscribed_at timestamptz,
  add constraint newsletter_subscribers_unsubscribe_token_unique unique (unsubscribe_token);
create index newsletter_subscribers_created_idx
  on public.newsletter_subscribers (created_at desc, id desc);

-- Re-subscribing after an unsubscribe reactivates the address (and keeps its history).
drop function if exists public.subscribe_newsletter(text, text, text);
create function public.subscribe_newsletter(p_email text, p_locale text, p_source text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean_email text := btrim(coalesce(p_email, ''));
  changed_id uuid;
begin
  if char_length(clean_email) not between 3 and 254
    or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid email address' using errcode = '22023';
  end if;
  if p_locale is null or p_locale not in ('en', 'ar') then
    raise exception 'Invalid locale' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('home', 'footer') then
    raise exception 'Invalid source' using errcode = '22023';
  end if;
  insert into public.newsletter_subscribers as s (email, locale, source)
  values (clean_email, p_locale, p_source)
  on conflict (email_key) do update
    set unsubscribed_at = null, locale = excluded.locale
    where s.unsubscribed_at is not null
  returning id into changed_id;
  return case when changed_id is null then 'already_subscribed' else 'subscribed' end;
end;
$$;
revoke all on function public.subscribe_newsletter(text, text, text) from public, anon, authenticated;
grant execute on function public.subscribe_newsletter(text, text, text) to anon, authenticated;

create table tawakkul_private.newsletter_campaigns (
  id uuid primary key,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  audience text not null check (audience in ('all', 'en', 'ar')),
  -- Each is {"en": text, "ar": text}; a language may be '' when that audience is not targeted.
  subject jsonb not null,
  body jsonb not null,
  cta_label jsonb not null,
  cta_url text,
  image_url text
);
create index newsletter_campaigns_created_idx
  on tawakkul_private.newsletter_campaigns (created_at desc, id desc);

create table tawakkul_private.newsletter_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references tawakkul_private.newsletter_campaigns(id) on delete cascade,
  subscriber_id uuid not null references public.newsletter_subscribers(id) on delete cascade,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  leased_until timestamptz,
  sent_at timestamptz,
  cancelled_at timestamptz,
  last_error text,
  unique (campaign_id, subscriber_id)
);
create index newsletter_deliveries_pending_idx on tawakkul_private.newsletter_deliveries (next_attempt_at)
  where sent_at is null and cancelled_at is null and attempts < 6;
create index newsletter_deliveries_subscriber_idx
  on tawakkul_private.newsletter_deliveries (subscriber_id) where sent_at is null and cancelled_at is null;

alter table tawakkul_private.newsletter_campaigns enable row level security;
alter table tawakkul_private.newsletter_deliveries enable row level security;
revoke all on tawakkul_private.newsletter_campaigns, tawakkul_private.newsletter_deliveries
  from public, anon, authenticated;

-- Shared by the public (token) and manager unsubscribe paths: stops queued deliveries too.
create function tawakkul_private.unsubscribe_newsletter_subscriber(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.newsletter_subscribers set unsubscribed_at = now()
    where id = p_id and unsubscribed_at is null;
  if not found then return false; end if;
  update tawakkul_private.newsletter_deliveries set cancelled_at = now(), leased_until = null, lease_token = null
    where subscriber_id = p_id and sent_at is null and cancelled_at is null;
  return true;
end $$;
revoke all on function tawakkul_private.unsubscribe_newsletter_subscriber(uuid) from public, anon, authenticated;

-- Public: the unsubscribe link in every newsletter email. The token is the only credential.
create function public.unsubscribe_newsletter(p_token uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare subscriber_id uuid;
begin
  if p_token is null then raise exception 'Invalid token' using errcode = '22023'; end if;
  select id into subscriber_id from public.newsletter_subscribers where unsubscribe_token = p_token;
  if subscriber_id is null then return 'not_found'; end if;
  return case when tawakkul_private.unsubscribe_newsletter_subscriber(subscriber_id)
    then 'unsubscribed' else 'already_unsubscribed' end;
end $$;
revoke all on function public.unsubscribe_newsletter(uuid) from public, anon, authenticated;
grant execute on function public.unsubscribe_newsletter(uuid) to anon, authenticated;

create function public.get_admin_newsletter_subscribers(
  p_search text default '', p_status text default 'all',
  p_page integer default 1, p_size integer default 10
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  search_text text := lower(left(btrim(coalesce(p_search, '')), 120));
  result jsonb;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 or p_size is null or p_size not in (10, 20, 50)
    or p_status is null or p_status not in ('all', 'active', 'unsubscribed') then
    raise exception 'Invalid subscriber list parameters' using errcode = '22023';
  end if;
  with filtered as (
    select s.id, s.email, s.locale, s.source, s.created_at, s.unsubscribed_at
    from public.newsletter_subscribers s
    where (search_text = '' or strpos(s.email_key, search_text) > 0)
      and (p_status = 'all'
        or (p_status = 'active' and s.unsubscribed_at is null)
        or (p_status = 'unsubscribed' and s.unsubscribed_at is not null))
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'active', jsonb_build_object(
      'all', (select count(*) from public.newsletter_subscribers where unsubscribed_at is null),
      'en', (select count(*) from public.newsletter_subscribers where unsubscribed_at is null and locale = 'en'),
      'ar', (select count(*) from public.newsletter_subscribers where unsubscribed_at is null and locale = 'ar')),
    'items', coalesce((select jsonb_agg(to_jsonb(page) order by page.created_at desc, page.id desc)
      from (select * from filtered order by created_at desc, id desc
        limit p_size offset (p_page::bigint - 1) * p_size) page), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.get_admin_newsletter_subscribers(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.get_admin_newsletter_subscribers(text, text, integer, integer) to authenticated;

create function public.unsubscribe_admin_newsletter_subscriber(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  perform tawakkul_private.unsubscribe_newsletter_subscriber(p_id);
end $$;
revoke all on function public.unsubscribe_admin_newsletter_subscriber(uuid) from public, anon, authenticated;
grant execute on function public.unsubscribe_admin_newsletter_subscriber(uuid) to authenticated;

create function public.get_admin_newsletter_campaigns(p_page integer default 1, p_size integer default 10)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 or p_size is null or p_size not in (10, 20, 50) then
    raise exception 'Invalid campaign list parameters' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from tawakkul_private.newsletter_campaigns),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'created_at', c.created_at, 'audience', c.audience, 'subject', c.subject,
        'recipients', d.recipients, 'sent', d.sent, 'failed', d.failed, 'cancelled', d.cancelled)
        order by c.created_at desc, c.id desc)
      from (select * from tawakkul_private.newsletter_campaigns
        order by created_at desc, id desc limit p_size offset (p_page::bigint - 1) * p_size) c
      cross join lateral (
        select count(*) as recipients,
          count(*) filter (where x.sent_at is not null) as sent,
          count(*) filter (where x.sent_at is null and x.cancelled_at is null and x.attempts >= 6
            and (x.leased_until is null or x.leased_until < now())) as failed,
          count(*) filter (where x.cancelled_at is not null) as cancelled
        from tawakkul_private.newsletter_deliveries x where x.campaign_id = c.id) d), '[]'::jsonb)
  );
end $$;
revoke all on function public.get_admin_newsletter_campaigns(integer, integer) from public, anon, authenticated;
grant execute on function public.get_admin_newsletter_campaigns(integer, integer) to authenticated;

-- p_id is generated by the browser per compose dialog, so a retried request never sends twice.
create function public.send_admin_newsletter_campaign(
  p_id uuid, p_audience text, p_subject jsonb, p_body jsonb, p_cta_label jsonb,
  p_cta_url text, p_image_url text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  locales text[];
  v_locale text;
  clean_url text := nullif(btrim(coalesce(p_cta_url, '')), '');
  clean_image text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_subject jsonb := '{}'::jsonb;
  v_body jsonb := '{}'::jsonb;
  v_cta_label jsonb := '{}'::jsonb;
  v_recipients integer;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_id is null or p_audience is null or p_audience not in ('all', 'en', 'ar') then
    raise exception 'Invalid campaign' using errcode = '22023';
  end if;
  if exists (select 1 from tawakkul_private.newsletter_campaigns where id = p_id) then
    return jsonb_build_object('id', p_id, 'recipients',
      (select count(*) from tawakkul_private.newsletter_deliveries where campaign_id = p_id));
  end if;
  if jsonb_typeof(p_subject) is distinct from 'object' or jsonb_typeof(p_body) is distinct from 'object'
    or jsonb_typeof(p_cta_label) is distinct from 'object' then
    raise exception 'Invalid campaign content' using errcode = '22023';
  end if;
  if clean_url is not null and (char_length(clean_url) > 2000
    or clean_url !~ '^(https://[^[:space:]<>"]+|/[^/[:space:]<>"][^[:space:]<>"]*|/)$') then
    raise exception 'Invalid button link' using errcode = '22023';
  end if;
  if clean_image is not null and (char_length(clean_image) > 2000
    or clean_image !~ '^https://[^[:space:]<>"]+$') then
    raise exception 'Invalid image' using errcode = '22023';
  end if;
  locales := case p_audience when 'all' then array['en', 'ar'] else array[p_audience] end;
  foreach v_locale in array locales loop
    v_subject := v_subject || jsonb_build_object(v_locale, btrim(coalesce(p_subject->>v_locale, '')));
    v_body := v_body || jsonb_build_object(v_locale, btrim(coalesce(p_body->>v_locale, '')));
    v_cta_label := v_cta_label || jsonb_build_object(v_locale, btrim(coalesce(p_cta_label->>v_locale, '')));
    if char_length(v_subject->>v_locale) not between 1 and 150
      or char_length(v_body->>v_locale) not between 1 and 5000
      or char_length(v_cta_label->>v_locale) > 60
      or ((clean_url is null) <> (v_cta_label->>v_locale = '')) then
      raise exception 'Invalid campaign content' using errcode = '22023';
    end if;
  end loop;

  insert into tawakkul_private.newsletter_campaigns
    (id, created_by, audience, subject, body, cta_label, cta_url, image_url)
  values (p_id, auth.uid(), p_audience, v_subject, v_body, v_cta_label, clean_url, clean_image);
  insert into tawakkul_private.newsletter_deliveries (campaign_id, subscriber_id)
    select p_id, s.id from public.newsletter_subscribers s
    where s.unsubscribed_at is null and (p_audience = 'all' or s.locale = p_audience);
  get diagnostics v_recipients = row_count;
  if v_recipients = 0 then
    raise exception 'No active subscribers for this audience' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'recipients', v_recipients);
end $$;
revoke all on function public.send_admin_newsletter_campaign(uuid, text, jsonb, jsonb, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.send_admin_newsletter_campaign(uuid, text, jsonb, jsonb, jsonb, text, text)
  to authenticated;

-- Worker (service_role only): atomic five-minute leases, at most p_limit jobs per call.
create function public.claim_newsletter_emails(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_limit is null or p_limit not between 1 and 50 then raise exception 'Invalid limit'; end if;
  with candidates as (
    select d.id from tawakkul_private.newsletter_deliveries d
    join public.newsletter_subscribers s on s.id = d.subscriber_id and s.unsubscribed_at is null
    where d.sent_at is null and d.cancelled_at is null and d.attempts < 6 and d.next_attempt_at <= now()
      and (d.leased_until is null or d.leased_until < now())
    order by d.next_attempt_at, d.id limit p_limit for update of d skip locked
  ), claimed as (
    update tawakkul_private.newsletter_deliveries d set attempts = d.attempts + 1,
      lease_token = gen_random_uuid(), leased_until = now() + interval '5 minutes'
    from candidates c where d.id = c.id returning d.*
  ) select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'token', d.lease_token, 'email', s.email, 'locale', s.locale,
      'unsubscribe_token', s.unsubscribe_token, 'campaign_id', c.id,
      'subject', c.subject->>s.locale, 'body', c.body->>s.locale,
      'cta_label', c.cta_label->>s.locale, 'cta_url', c.cta_url, 'image_url', c.image_url)), '[]'::jsonb)
    into result
    from claimed d
    join public.newsletter_subscribers s on s.id = d.subscriber_id
    join tawakkul_private.newsletter_campaigns c on c.id = d.campaign_id;
  return result;
end $$;
revoke all on function public.claim_newsletter_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_newsletter_emails(integer) to service_role;

create function public.finish_newsletter_email(p_id uuid, p_token uuid, p_success boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update tawakkul_private.newsletter_deliveries set
    sent_at = case when p_success then now() else null end,
    last_error = case when p_success then null else 'SMTP delivery failed; check server configuration and provider limits.' end,
    next_attempt_at = now() + make_interval(mins => least(60, power(2, attempts)::integer)),
    leased_until = null, lease_token = null
  where id = p_id and lease_token = p_token and sent_at is null;
  -- A delivery cancelled by an unsubscribe mid-send has lost its lease; nothing to record.
end $$;
revoke all on function public.finish_newsletter_email(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.finish_newsletter_email(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
commit;

-- Permission checks after applying:
-- anon / customer: get_admin_newsletter_*, send_admin_newsletter_campaign and
--   unsubscribe_admin_newsletter_subscriber raise 42501; claim/finish are not executable.
-- manager: list, filter, paginate, send (twice with the same p_id = one campaign) and unsubscribe.
-- anon: unsubscribe_newsletter(token) works only with a real token.
