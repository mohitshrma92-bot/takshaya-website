-- Script 13: Takshaya's pricing on self-serve quotes and orders
--
-- A seller quotes a price (say 100000). Takshaya adds a fee on each side:
--   the buyer sees and pays   100000 + 2.5% = 102500
--   the seller is settled     100000 - 2.5% =  97500
-- Neither side sees the other's figure or the fee percentages. Only the team sees all three.
-- The percentages come from the settings below and are fixed on each quote when it is sent,
-- so a later change never alters a quote a buyer is already looking at.
-- Existing orders and already-closed quotes keep their old figures (no fee). Quotes still
-- waiting for an answer get the current fee.
-- Run after 003 to 005. Safe to run more than once.

-- 1. Settings --------------------------------------------------------------------------------

insert into public.app_settings (key, value) values ('buyer_fee_pct', '2.5'), ('supplier_fee_pct', '2.5')
on conflict (key) do nothing;

create or replace function public.fee_pct(p_key text)
returns numeric
language sql stable security definer
set search_path = public, pg_temp
as $$
  select least(greatest(coalesce((select (value #>> '{}')::numeric from public.app_settings where key = p_key), 2.5), 0), 20);
$$;
revoke all on function public.fee_pct(text) from public, anon, authenticated;

-- 2. Fees on quotes (fixed when the quote is sent) ------------------------------------------------

alter table public.quotes
  add column if not exists buyer_fee_pct    numeric(5,2) not null default 0 check (buyer_fee_pct between 0 and 20),
  add column if not exists supplier_fee_pct numeric(5,2) not null default 0 check (supplier_fee_pct between 0 and 20);

create or replace function public.quotes_set_fees()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  new.buyer_fee_pct := public.fee_pct('buyer_fee_pct');
  new.supplier_fee_pct := public.fee_pct('supplier_fee_pct');
  return new;
end;
$$;
revoke all on function public.quotes_set_fees() from public, anon, authenticated;

drop trigger if exists quotes_set_fees_trg on public.quotes;
create trigger quotes_set_fees_trg before insert on public.quotes
  for each row execute function public.quotes_set_fees();

-- Quotes still waiting for an answer get the current fee.
update public.quotes set buyer_fee_pct = public.fee_pct('buyer_fee_pct'),
                         supplier_fee_pct = public.fee_pct('supplier_fee_pct')
 where status = 'SUBMITTED' and buyer_fee_pct = 0 and supplier_fee_pct = 0;

-- 3. Fees and figures on orders --------------------------------------------------------------------

alter table public.orders
  add column if not exists buyer_fee_pct    numeric(5,2) not null default 0 check (buyer_fee_pct between 0 and 20),
  add column if not exists supplier_fee_pct numeric(5,2) not null default 0 check (supplier_fee_pct between 0 and 20),
  add column if not exists buyer_price      numeric(14,2),
  add column if not exists supplier_payout  numeric(14,2);

-- orders.amount is the supplier's quote (the base). The other two are always worked out from it.
create or replace function public.orders_price()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.buyer_price := round(new.amount * (1 + new.buyer_fee_pct / 100), 2);
  new.supplier_payout := round(new.amount * (1 - new.supplier_fee_pct / 100), 2);
  return new;
end;
$$;

drop trigger if exists orders_price_trg on public.orders;
create trigger orders_price_trg before insert or update on public.orders
  for each row execute function public.orders_price();

update public.orders set amount = amount;  -- fills the two figures for existing orders

-- The money columns on orders are hidden from everyone using the website directly.
-- People read orders through my_orders, which shows each person only their own figure.
revoke select on public.orders from authenticated;
grant select (id, order_no, rfq_id, quote_id, buyer_id, seller_id, tool_id, status,
              starts_on, ends_on, created_at, updated_at) on public.orders to authenticated;

-- 4. Placing an order copies the fees from the quote ------------------------------------------------------

create or replace function public.accept_quote(p_quote_id uuid)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_q     public.quotes%rowtype;
  v_rfq   public.rfqs%rowtype;
  v_tool  public.tools%rowtype;
  v_order uuid;
begin
  if v_uid is null or not public.is_approved() then
    raise exception 'Your company must be verified to place orders.';
  end if;

  select * into v_q from public.quotes where id = p_quote_id for update;
  if not found or v_q.status <> 'SUBMITTED' then
    raise exception 'This quote is no longer available.';
  end if;

  select * into v_rfq from public.rfqs where id = v_q.rfq_id for update;
  if v_rfq.buyer_id <> v_uid then
    raise exception 'This quote is no longer available.';
  end if;
  if v_rfq.status not in ('OPEN', 'QUOTED') then
    raise exception 'This request is already closed.';
  end if;
  if v_q.valid_until is not null and v_q.valid_until < current_date then
    raise exception 'This quote has expired.';
  end if;
  if not public.user_is_approved(v_q.seller_id) then
    raise exception 'This quote is no longer available.';
  end if;

  select * into v_tool from public.tools where id = v_q.tool_id for update;
  if v_tool.status <> 'AVAILABLE' then
    raise exception 'This tool is no longer available.';
  end if;

  insert into public.orders (rfq_id, quote_id, buyer_id, seller_id, tool_id, amount,
                             buyer_fee_pct, supplier_fee_pct)
  values (v_rfq.id, v_q.id, v_uid, v_q.seller_id, v_q.tool_id, v_q.amount,
          v_q.buyer_fee_pct, v_q.supplier_fee_pct)
  returning id into v_order;

  update public.quotes set status = 'ACCEPTED' where id = v_q.id;
  update public.quotes set status = 'REJECTED'
   where rfq_id = v_rfq.id and id <> v_q.id and status = 'SUBMITTED';
  update public.rfqs  set status = 'AWARDED' where id = v_rfq.id;
  update public.tools set status = 'RESERVED' where id = v_tool.id;

  perform public.add_order_event(v_order, null, 'PLACED', 'Order placed from a quote.');
  perform public.log_audit('order.place', 'order', v_order::text,
    jsonb_build_object('quote', v_q.id, 'amount', v_q.amount));
  return v_order;
end;
$$;

-- 5. What each person sees ---------------------------------------------------------------------------------

-- Buyers: the quote price plus the buyer fee (shown as the price).
drop view if exists public.quotes_received;
create view public.quotes_received with (security_invoker = false) as
  select q.id, q.rfq_id,
         round(q.amount * (1 + q.buyer_fee_pct / 100), 2)::numeric(14,2) as amount,
         q.terms, q.valid_until, q.status, q.created_at,
         t.id as tool_id, t.tool_code, t.tool_type, t.title as tool_title,
         t.specs as tool_specs, t.city as tool_city, t.state as tool_state,
         t.condition_grade as tool_condition, t.total_shots as tool_total_shots
  from public.quotes q
  join public.rfqs  r on r.id = q.rfq_id
  join public.tools t on t.id = q.tool_id
  where r.buyer_id = auth.uid();

-- Orders: the buyer sees the buyer price, the seller sees what they will be settled, the team sees all.
drop view if exists public.my_orders;
create view public.my_orders with (security_invoker = false) as
  select o.id, o.order_no, o.status,
         case when o.seller_id = auth.uid() and o.buyer_id <> auth.uid() then o.supplier_payout
              else o.buyer_price end as amount,
         o.starts_on, o.ends_on,
         o.created_at, o.updated_at, o.rfq_id, o.tool_id,
         t.tool_code, t.title as tool_title, t.tool_type,
         o.buyer_id, o.seller_id,
         (select a.legal_company_name from public.verification_applications a
           where a.user_id = o.buyer_id and a.status <> 'REJECTED'
           order by a.submitted_at desc nulls last limit 1) as buyer_name,
         (select a.legal_company_name from public.verification_applications a
           where a.user_id = o.seller_id and a.status <> 'REJECTED'
           order by a.submitted_at desc nulls last limit 1) as seller_name,
         (o.buyer_id = auth.uid())  as i_am_buyer,
         (o.seller_id = auth.uid()) as i_am_seller,
         -- team only (null for everyone else)
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.amount end as base_amount,
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.buyer_price end as buyer_price,
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.supplier_payout end as supplier_payout,
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.buyer_fee_pct end as buyer_fee_pct,
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.supplier_fee_pct end as supplier_fee_pct
  from public.orders o
  join public.tools t on t.id = o.tool_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);

-- Payments: a payment is recorded in the buyer's terms (what the buyer paid). The buyer sees that
-- amount. The seller sees the matching share of what they will be settled (the same proportion of
-- their payout), so neither side sees the other's figure. The team sees the recorded amount.
-- Read payments through this view.
drop view if exists public.my_payments;
create view public.my_payments with (security_invoker = false) as
  select p.id, p.order_id, p.milestone, p.status, p.provider, p.provider_ref,
         p.recorded_by, p.approved_by, p.at,
         case
           when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then p.amount
           when o.buyer_id = auth.uid() then p.amount
           when o.seller_id = auth.uid() and o.buyer_price > 0
             then round(p.amount * o.supplier_payout / o.buyer_price, 2)
         end::numeric(14,2) as amount
  from public.payments p
  join public.orders o on o.id = p.order_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);

revoke all on public.my_payments from public, anon;
grant select on public.my_payments to authenticated;
revoke select on public.payments from authenticated;

-- dropping a view removes its permissions, so set them again
revoke all on public.my_orders, public.quotes_received from public, anon, authenticated;
grant select on public.my_orders, public.quotes_received to authenticated;

notify pgrst, 'reload schema';
