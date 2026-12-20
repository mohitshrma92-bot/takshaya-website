-- Script 20: the final bill
--
-- Each marketplace order gets one bill for the buyer: price or lease charge, freight, GST on each,
-- the total, then advance paid, credit notes and the balance due with a due date.
--   * GST has one rate for the goods and one for the freight (default 18 each, set per order by the team;
--     check the right rates with your CA).
--   * The advance is a percentage of the total, set per order by the team.
--   * A credit period (days) counts from delivery. Takshaya settles the seller on delivery and carries
--     the buyer's credit period.
--   * A credit note lowers the buyer's balance, with a reason. Only the buyer and the team see the bill.
--   * A lease deposit is shown on its own line: it is refundable and is not part of the total.
-- Run after 019. Safe to run more than once.

alter table public.orders
  add column if not exists gst_goods_rate   numeric(5,2) not null default 18,
  add column if not exists gst_freight_rate numeric(5,2) not null default 18,
  add column if not exists advance_pct      numeric(5,2) not null default 0,
  add column if not exists credit_days      int          not null default 0;
alter table public.orders drop constraint if exists orders_bill_terms_check;
alter table public.orders add constraint orders_bill_terms_check check (
  gst_goods_rate between 0 and 28 and gst_freight_rate between 0 and 28
  and advance_pct between 0 and 100 and credit_days between 0 and 180);

create table if not exists public.order_credit_notes (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  note_no    text not null,
  amount     numeric(14,2) not null check (amount > 0),
  reason     text not null check (length(trim(reason)) between 3 and 500),
  issued_by  uuid not null,
  issued_at  timestamptz not null default now()
);
create index if not exists order_credit_notes_order_idx on public.order_credit_notes (order_id);
alter table public.order_credit_notes enable row level security;
revoke all on public.order_credit_notes from public, anon, authenticated;
-- no direct access: the buyer and team read them through order_bill()

