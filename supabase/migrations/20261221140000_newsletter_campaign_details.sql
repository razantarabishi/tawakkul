-- Newsletter: campaign details window in Admin > Newsletter (content, per-recipient delivery and
-- delivery setup status). Requires 20261221090000_newsletter_campaigns.
-- newsletter_dispatches records the pg_net request ids made by dispatch_newsletter_emails()
-- (see newsletter-emails-activate.sql) so managers can see the worker's latest HTTP answer.
-- Read-only for managers; changes no existing data.
begin;

create table tawakkul_private.newsletter_dispatches (
  request_id bigint primary key,
  created_at timestamptz not null default now()
);
create index newsletter_dispatches_created_idx on tawakkul_private.newsletter_dispatches (created_at desc);
alter table tawakkul_private.newsletter_dispatches enable row level security;
revoke all on tawakkul_private.newsletter_dispatches from public, anon, authenticated;

create function public.get_admin_newsletter_campaign(
  p_id uuid, p_page integer default 1, p_size integer default 10
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_campaign jsonb;
  v_scheduled boolean := false;
  v_last_call jsonb := null;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_id is null or p_page is null or p_page not between 1 and 100000
    or p_size is null or p_size not in (10, 20, 50) then
    raise exception 'Invalid campaign parameters' using errcode = '22023';
  end if;
  select jsonb_build_object(
      'id', c.id, 'created_at', c.created_at, 'audience', c.audience, 'subject', c.subject,
      'body', c.body, 'cta_label', c.cta_label, 'cta_url', c.cta_url, 'image_url', c.image_url,
      'sent_by', coalesce(u.email, ''))
    into v_campaign
  from tawakkul_private.newsletter_campaigns c
  left join auth.users u on u.id = c.created_by
  where c.id = p_id;
  if v_campaign is null then raise exception 'Unknown campaign' using errcode = '22023'; end if;

  -- pg_cron and pg_net exist only once delivery is activated: query them dynamically.
  if to_regclass('cron.job') is not null then
    execute $q$select exists(select 1 from cron.job where jobname = 'tawakkul-newsletter-emails' and active)$q$
      into v_scheduled;
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$
      select jsonb_build_object('at', d.created_at, 'status_code', r.status_code,
        'timed_out', coalesce(r.timed_out, false), 'error', left(coalesce(r.error_msg, ''), 200),
        'body', left(coalesce(r.content, ''), 200), 'answered', r.id is not null)
      from tawakkul_private.newsletter_dispatches d
      left join net._http_response r on r.id = d.request_id
      order by d.created_at desc limit 1$q$
      into v_last_call;
  end if;

  return jsonb_build_object(
    'campaign', v_campaign,
    'setup', jsonb_build_object(
      'activated', to_regprocedure('tawakkul_private.dispatch_newsletter_emails()') is not null,
      'scheduled', v_scheduled,
      'last_call', v_last_call),
    'total', (select count(*) from tawakkul_private.newsletter_deliveries where campaign_id = p_id),
    'recipients', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'email', s.email, 'locale', s.locale, 'attempts', d.attempts,
        'sent_at', d.sent_at, 'cancelled_at', d.cancelled_at, 'next_attempt_at', d.next_attempt_at,
        'sending', d.leased_until is not null and d.leased_until >= now(),
        'last_error', d.last_error) order by s.email_key, d.id)
      from (select x.* from tawakkul_private.newsletter_deliveries x
        join public.newsletter_subscribers y on y.id = x.subscriber_id
        where x.campaign_id = p_id
        order by y.email_key, x.id limit p_size offset (p_page::bigint - 1) * p_size) d
      join public.newsletter_subscribers s on s.id = d.subscriber_id), '[]'::jsonb)
  );
end $$;
revoke all on function public.get_admin_newsletter_campaign(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.get_admin_newsletter_campaign(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
