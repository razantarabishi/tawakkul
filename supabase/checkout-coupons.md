# Checkout coupons and saved details

Apply `migrations/20261214143406_admin_checkout_coupons.sql` once in the
Tawakkul project's SQL Editor, after the existing shopping-bag checkout migration
`20261210110648_shopping_bag_checkout.sql`. Run the whole file as one transaction.
No changes from this migration have been applied to the hosted project by Codex.

The migration reuses `tawakkul_private.checkout_discounts` (it is in the private
schema, so it is not shown in the public table list). It adds a version number
for concurrent edits and manager-only list/save RPCs. It does not seed coupons,
expose the coupon table, change orders, or change the existing checkout pricing
rules. No new coupon table or cron job is required.

After applying, open `/admin/coupons`. Add a code, percentage, currency, minimum
subtotal and start time. Enable it and optionally set an end time. Dates are
entered in the device's local time and stored as absolute timestamps. The
existing quote and submit functions reject disabled, scheduled, expired,
wrong-currency and below-minimum coupons on the server. Re-enabling an expired
code also requires changing its end time. Changing a code's rules does not
reprice old orders. Currency choices come from active delivery configuration.

The migration also adds `get_saved_checkout_contact()`: signed-in customers can
read only their own latest submitted checkout contact/address. Guests cannot
call it. Order notes are deliberately excluded. It does not read another
customer's orders or create an address book. Profile name/phone and account
email populate checkout; the last checkout address fills empty, untouched
address fields. Guests and first-time customers enter their address normally.

Validation performed in an ephemeral local PostgreSQL engine: migration applies;
manager create/list/update; duplicate code; invalid percentage/dates/currency;
stale version; guest/customer management denial; private-table access denial;
active discount calculation; disabled/expired/scheduled/minimum rejection;
saved-address ownership and missing-address results. Twenty checks passed.

Before using on the hosted project, verify with manager/customer/guest sessions:

- Manager: create and edit a coupon; stop/re-enable it; check scheduled/expired
  statuses and concurrent-edit conflicts.
- Customer/guest: apply an eligible code and confirm the server total; reject
  disabled/expired codes; keep the bag intact when applying an empty/invalid code.
- Customer: prefill their own profile/last address, preserve manual edits and
  clear checkout details when switching accounts or signing out.

No real coupon, order, or customer record was created during validation.
