-- Newsletter: "Resend" in Admin > Newsletter > Sent emails.
-- Retries only the undelivered recipients of a campaign (failed, waiting or stalled); recipients
-- who already received it, and unsubscribed ones, are never emailed again.
-- Requires 20261221090000_newsletter_campaigns. Changes no data until a manager uses it.
begin;

create function public.resend_admin_newsletter_campaign(p_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null or tawakkul_private.is_product_manager() is not true then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_id is null or not exists (select 1 from tawakkul_private.newsletter_campaigns where id = p_id) then
    raise exception 'Unknown campaign' using errcode = '22023';
  end if;
  -- Deliveries being sent right now (active lease) are left alone.
  update tawakkul_private.newsletter_deliveries d
    set attempts = 0, next_attempt_at = now(), last_error = null, lease_token = null, leased_until = null
  from public.newsletter_subscribers s
  where d.campaign_id = p_id and s.id = d.subscriber_id and s.unsubscribed_at is null
    and d.sent_at is null and d.cancelled_at is null
    and (d.leased_until is null or d.leased_until < now());
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Nothing to resend' using errcode = 'P0002';
  end if;
  -- Wake the worker now when delivery is activated (newsletter-emails-activate.sql);
  -- otherwise the jobs simply wait for activation.
  if to_regprocedure('tawakkul_private.dispatch_newsletter_emails()') is not null then
    begin
      execute 'select tawakkul_private.dispatch_newsletter_emails()';
    exception when others then
      raise warning 'Newsletter dispatch unavailable; queued for retry';
    end;
  end if;
  return v_count;
end $$;
revoke all on function public.resend_admin_newsletter_campaign(uuid) from public, anon, authenticated;
grant execute on function public.resend_admin_newsletter_campaign(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
