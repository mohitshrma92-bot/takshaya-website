-- Script 16: delivery on the site's own orders
--
-- Takshaya arranges delivery after an order is confirmed and charges the buyer for it
-- (actual transport cost plus a margin of up to 5%, as for the team's managed orders).
-- This extends shipments to the orders placed through the site, in either direction
-- (to the buyer, or back to the owner).
--
--  * The buyer sees the delivery status, tracking link and only the freight CHARGE.
--  * The seller sees the delivery status and tracking, never any charge.
--  * Cost, margin and transporter payment are for the team only.
--  * Buyer and seller get a notification as a shipment is booked, moves, or arrives.
-- Run after 012 and 013. Safe to run more than once.

-- 1. A shipment belongs to a managed order OR a site order -----------------------------------

alter table public.shipments alter column order_id drop not null;
alter table public.shipments
  add column if not exists site_order_id uuid references public.orders(id) on delete restrict,
  add column if not exists leg text not null default 'outbound' check (leg in ('outbound', 'return', 'other'));

alter table public.shipments drop constraint if exists shipments_one_order;
alter table public.shipments add constraint shipments_one_order check (num_nonnulls(order_id, site_order_id) = 1);

create index if not exists shipments_site_order_idx on public.shipments (site_order_id);

-- A shipment cannot be moved to another order.
create or replace function public.shipments_fixed_order()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.order_id is distinct from old.order_id or new.site_order_id is distinct from old.site_order_id then
    raise exception 'A shipment cannot be moved to another order.';
  end if;
  return new;
end;
$$;
drop trigger if exists shipments_fixed_order_trg on public.shipments;
create trigger shipments_fixed_order_trg before update on public.shipments
  for each row execute function public.shipments_fixed_order();

-- 2. Freight totals on site orders (hidden from direct reads like the other money columns) -----

alter table public.orders
  add column if not exists freight_charged numeric(14,2) not null default 0,
  add column if not exists freight_cost    numeric(14,2) not null default 0;

create or replace function public.shipments_sync_order()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
  v_site  uuid := coalesce(new.site_order_id, old.site_order_id);
  v_charged numeric;
  v_cost numeric;
begin
  if v_order is not null then
    select coalesce(sum(charged_amount), 0), coalesce(sum(coalesce(actual_cost, quoted_cost)), 0)
      into v_charged, v_cost
      from public.shipments where order_id = v_order and status <> 'CANCELLED';
    update public.managed_orders
       set freight_amount = v_charged, freight_cost = v_cost, shipment_margin = v_charged - v_cost
     where id = v_order;
  else
    select coalesce(sum(charged_amount), 0), coalesce(sum(coalesce(actual_cost, quoted_cost)), 0)
      into v_charged, v_cost
      from public.shipments where site_order_id = v_site and status <> 'CANCELLED';
    update public.orders set freight_charged = v_charged, freight_cost = v_cost where id = v_site;
  end if;
  return null;
end;
$$;

-- 3. What each person sees ------------------------------------------------------------------------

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
         ,
         -- delivery charge: the buyer and the team see it; the seller does not
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance'])
              then o.freight_charged end as freight,
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.freight_cost end as freight_cost
  from public.orders o
  join public.tools t on t.id = o.tool_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);

-- Delivery on site orders. Buyers see the charge; sellers never do; cost and margin are not here at all.
drop view if exists public.my_shipments;
create view public.my_shipments with (security_invoker = false) as
  select s.id, s.site_order_id as order_id, s.leg, s.status, s.provider, s.booking_ref, s.lr_number,
         s.tracking_url, s.vehicle, s.pickup_address, s.delivery_address, s.pickup_date, s.delivered_on,
         s.created_at,
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance'])
              then s.charged_amount end as charged_amount
  from public.shipments s
  join public.orders o on o.id = s.site_order_id
  where s.status <> 'CANCELLED'
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid()
         or public.has_staff_role(array['platform_admin', 'operations', 'finance']));

revoke all on public.my_shipments from public, anon;
grant select on public.my_shipments to authenticated;

-- 4. Notifications: reference numbers only -------------------------------------------------------

create or replace function public.trg_notify_shipment()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  v_text text;
begin
  if new.site_order_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status not in ('BOOKED', 'IN_TRANSIT', 'DELIVERED') then return new; end if;

  select * into o from public.orders where id = new.site_order_id;
  if not found then return new; end if;

  v_text := case new.status
    when 'BOOKED' then 'Delivery has been arranged for order ' || o.order_no || '.'
    when 'IN_TRANSIT' then 'Order ' || o.order_no || ' is on its way.'
    else 'Delivery for order ' || o.order_no || ' is complete.' end;

  perform public.notify_user(o.buyer_id, 'shipment_update', 'Delivery update', v_text, '/orders/' || o.id);
  perform public.notify_user(o.seller_id, 'shipment_update', 'Delivery update', v_text, '/orders/' || o.id);
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.trg_notify_shipment() from public, anon, authenticated;

drop trigger if exists shipments_notify_trg on public.shipments;
create trigger shipments_notify_trg after insert or update on public.shipments
  for each row execute function public.trg_notify_shipment();

-- 5. Cash position counts transporters on both kinds of order -------------------------------------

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
        from public.shipments s
        left join public.managed_orders mo on mo.id = s.order_id
        left join public.orders so on so.id = s.site_order_id
        where s.status <> 'CANCELLED' and s.transporter_paid_on is null
          and coalesce(mo.status, so.status) <> 'CANCELLED'), 0),
    -- buyer paid us, supplier not yet paid
    'collected_not_paid_out', coalesce((select sum(supplier_payout) from public.managed_orders
        where status <> 'CANCELLED' and collected_on is not null and supplier_paid_on is null), 0)
  );
end;
$$;

-- dropping a view removes its permissions, so set them again
revoke all on public.my_orders from public, anon, authenticated;
grant select on public.my_orders to authenticated;

notify pgrst, 'reload schema';