-- Set the terms of one order.
create or replace function public.set_order_terms(
  p_order uuid, p_gst_goods numeric, p_gst_freight numeric, p_advance_pct numeric, p_credit_days int
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_o public.orders%rowtype;
begin
  if not public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
    raise exception 'Only the Takshaya team can change bill terms.';
  end if;
  select * into v_o from public.orders where id = p_order;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.status in ('CLOSED', 'CANCELLED') then
    raise exception 'The terms of a % order cannot be changed.', lower(v_o.status);
  end if;
  if p_gst_goods is null or p_gst_freight is null or p_advance_pct is null or p_credit_days is null
     or p_gst_goods not between 0 and 28 or p_gst_freight not between 0 and 28
     or p_advance_pct not between 0 and 100 or p_credit_days not between 0 and 180 then
    raise exception 'GST must be 0 to 28, advance 0 to 100 and credit period 0 to 180 days.';
  end if;
  update public.orders
     set gst_goods_rate = round(p_gst_goods, 2), gst_freight_rate = round(p_gst_freight, 2),
         advance_pct = round(p_advance_pct, 2), credit_days = p_credit_days
   where id = p_order;
  perform public.log_audit('order.bill_terms', 'orders', p_order::text, jsonb_build_object(
    'gst_goods', p_gst_goods, 'gst_freight', p_gst_freight, 'advance_pct', p_advance_pct, 'credit_days', p_credit_days));
end;
$$;

-- Issue a credit note against an order.
create or replace function public.issue_credit_note(p_order uuid, p_amount numeric, p_reason text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_o public.orders%rowtype;
  v_bill jsonb;
  v_id uuid;
  v_no text;
begin
  if not public.has_staff_role(array['platform_admin', 'finance']) then
    raise exception 'Only finance or a platform admin can issue a credit note.';
  end if;
  select * into v_o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.status = 'CANCELLED' then raise exception 'A cancelled order cannot have a credit note.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a credit note amount above zero.'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Give a reason for the credit note.'; end if;
  v_bill := public.order_bill(p_order);
  if round(p_amount, 2) > (v_bill->>'total')::numeric - (v_bill->>'credit_notes_total')::numeric then
    raise exception 'A credit note cannot be more than the bill total less earlier credit notes.';
  end if;
  v_no := 'CN-' || v_o.order_no || '-' || (select count(*) + 1 from public.order_credit_notes where order_id = p_order);
  insert into public.order_credit_notes (order_id, note_no, amount, reason, issued_by)
  values (p_order, v_no, round(p_amount, 2), trim(p_reason), auth.uid())
  returning id into v_id;
  perform public.log_audit('order.credit_note', 'orders', p_order::text,
    jsonb_build_object('note_no', v_no, 'amount', round(p_amount, 2)));
  perform public.notify_user(v_o.buyer_id, 'credit_note', 'Credit note issued',
    'A credit note ' || v_no || ' was issued on order ' || v_o.order_no || '.', '/orders/' || v_o.id);
  return v_id;
end;
$$;

-- The bill. Only the buyer and the team can read it; the seller cannot.
create or replace function public.order_bill(p_order uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_o public.orders%rowtype;
  v_goods numeric(14,2); v_freight numeric(14,2);
  v_gst_g numeric(14,2); v_gst_f numeric(14,2); v_total numeric(14,2);
  v_adv_due numeric(14,2); v_paid numeric(14,2); v_adv_paid numeric(14,2);
  v_cn numeric(14,2); v_notes jsonb; v_dep jsonb;
  v_staff boolean := public.has_staff_role(array['platform_admin', 'operations', 'finance']);
begin
  select * into v_o from public.orders where id = p_order;
  if not found or not (v_staff or v_o.buyer_id = auth.uid()) then
    raise exception 'Order not found.';
  end if;

  v_goods   := coalesce(v_o.buyer_price, 0);
  v_freight := coalesce(v_o.freight_charged, 0);
  v_gst_g   := round(v_goods * v_o.gst_goods_rate / 100, 2);
  v_gst_f   := round(v_freight * v_o.gst_freight_rate / 100, 2);
  v_total   := v_goods + v_freight + v_gst_g + v_gst_f;
  v_adv_due := round(v_total * v_o.advance_pct / 100, 2);

  select coalesce(sum(amount) filter (where milestone <> 'security_deposit' and status in ('received', 'released')), 0),
         coalesce(sum(amount) filter (where milestone = 'order_advance' and status in ('received', 'released')), 0)
    into v_paid, v_adv_paid
    from public.payments where order_id = p_order;

  select coalesce(sum(amount), 0),
         coalesce(jsonb_agg(jsonb_build_object('note_no', note_no, 'amount', amount, 'reason', reason, 'issued_at', issued_at)
                  order by issued_at), '[]'::jsonb)
    into v_cn, v_notes
    from public.order_credit_notes where order_id = p_order;

  select jsonb_build_object('amount', amount, 'status', status) into v_dep
    from public.payments where order_id = p_order and milestone = 'security_deposit';

  return jsonb_build_object(
    'order_no', v_o.order_no, 'deal_type', v_o.deal_type, 'status', v_o.status,
    'goods', v_goods, 'freight', v_freight,
    'gst_goods_rate', v_o.gst_goods_rate, 'gst_goods', v_gst_g,
    'gst_freight_rate', v_o.gst_freight_rate, 'gst_freight', v_gst_f,
    'total', v_total,
    'advance_pct', v_o.advance_pct, 'advance_due', v_adv_due, 'advance_paid', v_adv_paid,
    'paid', v_paid,
    'credit_notes_total', v_cn, 'credit_notes', v_notes,
    'balance_due', v_total - v_cn - v_paid,
    'credit_days', v_o.credit_days,
    'due_date', case when v_o.ends_on is not null then v_o.ends_on + v_o.credit_days end,
    'deposit_amount', v_o.deposit_amount,
    'deposit', v_dep);
end;
$$;

revoke all on function public.set_order_terms(uuid, numeric, numeric, numeric, int) from public, anon;
revoke all on function public.issue_credit_note(uuid, numeric, text) from public, anon;
revoke all on function public.order_bill(uuid) from public, anon;
grant execute on function public.set_order_terms(uuid, numeric, numeric, numeric, int) to authenticated;
grant execute on function public.issue_credit_note(uuid, numeric, text) to authenticated;
grant execute on function public.order_bill(uuid) to authenticated;

-- Terms and credit notes: the buyer's bill terms may be read through order_bill only. Keep the new
-- order columns out of direct reads (the orders table is column-limited).
notify pgrst, 'reload schema';
