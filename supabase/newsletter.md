# Newsletter (Admin > Newsletter)

Implementation is local until the SQL and Edge Function are deployed to **Tawakkul**.
It reuses the mailbox, SMTP settings and `SITE_URL` secret of the order emails
(see `order-notifications.md`); do not deploy to another project.

## Behavior

- **Subscribers:** the home page and footer forms store addresses as before. Managers see
  them in `/admin/newsletter` with search, active/unsubscribed filter, language, sign-up
  source and date, and can unsubscribe an address (for example, on request by phone).
- **Campaigns:** "New email" composes a subject, message, optional button (text + link)
  and optional image. Audience is all active subscribers, or only English or only Arabic
  subscribers; each subscriber receives the version in the language they subscribed with.
  A campaign cannot be edited after sending. The dialog's request id makes a retried
  request queue the campaign once.
- **Delivery:** sending queues one delivery per active subscriber in one transaction. The
  `newsletter-emails` worker sends up to 20 per run (one SMTP connection, sequential);
  the cron run every minute drains large campaigns (~1,200/hour). Failures retry with
  increasing delays, up to six attempts. "Sent emails" shows delivered / sending / failed /
  unsubscribed-before-delivery counts and refreshes while a campaign is sending.
- **Resend:** shown for campaigns with failed deliveries or whose delivery never started.
  It retries only undelivered recipients (never those who received it or unsubscribed)
  and wakes the worker if delivery is activated. Migration `20261221120000_newsletter_resend.sql`.
- **Unsubscribe:** every email has an unsubscribe link and `List-Unsubscribe` header to
  `/newsletter/unsubscribe?token=…`. The page needs a click to confirm, so mail scanners
  that open links cannot unsubscribe anyone. Unsubscribing also cancels the address's
  undelivered emails. Subscribing again from the website reactivates the address.
- **Security:** all manager RPCs check the trusted manager role on the backend. Visitors
  cannot read subscribers. Only `service_role` can claim/finish deliveries. Button links
  must be site paths or `https://`; images are only sent when they come from this
  project's `product-media` storage bucket.

## Activation

1. Apply `migrations/20261221090000_newsletter_campaigns.sql` in Tawakkul (requires the two
   earlier newsletter migrations). It adds two columns to `newsletter_subscribers`, two
   private tables and the RPCs. No email is sent by the migration.
   Then apply `migrations/20261221120000_newsletter_resend.sql` (Resend) and
   `migrations/20261221140000_newsletter_campaign_details.sql` (details window and
   delivery diagnostics).
2. In Edge Function Secrets add `NEWSLETTER_WORKER_SECRET`: a newly generated random secret,
   at least 32 bytes. `SMTP_PASSWORD` and `SITE_URL` are already set for order emails.
3. Deploy `functions/newsletter-emails` (with `email-template.ts`) using the repository
   `config.toml`: `verify_jwt = false` is deliberate; the worker checks its private
   `x-newsletter-secret` header and accepts no recipients or content from the caller.
4. In Database > Vault create `newsletter_worker_url` (the full
   `/functions/v1/newsletter-emails` URL) and `newsletter_worker_secret` (same value as
   `NEWSLETTER_WORKER_SECRET`).
5. Review and run `newsletter-emails-activate.sql`: it adds the wake-up trigger and the
   `tawakkul-newsletter-emails` cron job. This step enables real delivery.
   The script is safe to run again; re-run it after the details migration so each worker
   call is recorded and the details window can show the worker's latest answer.

Check the Hostinger plan's daily sending limit before sending to a large list; lower
`batchSize` in `functions/newsletter-emails/index.ts` if needed. Bulk mail to Gmail/Yahoo
also needs SPF, DKIM and DMARC on `tawakkulmodest.com`.

## Verification after activation

- Subscribe a controlled test address in English and another in Arabic. Send a campaign
  to each audience; verify language, button link, image, unsubscribe link and counts.
- Click unsubscribe in a received email: the page confirms, the address shows as
  unsubscribed in Admin, and later campaigns skip it. Subscribe again: it reactivates.
- As guest/customer, all `*_admin_newsletter_*` RPCs must fail with 42501 and
  `claim_newsletter_emails` / `finish_newsletter_email` must not be executable.
- Inspect `tawakkul_private.newsletter_deliveries` for `attempts`, `sent_at`,
  `cancelled_at` and `last_error`. Do not log subscriber addresses.
