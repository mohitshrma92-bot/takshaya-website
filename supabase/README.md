# Supabase setup

## 1. Run the migration

Open your Supabase project, go to **SQL Editor**, paste `migrations/001_verification_applications.sql` and run it. It is safe to run more than once.

It sets up:
- the `verification_applications` table (a company sees only its own row, and cannot approve itself)
- a `staff_users` table for the Takshaya team
- a private `kyc-documents` storage bucket, with each company limited to its own folder

If the unique-index step fails, you have duplicate applications for one user. Remove the extras and run it again.

### Second script (documents and the review screen)

After the first script, run `migrations/002_documents_and_review.sql` the same way.
**Run it before the website update goes live.** The new submit form saves a list of uploaded documents, and new applications fail until the script has added that column.

### Third script (tools, requests, orders)

Run `migrations/003_tools_rfq_orders.sql` the same way, after 001 and 002. It adds:
- tool listings (a new or edited listing is hidden until a reviewer approves it)
- requests (RFQs), either sent to one listing or open to every matching verified owner
- quotes, orders, a status timeline, usage counts, hand-over and return inspections
- payment records (this only records payments, it does not move money)
- an audit log, dashboard summaries and three private file buckets

How privacy works: buyers browse `marketplace_tools`, owners browse `rfq_inbox`, buyers read `quotes_received`. None of these show the other company's name or id. Names appear only in `my_orders`, once an order exists.

Orders, quotes and payments change only through the database functions in this script, which check who may take each step and in what order. It was tested end to end on a local Postgres, including attempts to skip steps, read other companies' data and approve oneself.

Payments: `release_payment` can require a second person. It is off, so one finance person can release. Once there is a second one, run:

```sql
update public.app_settings set value = 'true' where key = 'require_second_approver';
```

To act as finance or operations, add yourself the same way as a reviewer (step 2) with role `finance` or `operations`.

### Fourth script (security tightening)

Run `migrations/004_hardening.sql` after 003. It removes permissions nobody needs, limits how many requests (20 a day) and listings (200) one account can create, and stops an order being cancelled while a payment is recorded on it (refund first).

### Fifth script and email notifications

Run `migrations/005_notifications.sql` the same way. From then on, important events create a notification inside the site (the bell in the top bar): a new enquiry or quote, a new order and each order step, listing and verification decisions, payments, and reviews that need your team. Notifications use reference numbers only (RFQ-00012, ORD-00003), never company names.

To also send them by email through Resend:

1. **Create the function.** In Supabase go to **Edge Functions > Deploy a new function > Via Editor**. Name it `send-notifications`. Replace the sample code with the contents of `supabase/functions/send-notifications/index.ts`, then **Deploy**.
2. **Add its secrets.** In **Edge Functions > Secrets** add:
   - `RESEND_API_KEY`: your Resend API key
   - `FROM_EMAIL`: for example `Takshaya <no-reply@takshaya.com>`. Use the same sender you set for sign-up emails, so Resend already trusts it.
   - `WEBHOOK_SECRET`: any long random text (30+ characters). Keep a copy for step 3.
3. **Connect the database to the function.** Go to **Database > Webhooks > Create a new hook**:
   - Name: `send-notification-emails`
   - Table: `notifications`, event: **Insert**
   - Type: **Supabase Edge Functions**, function: `send-notifications`, method `POST`
   - Under HTTP headers add `x-webhook-secret` with the same value as `WEBHOOK_SECRET`.
4. **Test.** Raise a request or send a quote between two test companies. The other company should get the in-site notification at once and the email within a minute. If no email arrives, open the `notifications` table: the `email_error` column says what went wrong. Failed emails are retried the next time any notification is created.

If you do not do steps 1-3, notifications still work inside the site; only the email is skipped.

### Sixth script (email on/off switch)

Run `migrations/006_notification_preferences.sql` the same way. It adds a Settings page where each user can turn notification emails off. The bell inside Takshaya always stays on, and decisions about a company's verification are always emailed.

After merging, open your `send-notifications` function in Supabase (Edge Functions), replace its code with the new contents of `supabase/functions/send-notifications/index.ts`, and **Deploy** again. Until you redeploy, the switch is saved but the old function still emails everyone.

### Seventh script (managed operations, team only)

Run `migrations/007_managed_operations.sql` after 003. It adds the Takshaya team's own working tables: buyers and suppliers (a simple CRM), requirements, supplier quotes, managed orders with revenue and costs, and notes. Only people in `staff_users` can see or change them (admin and operations edit, finance can update order money fields). Members never see any of it.

