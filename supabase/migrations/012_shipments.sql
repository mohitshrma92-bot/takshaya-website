-- Script 12: shipments (delivery arranged by Takshaya, charged separately)
--
-- Once an order is confirmed, Takshaya arranges delivery and charges the buyer for it:
-- the actual transport cost plus an optional margin of up to 5% of that cost.
-- Shipments are recorded by hand now. A transport partner's API can fill the same
-- record later (provider, booking reference, tracking link, cost).
--
-- Before the real cost is known, the quoted cost is used so the order still shows a figure.
-- Run after 007 and 008. Safe to run more than once.

-- 1. Shipments --------------------------------------------------------------------------

create table if not exists public.shipments (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references public.managed_orders(id) on delete restrict,
  provider           text not null default 'Manual' check (length(trim(provider)) between 1 and 100),
  booking_ref        text check (length(booking_ref) <= 100),
  lr_number          text check (length(lr_number) <= 100),
  tracking_url       text check (length(tracking_url) <= 500
                              and (tracking_url is null or tracking_url ~* '^https?://')),
  vehicle            text check (length(vehicle) <= 100),
  pickup_address     text check (length(pickup_address) <= 500),
  delivery_address   text check (length(delivery_address) <= 500),
  pickup_date        date,
  delivered_on       date,
  status             text not null default 'PLANNED'
                     check (status in ('PLANNED', 'BOOKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED')),
  quoted_cost        numeric(14,2) check (quoted_cost >= 0),
  actual_cost        numeric(14,2) check (actual_cost >= 0),
  margin_pct         numeric(4,2) not null default 0 check (margin_pct between 0 and 5),
  charged_amount     numeric(14,2),
  transporter_paid_on date,
  notes              text check (length(notes) <= 2000),
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists shipments_order_idx on public.shipments (order_id);

drop trigger if exists shipments_touch on public.shipments;
create trigger shipments_touch before update on public.shipments
  for each row execute function public.touch_updated_at();

-- 2. What the buyer is charged: cost (actual, else quoted) plus the margin ------------------

create or replace function public.shipments_price()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_cost numeric := coalesce(new.actual_cost, new.quoted_cost);
begin
  new.charged_amount := case when v_cost is null then null
                             else round(v_cost * (1 + new.margin_pct / 100), 2) end;
  return new;
end;
$$;

drop trigger if exists shipments_price on public.shipments;
create trigger shipments_price before insert or update on public.shipments
  for each row execute function public.shipments_price();

-- 3. The order carries the shipment totals -----------------------------------------------

alter table public.managed_orders
  add column if not exists freight_cost    numeric(14,2) not null default 0,
  add column if not exists shipment_margin numeric(14,2) not null default 0;

-- Contribution now includes the margin made on shipments.
alter table public.managed_orders drop column if exists contribution;
alter table public.managed_orders add column contribution numeric(14,2) generated always as
  (commission_revenue + service_revenue + product_margin + shipment_margin - direct_costs) stored;

create or replace function public.shipments_sync_order()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
  v_charged numeric;
  v_cost numeric;
begin
  select coalesce(sum(charged_amount), 0), coalesce(sum(coalesce(actual_cost, quoted_cost)), 0)
    into v_charged, v_cost
    from public.shipments where order_id = v_order and status <> 'CANCELLED';

  update public.managed_orders
     set freight_amount = v_charged,
         freight_cost = v_cost,
         shipment_margin = v_charged - v_cost
   where id = v_order;
  return null;
end;
$$;

drop trigger if exists shipments_sync on public.shipments;
create trigger shipments_sync after insert or update or delete on public.shipments
  for each row execute function public.shipments_sync_order();

-- 4. Who can do what -------------------------------------------------------------------------

alter table public.shipments enable row level security;

drop policy if exists "shipments: staff read" on public.shipments;
drop policy if exists "shipments: ops add" on public.shipments;
drop policy if exists "shipments: ops or finance change" on public.shipments;

create policy "shipments: staff read" on public.shipments for select to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations', 'finance']));
create policy "shipments: ops add" on public.shipments for insert to authenticated
  with check (public.has_staff_role(array['platform_admin', 'operations']));
create policy "shipments: ops or finance change" on public.shipments for update to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations', 'finance']))
  with check (public.has_staff_role(array['platform_admin', 'operations', 'finance']));

revoke all on public.shipments from anon, authenticated;
grant select, insert, update on public.shipments to authenticated;

-- 5. Cash position now includes money owed to transporters ---------------------------------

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
    -- transporters we have not paid yet (shipments, from script 12)
    'payable_to_transporters', coalesce((select sum(coalesce(s.actual_cost, s.quoted_cost))
        from public.shipments s join public.managed_orders o on o.id = s.order_id
        where s.status <> 'CANCELLED' and s.transporter_paid_on is null and o.status <> 'CANCELLED'), 0),
    -- buyer paid us, supplier not yet paid
    'collected_not_paid_out', coalesce((select sum(supplier_payout) from public.managed_orders
        where status <> 'CANCELLED' and collected_on is not null and supplier_paid_on is null), 0)
  );
end;
$$;

notify pgrst, 'reload schema';
