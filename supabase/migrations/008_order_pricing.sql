-- Script 8: order pricing for Takshaya as the seller of record (principal-to-principal)
--
-- Example: the supplier quotes 100000.
--   buyer is charged  100000 + 2.5% = 102500   (Takshaya invoices the buyer)
--   supplier receives 100000 - 2.5% =  97500   (supplier invoices Takshaya)
--   Takshaya keeps    5000 (booked as product margin)
-- GST and freight are added on top of the buyer price.
--
-- Safe to run more than once. Run after 007.

-- 1. New order columns ---------------------------------------------------------------

alter table public.managed_orders
  add column if not exists base_amount          numeric(14,2) check (base_amount > 0),
  add column if not exists buyer_fee_pct        numeric(5,2) not null default 2.5 check (buyer_fee_pct between 0 and 20),
  add column if not exists supplier_fee_pct     numeric(5,2) not null default 2.5 check (supplier_fee_pct between 0 and 20),
  add column if not exists buyer_price          numeric(14,2),
  add column if not exists supplier_payout      numeric(14,2),
  add column if not exists gst_rate             numeric(5,2) not null default 18 check (gst_rate between 0 and 40),
  add column if not exists freight_amount       numeric(14,2) not null default 0 check (freight_amount >= 0),
  add column if not exists supplier_invoice_no  text check (length(supplier_invoice_no) <= 100),
  add column if not exists supplier_invoice_date date;

alter table public.managed_orders alter column model set default 'reseller';

-- What the buyer is invoiced in total (price + GST + freight).
alter table public.managed_orders drop column if exists buyer_total;
alter table public.managed_orders add column buyer_total numeric(14,2) generated always as (
  round(buyer_price * (1 + gst_rate / 100) + freight_amount, 2)
) stored;

-- 2. Keep the money fields consistent --------------------------------------------------
-- When an order has a base amount, the buyer price, supplier payout and Takshaya's
-- margin are always worked out from it. Nobody can type them in by hand.

create or replace function public.managed_orders_price()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.base_amount is not null then
    new.buyer_price        := round(new.base_amount * (1 + new.buyer_fee_pct / 100), 2);
    new.supplier_payout    := round(new.base_amount * (1 - new.supplier_fee_pct / 100), 2);
    new.gmv                := new.buyer_price;
    new.commission_revenue := 0;
    new.service_revenue    := 0;
    new.product_margin     := new.buyer_price - new.supplier_payout;
  end if;
  return new;
end;
$$;

drop trigger if exists managed_orders_price on public.managed_orders;
create trigger managed_orders_price
  before insert or update on public.managed_orders
  for each row execute function public.managed_orders_price();

-- 3. Create an order from the selected quote ----------------------------------------------

drop function if exists public.create_order_from_quote(uuid, text, numeric, numeric, numeric, numeric, text);

create or replace function public.create_order_from_quote(
  p_quote_id uuid,
  p_buyer_fee_pct numeric default 2.5,
  p_supplier_fee_pct numeric default 2.5,
  p_direct_costs numeric default 0,
  p_po text default null,
  p_gst_rate numeric default 18,
  p_freight numeric default 0
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_q   public.supplier_quotes%rowtype;
  v_r   public.requirements%rowtype;
  v_id  uuid;
begin
  if not public.has_staff_role(array['platform_admin', 'operations']) then
    raise exception 'Only the Takshaya team can create orders.';
  end if;

  select * into v_q from public.supplier_quotes where id = p_quote_id for update;
  if not found or v_q.status <> 'SELECTED' or v_q.amount is null then
    raise exception 'Select the supplier quote first.';
  end if;

  select * into v_r from public.requirements where id = v_q.requirement_id for update;
  if v_r.status in ('ORDERED', 'LOST', 'CANCELLED') then
    raise exception 'This requirement is already % and cannot take a new order.', v_r.status;
  end if;
  if exists (select 1 from public.managed_orders where quote_id = p_quote_id) then
    raise exception 'An order already exists for this quote.';
  end if;

  insert into public.managed_orders
    (requirement_id, quote_id, buyer_party_id, supplier_party_id, model, description, po_number,
     gmv, base_amount, buyer_fee_pct, supplier_fee_pct, gst_rate, freight_amount, direct_costs)
  values
    (v_r.id, v_q.id, v_r.buyer_party_id, v_q.supplier_party_id, 'reseller', v_r.title, nullif(trim(p_po), ''),
     v_q.amount, v_q.amount, coalesce(p_buyer_fee_pct, 2.5), coalesce(p_supplier_fee_pct, 2.5),
     coalesce(p_gst_rate, 18), coalesce(p_freight, 0), coalesce(p_direct_costs, 0))
  returning id into v_id;

  update public.requirements set status = 'ORDERED' where id = v_r.id;
  update public.supplier_quotes set status = 'REJECTED'
   where requirement_id = v_r.id and id <> v_q.id and status in ('REQUESTED', 'RECEIVED', 'SHORTLISTED');

  perform public.log_audit('managed_order.create', 'managed_order', v_id::text,
    jsonb_build_object('quote', p_quote_id, 'base', v_q.amount,
                       'buyer_fee_pct', p_buyer_fee_pct, 'supplier_fee_pct', p_supplier_fee_pct));
  return v_id;
end;
$$;

revoke all on function public.create_order_from_quote(uuid, numeric, numeric, numeric, text, numeric, numeric) from public, anon;
grant execute on function public.create_order_from_quote(uuid, numeric, numeric, numeric, text, numeric, numeric) to authenticated;

-- 4. Cash position: money we have paid out or are waiting for ---------------------------------
-- Because Takshaya is the seller of record, it can end up paying a supplier before the
-- buyer pays it. This shows that exposure.

create or replace function public.ops_cash()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
    raise exception 'Only the Takshaya team can see this.';
  end if;

  return jsonb_build_object(
    -- supplier already paid, buyer has not paid us yet
    'paid_out_not_collected', coalesce((select sum(supplier_payout) from public.managed_orders
        where status <> 'CANCELLED' and supplier_paid_on is not null and collected_on is null), 0),
    -- buyer invoiced, not yet collected (including GST and freight)
    'receivable', coalesce((select sum(buyer_total) from public.managed_orders
        where status <> 'CANCELLED' and invoice_date is not null and collected_on is null), 0),
    -- we still owe the supplier
    'payable_to_suppliers', coalesce((select sum(supplier_payout) from public.managed_orders
        where status <> 'CANCELLED' and supplier_paid_on is null), 0),
    -- buyer paid us, supplier not yet paid
    'collected_not_paid_out', coalesce((select sum(supplier_payout) from public.managed_orders
        where status <> 'CANCELLED' and collected_on is not null and supplier_paid_on is null), 0)
  );
end;
$$;

revoke all on function public.ops_cash() from public, anon;
grant execute on function public.ops_cash() to authenticated;

notify pgrst, 'reload schema';