The team uses it at `/ops` on the website: log a buyer's requirement, ask suppliers for quotes, compare them side by side, select one, create the order with your commission or margin, then track invoice and collection dates. The overview shows contacts, requirements, orders, revenue, contribution and overdue collections. Order value is shown separately and is never counted as revenue.

### Eighth script (order pricing)

Run `migrations/008_order_pricing.sql` after 007. Takshaya is the seller of record: the buyer is charged the supplier's quote plus 2.5%, the supplier is paid the quote minus 2.5%, and Takshaya keeps the difference. GST (18% by default) and freight are added to the buyer's invoice. The percentages can be changed on each order.

Example: quote 1,00,000, buyer price 1,02,500, supplier payout 97,500, Takshaya margin 5,000.

The database works the buyer price, supplier payout and margin out itself, so nobody can type them in by hand. The overview also shows a cash position: money paid to suppliers before the buyer has paid, invoices not yet collected, and what is still owed to suppliers.

### Ninth script (categories on listings)

Run `migrations/009_listing_categories.sql` after 003. Every listing gets one of the seven categories shown on the website, and the marketplace gets category tabs with counts. Existing listings become "Moulds & dies". Changing the category of a live listing sends it back for review, like any other edit. Shots and mould specifications apply only to moulds, dies and mould components.

### Tenth script (categories on requests)

Run `migrations/010_rfq_categories.sql` after 009. Requests now carry one of the seven categories. Open requests notify owners who have a live listing in that category, and an open request can be quoted only with a listing in the same category. Owners can filter their inbox by category. Existing requests become "Moulds & dies".

### Eleventh script (seven categories)

Run `migrations/011_remove_logistics_category.sql` after 007, 009 and 010. "Logistics & support" is no longer a category. Anything filed under it is kept: buyers and suppliers lose that tag, and requirements, listings and requests move to "Manufacturing services".

### Twelfth script (shipments)

Run `migrations/012_shipments.sql` after 007 and 008. After an order is confirmed, the team records delivery on the order: transport partner, booking and LR numbers, tracking link, addresses, quoted and actual cost, and when the transporter was paid. The buyer is charged the actual cost (the quote until the real cost is known) plus a margin of up to 5%, which the database enforces. The charge flows into the buyer's invoice total, and the margin into the order's contribution. The cash position shows what is still owed to transporters. A transport partner's API can fill the same record later.

### Thirteenth script (Takshaya's fee on self-serve quotes and orders)

Run `migrations/013_self_serve_pricing.sql` after 003 to 005 (and 008 if you use it). A seller's quote is shown to the buyer with the buyer fee added, and the seller is settled the quote minus the seller fee. Both default to 2.5%, so a quote of 1,00,000 shows the buyer 1,02,500 and settles the seller 97,500. Change them in `app_settings` (`buyer_fee_pct`, `supplier_fee_pct`):

```sql
update public.app_settings set value = '2.5' where key = 'buyer_fee_pct';
update public.app_settings set value = '2.5' where key = 'supplier_fee_pct';
```

The percentages are fixed on each quote when it is sent, so changing them later never alters a quote a buyer is already looking at. Existing orders and closed quotes keep their old figures (no fee); quotes still waiting for an answer get the current fee.

Neither side sees the fee or the other's figure. The money columns on orders can no longer be read directly: people read orders through `my_orders` and payments through `my_payments`, which show each person only their own amounts. Your team sees the seller quote, buyer price, payout and the difference.

### Fourteenth script (fee rates screen)

Run `migrations/014_fee_settings.sql` after 013. The team can then open **Fee rates** (`/ops/fees`) to see the buyer and seller fee rates with a live example. Only a platform admin can change them. A rate must be between 0 and 20, every change is logged with the old and new values, and a change applies to quotes sent from then on. Quotes already sent and orders already placed keep their rates.

### Fifteenth script (sign-ups in Buyers & suppliers)

Run `migrations/015_parties_from_signups.sql` after 007 and 011. Every company that signs up on the website now appears in **Buyers & suppliers** (contact, location, GSTIN, verification state, and the categories a seller has listed in), and the record updates when its application is submitted or reviewed. Whatever the team typed (status, notes, next steps, and a kind it chose) is never overwritten. The **Import website sign-ups** button re-imports everyone, including people who signed up but have not applied yet.

### Sixteenth script (delivery on the site's own orders)

Run `migrations/016_site_order_delivery.sql` after 012 and 013. Delivery now works on orders placed through the site as well as the team's managed orders. The team adds shipments (to the buyer, or back to the owner) on the order page with the same cost, margin (up to 5%) and booking details. The buyer sees the delivery status, tracking link and only the freight charge. The seller sees the status and tracking but never a charge. Cost, margin and transporter payments stay with the team. Buyer and seller are notified when a shipment is booked, in transit or delivered, using the order number only. The cash position counts transporters owed on both kinds of order.

