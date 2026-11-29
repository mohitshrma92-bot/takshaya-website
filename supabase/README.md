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
- **Storage:** all five buckets (`kyc-documents`, `tool-photos`, `rfq-files`, `inspection-photos`) must say "Private".
- **Logs / advisors:** open Advisors > Security once a month. The views `marketplace_tools`, `rfq_inbox`, `quotes_received` and `my_orders` may be flagged as "security definer". That is deliberate: they hide the other company's name.

Also:

- In **Authentication > Providers > Email**, keep "Confirm email" on.
- Confirm both tables above show "RLS enabled" in the Table Editor.
- Never put the `service_role` key in the website code. The site uses only the publishable key.
