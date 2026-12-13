-- Script 18: buyer and seller never learn who the other is
--
-- Everything goes through Takshaya. A buyer cannot see the seller's company, id or city, and a
-- seller cannot see the buyer's. Pickup address is shown to the seller, delivery address to the
-- buyer, and the team sees everything. Run after 013, 016 and 017. Safe to run more than once.

-- Orders: each side sees only its own company name and id.
drop view if exists public.my_orders;
create view public.my_orders with (security_invoker = false) as
  select o.id, o.order_no, o.status,
         case when o.seller_id = auth.uid() and o.buyer_id <> auth.uid() then o.supplier_payout
              else o.buyer_price end as amount,
         o.starts_on, o.ends_on,
         o.created_at, o.updated_at, o.rfq_id, o.tool_id,
         t.tool_code, t.title as tool_title, t.tool_type,
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.buyer_id end as buyer_id,
         case when o.seller_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.seller_id end as seller_id,
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
           (select a.legal_company_name from public.verification_applications a
             where a.user_id = o.buyer_id and a.status <> 'REJECTED'
             order by a.submitted_at desc nulls last limit 1) end as buyer_name,
         case when o.seller_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
           (select a.legal_company_name from public.verification_applications a
             where a.user_id = o.seller_id and a.status <> 'REJECTED'
             order by a.submitted_at desc nulls last limit 1) end as seller_name,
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

-- Delivery: pickup address to the seller (and team), delivery address to the buyer (and team).
drop view if exists public.my_shipments;
create view public.my_shipments with (security_invoker = false) as
  select s.id, s.site_order_id as order_id, s.leg, s.status, s.provider, s.booking_ref, s.lr_number,
         s.tracking_url, s.vehicle,
         case when o.seller_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then s.pickup_address end as pickup_address,
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance']) then s.delivery_address end as delivery_address, s.pickup_date, s.delivered_on,
         s.created_at,
         case when o.buyer_id = auth.uid() or public.has_staff_role(array['platform_admin', 'operations', 'finance'])
              then s.charged_amount end as charged_amount
  from public.shipments s
  join public.orders o on o.id = s.site_order_id
  where s.status <> 'CANCELLED'
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid()
         or public.has_staff_role(array['platform_admin', 'operations', 'finance']));

-- Quotes the buyer receives: state only, no city.
drop view if exists public.quotes_received;
create view public.quotes_received with (security_invoker = false) as
  select q.id, q.rfq_id,
         round(q.amount * (1 + q.buyer_fee_pct / 100), 2)::numeric(14,2) as amount,
         q.terms, q.valid_until, q.status, q.created_at,
         t.id as tool_id, t.tool_code, t.tool_type, t.title as tool_title,
         t.specs as tool_specs, null::text as tool_city, t.state as tool_state,
         t.condition_grade as tool_condition, t.total_shots as tool_total_shots
  from public.quotes q
  join public.rfqs  r on r.id = q.rfq_id
  join public.tools t on t.id = q.tool_id
  where r.buyer_id = auth.uid();

-- Marketplace: state only, no city. (Column kept so the view keeps its shape; it is now empty.)
drop view if exists public.marketplace_tools;
create view public.marketplace_tools with (security_invoker = false) as
  select t.id, t.tool_code, t.tool_type, t.title, t.description, t.industry,
         t.specs, null::text as city, t.state, t.condition_grade, t.total_shots, t.photos,
         t.created_at, t.category, t.subcategory
  from public.tools t
  join public.verification_applications oa
    on oa.user_id = t.owner_id and oa.status = 'APPROVED'
  where t.status = 'AVAILABLE'
    and public.is_approved();

-- dropping a view removes its permissions, so set them again
revoke all on public.marketplace_tools, public.my_orders, public.my_shipments, public.quotes_received from public, anon, authenticated;
grant select on public.marketplace_tools, public.my_orders, public.my_shipments, public.quotes_received to authenticated;

notify pgrst, 'reload schema';
