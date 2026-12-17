# Order emails and Admin notifications

Implementation is local until the SQL and Edge Function are deployed to **Tawakkul**.
The connected Supabase account did not list the configured production project
`abbhyxixyhurngmnizwu`; do not deploy this to Nestora or another available project.

## Behavior

- A committed order creates one manager notification and, for checkout orders,
  an immutable receipt snapshot plus independent customer and manager email jobs.
- The customer receives a Tawakkul receipt with saved line prices, quantities,
  variants, custom measurements, notes, shipping, discount and total. The receipt
  explicitly says payment has not been collected. The current checkout has no
  saved payment method, payment fee or verified payment status; none is invented.
- The manager receives **New customer order**, customer and delivery details,
  sizing and a link to `/admin/orders/:id`. Reply-To is the customer's supplied
  email. Both messages are sent from `info@tawakkulmodest.com`; the website cannot
  send as the customer's mailbox.
- The header bell lists eight recent orders and an exact unread count. Messages
  contains all notifications, 20 per page. Clicking an order marks it read for
  that manager. Managers have independent persistent read receipts.
- Realtime inserts refresh the bell. Focus and 30-second reconciliation recover
  missed events. All reads and read changes require the existing trusted manager
  role on the backend. Customers/guests cannot read notifications or send mail.
- No historical orders are emailed or added to notifications by this migration.
  Legacy tailoring orders without checkout email details get an Admin notification
  only. Existing order submission, retry keys, totals and inventory behavior remain.

## Activation

1. Reconnect Hostinger and connect the Supabase account that owns Tawakkul. Confirm
   the **actual database** matches the prerequisite migrations, including checkout
   and order image migrations, before running the new migration.
2. Review and apply `migrations/20261216120000_order_notifications.sql` in Tawakkul.
   It adds tables, manager RPCs, a deferred order trigger, service-only mail RPCs
   and the notification table to the Realtime publication. It changes no orders,
   prices, stock, existing RLS policies or payment records.
3. In Supabase Edge Function Secrets, set:

   | Secret                      | Value                                                                  |
   | --------------------------- | ---------------------------------------------------------------------- |
   | `SMTP_PASSWORD`             | Password for `info@tawakkulmodest.com` (enter only in secret settings) |
   | `SITE_URL`                  | Actual public Tawakkul HTTPS origin, used for Admin links              |
   | `ORDER_EMAIL_WORKER_SECRET` | A newly generated random secret, at least 32 bytes                     |

   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` automatically.
   Keep all secrets out of Angular environment files, logs, Git and chat.

4. Deploy `functions/order-emails/index.ts` with the adjacent `email-template.ts`
   to Tawakkul. Use the repository `config.toml`: `verify_jwt = false` is deliberate;
   this worker checks its private `x-order-email-secret` header on every request.
   It accepts no recipient, content or order ID from the caller. Only DB jobs
   determine what it sends. Nodemailer is pinned server-side; Angular's package
   manifest and lockfile are unchanged.
5. In Database > Vault, create:

   - `order_email_worker_url`: Tawakkul's full `/functions/v1/order-emails` URL.
   - `order_email_worker_secret`: same value as `ORDER_EMAIL_WORKER_SECRET`.

6. Review and execute `order-notifications-activate.sql`. It enables pg_net and
   pg_cron if necessary, adds an immediate post-commit wake-up, and schedules a
   retry worker every minute. This step enables real delivery. SMTP uses
   `smtp.hostinger.com`, TLS, port 465. Verify the mailbox is active and its domain
   has the intended MX/SPF/DKIM/DMARC settings; preserve existing DNS records.

Both delivery jobs are queued by the same transaction and processed concurrently.
Inbox arrival times depend on Hostinger and receiving mail providers. Failures
never roll back a successfully submitted order. Each delivery has an atomic
five-minute lease, up to six attempts and increasing retry delays. Sent jobs are
not claimed again. SMTP cannot guarantee exactly-once delivery if acceptance occurs
immediately before a worker crash or a receipt write fails; a stable Message-ID
helps identification but is not an SMTP deduplication guarantee. After six failed
attempts, staff must investigate the queue and provider limits before retrying.

## Verification after activation

- Use an approved test order and controlled recipient: verify one customer receipt,
  one manager message, correct saved totals/variants/notes, distinct wording, and
  manager Reply-To. Verify replaying the checkout retry key creates no extra jobs.
- Test guest/customer accounts: both manager RPCs and direct notification SELECT
  must be denied or return no rows. Both email RPCs must be denied even to managers;
  they are executable only by the backend `service_role`.
- Verify the bell updates in an open manager tab, unread state survives reload,
  another manager has independent receipts, and keyboard focus returns after
  dismissing the popover. Check English/Arabic at 375, 768 and 1440 px.
- Check direct navigation and back/forward for `/`, `/admin`, `/admin/dashboard`,
  `/admin/messages`, and `/admin/orders/:id`.
- Simulate a temporary SMTP failure in a safe environment. Confirm accepted orders
  remain saved and retries do not resend already acknowledged deliveries.
- Inspect `tawakkul_private.order_email_outbox` for `attempts`, `sent_at`,
  `leased_until` and sanitized `last_error`. Do not display or log snapshot PII.

## References

- [Hostinger SMTP configuration](https://www.hostinger.com/support/1575756-how-to-get-email-account-configuration-details-for-hostinger-email/)
- [Supabase Edge Function network limits](https://supabase.com/docs/guides/functions/limits)
- [Scheduling Edge Functions with Vault and pg_cron](https://supabase.com/docs/guides/functions/schedule-functions)

Server-generated email HTML uses inline mail-client styles outside the Angular
application. All added Angular UI uses Tailwind utilities without stylesheets.