## Seventeenth script — sub-categories

Run `017_subcategories.sql` after 009 and 010 (safe to run twice). It adds the list of 45 sub-categories under the seven categories, an optional `subcategory` on listings and requests, and the matching columns on the marketplace and seller-inbox views. The database rejects a sub-category that belongs to a different category. Changing the sub-category of a live listing sends it back for review, like a category change. There is no leasing or rental wording in the list.

## Eighteenth script — buyer and seller stay anonymous

Run `018_anonymous_parties.sql` after 013, 016 and 017 (safe to run twice). A buyer can no longer see the seller's company name, id or city, and a seller can no longer see the buyer's. Orders show "Takshaya" for the other side. The seller sees the pickup address and the buyer sees the delivery address, never the other's. The team sees everything. The marketplace and quotes show the state only.

Things the database cannot stop: a company name typed into a listing title, description or photo (for example a nameplate), and a name written inside an uploaded drawing. The team should check these when reviewing listings.

## Nineteenth script — sale or lease

Run `019_sale_or_lease.sql` after 018 (safe to run twice). Every listing is now either **For sale** or **For lease**, and an order follows the matching steps.

- **Sale:** the seller sends a price, the usual fee model applies. Steps: placed, confirmed, delivered (the buyer confirms), closed. The tool then leaves the seller's catalogue.
- **Lease:** the owner declares the tool's value. The charge is worked out per month, pro rata by the day: the buyer pays 15% of the value per month, of which 10% goes to the owner and 5% is Takshaya's. A refundable security deposit of 50% of the value is recorded as a payment (milestone "Security deposit") and must be refunded before the lease can be closed. Steps: placed, confirmed, hand-over inspection, running, returned, return inspection, closed.
- The percentages are on the **Fee rates** screen (Lease rates). Quotes keep the rates they were made with. Buyers and owners see amounts only.
- Existing orders that already had a hand-over, usage or start date are kept as leases; all others become sales.
- The script does not move money. Holding a deposit may need a payment partner and tax advice.

## Twentieth script — the final bill

Run `020_order_bill.sql` after 019 (safe to run twice). Each marketplace order gets one bill for the buyer: price or lease charge, delivery (freight), GST on each, the total, then advance paid, credit notes and the balance due with a due date.

- GST has one rate for the goods and one for the delivery (both default to 18%; set per order by the team, and check the right rates with your CA).
- The advance is a percentage of the total, set per order by the team. A credit period (days) counts from delivery; Takshaya settles the seller on delivery and carries the buyer's credit period.
- A credit note (finance or platform admin) lowers the buyer's balance, with a reason, and the buyer is notified.
- A lease deposit is shown on its own line and is not part of the total.
- Only the buyer and the team can read the bill. The seller cannot.
- This is a bill view, not a GST tax invoice. An invoice PDF with GSTIN, HSN and invoice numbers is not built yet.

## 2. Make yourself a reviewer

Replace the email with your own sign-up email:

```sql
insert into public.staff_users (user_id, role)
select id, 'platform_admin' from auth.users where email = 'you@example.com';
```

## 3. Approve a company (until the admin screen exists)

Approved companies can open the marketplace and RFQs. In the SQL Editor:

```sql
update public.verification_applications
set status = 'APPROVED', reviewed_at = now()
where id = '<application id>';
```

Other statuses: `PENDING_REVIEW`, `UNDER_REVIEW`, `REJECTED` (set `rejection_reason` too), `SUSPENDED`.

## 4. Check before launch (Supabase dashboard settings)

These live in the dashboard, not in code, so check them by hand:

- **Authentication > Providers > Email:** "Confirm email" on.
- **Authentication > Policies (or Attack Protection):** minimum password length 8 or more; turn on leaked-password protection and CAPTCHA if your plan allows it.
- **Authentication > Rate limits:** leave the defaults on, or tighten them.
- **Admin accounts:** keep the number of `staff_users` small. Use a strong, unique password and an authenticator app if available. Remove people who leave.
- **Database > Backups:** confirm daily backups are on. Point-in-time recovery is worth having once real orders exist.
- **Storage:** all four buckets (`kyc-documents`, `tool-photos`, `rfq-files`, `inspection-photos`) must say "Private".
- **Logs / advisors:** open Advisors > Security once a month. The views `marketplace_tools`, `rfq_inbox`, `quotes_received` and `my_orders` may be flagged as "security definer". That is deliberate: they hide the other company's name.

Also:

- Confirm every table shows "RLS enabled" in the Table Editor.
- Never put the `service_role` key in the website code. The site uses only the publishable key.
