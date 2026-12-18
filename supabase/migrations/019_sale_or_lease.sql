-- Script 19: sale or lease
--
-- Every listing is either FOR SALE or FOR LEASE.
--   Sale:  the seller quotes a price (the usual fee model applies). Order steps: placed, confirmed,
--          delivered, closed. Nothing comes back, and the tool leaves the seller's catalogue.
--   Lease: the price comes from the DECLARED VALUE of the mould or die, per month, charged pro rata
--          by the day. The buyer pays 15% of the value per month: 10% goes to the owner and 5% is
--          Takshaya's. The buyer also pays a refundable security deposit of 50% of the value.
--          Order steps: placed, confirmed, hand-over inspection, running, returned, return
--          inspection, closed. The deposit must be refunded before a lease can be closed.
-- All lease percentages live in app_settings (lease_owner_pct, lease_takshaya_pct,
-- lease_deposit_pct) and are changed from the Fee rates screen. Quotes keep the figures they
-- were made with. Neither side sees any percentage, only amounts.
-- Run after 018. Safe to run more than once.

-- 1. Settings -------------------------------------------------------------------------------------

create or replace function public.lease_rate(p_key text)
returns numeric
language sql stable security definer
set search_path = public, pg_temp
as $$
  select least(greatest(coalesce(
    (select (value #>> '{}')::numeric from public.app_settings where key = p_key),
    case p_key when 'lease_owner_pct' then 10 when 'lease_takshaya_pct' then 5 when 'lease_deposit_pct' then 50 else 0 end
  ), 0), 100);
$$;
revoke all on function public.lease_rate(text) from public, anon, authenticated;

create or replace function public.get_lease_rates()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
    raise exception 'Only the Takshaya team can see this.';
  end if;
  return jsonb_build_object(
    'lease_owner_pct', public.lease_rate('lease_owner_pct'),
    'lease_takshaya_pct', public.lease_rate('lease_takshaya_pct'),
    'lease_deposit_pct', public.lease_rate('lease_deposit_pct'));
end;
$$;

create or replace function public.set_lease_rates(p_owner numeric, p_takshaya numeric, p_deposit numeric)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_old jsonb;
begin
  if not public.has_staff_role(array['platform_admin']) then
    raise exception 'Only a platform admin can change the lease rates.';
  end if;
  if p_owner is null or p_takshaya is null or p_deposit is null
     or p_owner <= 0 or p_owner > 50 or p_takshaya < 0 or p_takshaya > 50 or p_deposit < 0 or p_deposit > 100 then
    raise exception 'Owner share must be above 0 and up to 50, Takshaya share 0 to 50, deposit 0 to 100.';
  end if;
  v_old := public.get_lease_rates();
  insert into public.app_settings (key, value) values
    ('lease_owner_pct', to_jsonb(round(p_owner, 2))),
    ('lease_takshaya_pct', to_jsonb(round(p_takshaya, 2))),
    ('lease_deposit_pct', to_jsonb(round(p_deposit, 2)))
  on conflict (key) do update set value = excluded.value;
  perform public.log_audit('lease_rates.change', 'app_settings', 'lease_rates',
    jsonb_build_object('old', v_old, 'new', public.get_lease_rates()));
  return public.get_lease_rates();
end;
$$;
revoke all on function public.get_lease_rates() from public, anon;
revoke all on function public.set_lease_rates(numeric, numeric, numeric) from public, anon;
grant execute on function public.get_lease_rates() to authenticated;
grant execute on function public.set_lease_rates(numeric, numeric, numeric) to authenticated;

-- 2. Listings --------------------------------------------------------------------------------------

alter table public.tools
  add column if not exists listing_type   text not null default 'sale',
  add column if not exists declared_value numeric(14,2);
alter table public.tools drop constraint if exists tools_listing_type_check;
alter table public.tools add constraint tools_listing_type_check check (listing_type in ('sale', 'lease'));
alter table public.tools drop constraint if exists tools_declared_value_check;
alter table public.tools add constraint tools_declared_value_check
  check (declared_value is null or (declared_value > 0 and declared_value <= 1000000000));
alter table public.tools drop constraint if exists tools_lease_needs_value;
alter table public.tools add constraint tools_lease_needs_value
  check (listing_type = 'sale' or declared_value is not null);

-- A change of type or declared value on a live listing goes back for review, like a category change.
create or replace function public.tools_category_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.category is distinct from old.category or new.subcategory is distinct from old.subcategory
     or new.listing_type is distinct from old.listing_type or new.declared_value is distinct from old.declared_value then
    if old.status in ('RESERVED', 'IN_USE', 'IN_INSPECTION') then
      raise exception 'This tool is committed to an order and cannot be edited now.';
    end if;
    if old.status = 'AVAILABLE' and new.status = 'AVAILABLE' then
      new.status := 'PENDING_REVIEW';
    end if;
  end if;
  return new;
end;
$$;

-- 3. Requests, quotes, orders ---------------------------------------------------------------------

alter table public.rfqs
  add column if not exists deal_type  text not null default 'sale',
  add column if not exists lease_days int;
alter table public.rfqs drop constraint if exists rfqs_deal_type_check;
alter table public.rfqs add constraint rfqs_deal_type_check check (deal_type in ('sale', 'lease'));
alter table public.rfqs drop constraint if exists rfqs_lease_days_check;
alter table public.rfqs add constraint rfqs_lease_days_check
  check ((deal_type = 'sale' and lease_days is null) or (deal_type = 'lease' and lease_days is not null and lease_days between 1 and 365));

-- A request aimed at one listing takes that listing's type.
create or replace function public.rfqs_deal_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_type text;
begin
  if new.target_tool_id is not null then
    select listing_type into v_type from public.tools where id = new.target_tool_id;
    if v_type is not null then
      new.deal_type := v_type;
      if new.deal_type = 'sale' then new.lease_days := null; end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.rfqs_deal_guard() from public, anon, authenticated;
drop trigger if exists rfqs_aa_deal_trg on public.rfqs;
create trigger rfqs_aa_deal_trg before insert on public.rfqs
  for each row execute function public.rfqs_deal_guard();

alter table public.quotes
  add column if not exists lease_days int,
  add column if not exists deposit_amount numeric(14,2) not null default 0 check (deposit_amount >= 0);

alter table public.orders
  add column if not exists deal_type text not null default 'sale',
  add column if not exists lease_days int,
  add column if not exists deposit_amount numeric(14,2) not null default 0 check (deposit_amount >= 0);
alter table public.orders drop constraint if exists orders_deal_type_check;
alter table public.orders add constraint orders_deal_type_check check (deal_type in ('sale', 'lease'));

-- Orders that already went through hand-over, usage or return were lease-style.
update public.orders set deal_type = 'lease'
 where deal_type = 'sale'
   and (starts_on is not null
        or exists (select 1 from public.inspections i where i.order_id = orders.id)
        or exists (select 1 from public.usage_logs u where u.order_id = orders.id));

-- The lease fee is 15 on top of the owner's 10, so the buyer-side fee is 50 percent of the owner's
-- share. The old limit of 20 no longer fits.
alter table public.quotes drop constraint if exists quotes_buyer_fee_pct_check;
alter table public.quotes add constraint quotes_buyer_fee_pct_check check (buyer_fee_pct between 0 and 100);
alter table public.orders drop constraint if exists orders_buyer_fee_pct_check;
alter table public.orders add constraint orders_buyer_fee_pct_check check (buyer_fee_pct between 0 and 100);

-- Fees fixed when the quote is sent: leases use the lease split.
create or replace function public.quotes_set_fees()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_deal text;
begin
  select deal_type into v_deal from public.rfqs where id = new.rfq_id;
  if v_deal = 'lease' then
    new.buyer_fee_pct := round(public.lease_rate('lease_takshaya_pct') / nullif(public.lease_rate('lease_owner_pct'), 0) * 100, 2);
    new.supplier_fee_pct := 0;
  else
    new.buyer_fee_pct := public.fee_pct('buyer_fee_pct');
    new.supplier_fee_pct := public.fee_pct('supplier_fee_pct');
  end if;
  return new;
end;
$$;

-- 4. Security deposit as a payment milestone -----------------------------------------------------

alter table public.payments drop constraint if exists payments_milestone_check;
alter table public.payments add constraint payments_milestone_check
  check (milestone in ('order_advance', 'project_completion', 'final_settlement', 'security_deposit'));

-- 5. Functions -------------------------------------------------------------------------------------

create or replace function public.submit_quote(
  p_rfq_id uuid, p_tool_id uuid, p_amount numeric,
  p_terms text default null, p_valid_until date default null
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_rfq  public.rfqs%rowtype;
  v_tool public.tools%rowtype;
  v_id   uuid;
  v_amount numeric := p_amount;
  v_deposit numeric := 0;
begin
  if v_uid is null or not public.is_approved() then
    raise exception 'Your company must be verified to send quotes.';
  end if;
  if p_valid_until is not null and p_valid_until < current_date then
    raise exception 'The validity date has already passed.';
  end if;

  select * into v_rfq from public.rfqs where id = p_rfq_id for update;
  if not found or v_rfq.status not in ('OPEN', 'QUOTED')
     or not public.user_is_approved(v_rfq.buyer_id) then
    raise exception 'This request is not open for quotes.';
  end if;
  if v_rfq.buyer_id = v_uid then
    raise exception 'You cannot quote on your own request.';
  end if;

  select * into v_tool from public.tools where id = p_tool_id;
  if not found or v_tool.owner_id <> v_uid or v_tool.status <> 'AVAILABLE' then
    raise exception 'Choose one of your own listings that is available.';
  end if;

  if v_tool.listing_type <> v_rfq.deal_type then
    raise exception 'This request is for a % listing. Quote with a % listing.', v_rfq.deal_type, v_rfq.deal_type;
  end if;

  if v_rfq.deal_type = 'lease' then
    -- a lease is priced by the platform from the declared value; the owner does not set it
    if coalesce(v_tool.declared_value, 0) <= 0 or coalesce(v_rfq.lease_days, 0) <= 0 then
      raise exception 'This lease cannot be quoted yet.';
    end if;
    v_amount  := round(v_tool.declared_value * public.lease_rate('lease_owner_pct') / 100 * v_rfq.lease_days / 30.0, 2);
    v_deposit := round(v_tool.declared_value * public.lease_rate('lease_deposit_pct') / 100, 2);
  elsif v_amount is null or v_amount <= 0 then
    raise exception 'Enter a quote amount above zero.';
  end if;

  if v_rfq.target_tool_id is not null then
    if v_rfq.target_tool_id <> p_tool_id then
      raise exception 'This enquiry is for one listing. Quote with that listing.';
    end if;
  end if;
  -- An open request is answered from a listing in the same category.
  if v_rfq.target_tool_id is null and v_tool.category <> v_rfq.category then
    raise exception 'Quote with a listing in the same category as the request.';
  end if;

  begin
    insert into public.quotes (rfq_id, seller_id, tool_id, amount, terms, valid_until, lease_days, deposit_amount)
    values (p_rfq_id, v_uid, p_tool_id, v_amount, nullif(trim(p_terms), ''), p_valid_until,
            case when v_rfq.deal_type = 'lease' then v_rfq.lease_days end, v_deposit)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You have already quoted this request.';
  end;

  update public.rfqs set status = 'QUOTED' where id = p_rfq_id and status = 'OPEN';

  perform public.log_audit('quote.submit', 'quote', v_id::text,
    jsonb_build_object('rfq', p_rfq_id, 'tool', p_tool_id, 'amount', v_amount));
  return v_id;
end;
$$;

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
                             buyer_fee_pct, supplier_fee_pct, deal_type, lease_days, deposit_amount)
  values (v_rfq.id, v_q.id, v_uid, v_q.seller_id, v_q.tool_id, v_q.amount,
          v_q.buyer_fee_pct, v_q.supplier_fee_pct, v_rfq.deal_type, v_q.lease_days, v_q.deposit_amount)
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

create or replace function public.advance_order(
  p_order_id uuid, p_to text, p_note text default null
) returns text
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_o       public.orders%rowtype;
  v_buyer   boolean;
  v_seller  boolean;
  v_ops     boolean;
  v_ok      boolean := false;
  v_to      text := p_to;
  v_hand    char(1);
  v_ret     char(1);
  v_shots   bigint;
  v_dep     text;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  v_ops    := public.has_staff_role(array['platform_admin', 'operations']);
  v_buyer  := found and v_o.buyer_id  = v_uid;
  v_seller := found and v_o.seller_id = v_uid;

  if not found or not (v_buyer or v_seller or v_ops) then
    raise exception 'Order not found.';
  end if;

  -- who may take which step
  if v_o.deal_type = 'sale' then
    -- a sale: confirm, deliver, close. Nothing comes back.
    if    v_o.status = 'PLACED'    and p_to = 'CONFIRMED' then v_ok := v_seller or v_ops;
    elsif v_o.status = 'CONFIRMED' and p_to = 'COMPLETED' then v_ok := v_buyer or v_ops;
    elsif v_o.status = 'COMPLETED' and p_to = 'CLOSED'    then v_ok := v_ops;
    elsif v_o.status in ('PLACED', 'CONFIRMED') and p_to = 'CANCELLED' then v_ok := true;
    else
      raise exception 'An order cannot move from % to %.', v_o.status, p_to;
    end if;
  else
    -- a lease: hand-over, running, return, inspection, close
    if    v_o.status = 'PLACED'         and p_to = 'CONFIRMED'      then v_ok := v_seller or v_ops;
    elsif v_o.status = 'CONFIRMED'      and p_to = 'IN_PROJECT'     then v_ok := v_seller or v_ops;
    elsif v_o.status = 'IN_PROJECT'     and p_to = 'COMPLETED'      then v_ok := v_buyer or v_ops;
    elsif v_o.status = 'COMPLETED'      and p_to = 'RETURN_PENDING' then v_ok := v_buyer or v_ops;
    elsif v_o.status = 'RETURN_PENDING' and p_to = 'INSPECTED'      then v_ok := v_seller or v_ops;
    elsif v_o.status = 'INSPECTED'      and p_to = 'CLOSED'         then v_ok := v_ops;
    elsif v_o.status = 'DISPUTED'       and p_to = 'INSPECTED'      then v_ok := v_ops;
    elsif v_o.status in ('PLACED', 'CONFIRMED') and p_to = 'CANCELLED' then v_ok := true;
    else
      raise exception 'An order cannot move from % to %.', v_o.status, p_to;
    end if;
  end if;

  if not v_ok then
    raise exception 'You are not allowed to make this change.';
  end if;

  -- the deposit must be settled (refunded) before a lease is closed
  if p_to = 'CLOSED' and v_o.deal_type = 'lease' and v_o.deposit_amount > 0 then
    select status into v_dep from public.payments
     where order_id = v_o.id and milestone = 'security_deposit';
    if v_dep = 'received' then
      raise exception 'Refund the security deposit before closing this lease.';
    end if;
  end if;

  if p_to = 'IN_PROJECT'
     and not exists (select 1 from public.inspections
                     where order_id = v_o.id and stage = 'handover') then
    raise exception 'Record the hand-over inspection before the project starts.';
  end if;

  if p_to = 'INSPECTED' and v_o.status = 'RETURN_PENDING' then
    select grade into v_ret from public.inspections
     where order_id = v_o.id and stage = 'return';
    if v_ret is null then
      raise exception 'Record the return inspection first.';
    end if;
    select grade into v_hand from public.inspections
     where order_id = v_o.id and stage = 'handover';
    -- A worse grade than at hand-over goes to review before settlement.
    if v_ret > v_hand then
      v_to := 'DISPUTED';
    end if;
  end if;

  -- side effects on the tool and dates
  if v_to = 'IN_PROJECT' then
    update public.tools set status = 'IN_USE' where id = v_o.tool_id;
    update public.orders set starts_on = coalesce(starts_on, current_date) where id = v_o.id;
  elsif v_to = 'COMPLETED' then
    update public.orders set ends_on = current_date where id = v_o.id;
  elsif v_to = 'RETURN_PENDING' then
    update public.tools set status = 'IN_INSPECTION' where id = v_o.tool_id;
  elsif v_to = 'CANCELLED' then
    update public.tools set status = 'AVAILABLE' where id = v_o.tool_id;
  elsif v_to = 'CLOSED' and v_o.deal_type = 'sale' then
    -- sold: the tool leaves the seller's catalogue
    update public.tools set status = 'RETIRED' where id = v_o.tool_id;
  end if;

  if v_to = 'INSPECTED' then
    select grade into v_ret from public.inspections
     where order_id = v_o.id and stage = 'return';
    select coalesce(sum(shots_end - shots_start), 0) into v_shots
      from public.usage_logs where order_id = v_o.id;
    update public.tools
       set condition_grade = v_ret,
           total_shots     = total_shots + v_shots,
           status          = case when v_ret = 'C' then 'MAINTENANCE' else 'AVAILABLE' end
     where id = v_o.tool_id;
  end if;

  update public.orders set status = v_to, updated_at = now() where id = v_o.id;
  perform public.add_order_event(v_o.id, v_o.status, v_to, p_note);
  perform public.log_audit('order.' || lower(v_to), 'order', v_o.id::text,
    jsonb_build_object('from', v_o.status, 'note', p_note));

  return v_to;
end;
$$;

create or replace function public.trg_notify_rfq()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  if new.target_tool_id is not null then
    perform public.notify_user(
      (select owner_id from public.tools where id = new.target_tool_id),
      'rfq_direct', 'New enquiry on your listing',
      new.rfq_no || ' is an enquiry on one of your listings. Log in to view it and send a quote.',
      '/rfq-inbox');
  else
    for r in
      select distinct t.owner_id
        from public.tools t
        join public.verification_applications a
          on a.user_id = t.owner_id and a.status = 'APPROVED'
       where t.status = 'AVAILABLE' and t.category = new.category
         and t.listing_type = new.deal_type
         and (new.tool_type is null or new.category <> 'moulds_dies' or t.tool_type = new.tool_type)
         and t.owner_id <> new.buyer_id
       limit 50
    loop
      perform public.notify_user(r.owner_id, 'rfq_open', 'New request in your category',
        new.rfq_no || ' is in a category you list. Log in to view it and send a quote.',
        '/rfq-inbox');
    end loop;
  end if;
  return new;
exception when others then
  raise warning 'rfq notification failed: %', sqlerrm;
  return new;
end;
$$;

-- 6. Views (they read the lease settings directly: the settings function is not open to members) ------------------------------------------------------------------------------------------

drop view if exists public.my_payments;
create view public.my_payments with (security_invoker = false) as
  select p.id, p.order_id, p.milestone, p.status, p.provider, p.provider_ref,
         p.recorded_by, p.approved_by, p.at,
         case
           when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then p.amount
           when o.buyer_id = auth.uid() then p.amount
           when p.milestone = 'security_deposit' then p.amount
           when o.seller_id = auth.uid() and o.buyer_price > 0
             then round(p.amount * o.supplier_payout / o.buyer_price, 2)
         end::numeric(14,2) as amount
  from public.payments p
  join public.orders o on o.id = p.order_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);

drop view if exists public.rfq_inbox;
create view public.rfq_inbox with (security_invoker = false) as
  select r.id, r.rfq_no, r.title, r.requirement, r.industry, r.tool_type,
         r.quantity, r.annual_volume, r.preferred_state, r.needed_by,
         r.drawing_path, r.target_tool_id, r.status, r.created_at,
         exists (select 1 from public.quotes q
                 where q.rfq_id = r.id and q.seller_id = auth.uid()) as i_quoted,
         r.category, r.subcategory, r.deal_type, r.lease_days
  from public.rfqs r
  join public.verification_applications ba
    on ba.user_id = r.buyer_id and ba.status = 'APPROVED'
  where public.is_approved()
    and r.buyer_id <> auth.uid()
    and r.status in ('OPEN', 'QUOTED')
    and (r.target_tool_id is null
         or exists (select 1 from public.tools t
                    where t.id = r.target_tool_id and t.owner_id = auth.uid()));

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
         case when public.has_staff_role(array['platform_admin', 'operations', 'finance']) then o.freight_cost end as freight_cost,
         o.deal_type, o.lease_days, o.deposit_amount
  from public.orders o
  join public.tools t on t.id = o.tool_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);

drop view if exists public.quotes_received;
create view public.quotes_received with (security_invoker = false) as
  select q.id, q.rfq_id,
         round(q.amount * (1 + q.buyer_fee_pct / 100), 2)::numeric(14,2) as amount,
         q.terms, q.valid_until, q.status, q.created_at,
         t.id as tool_id, t.tool_code, t.tool_type, t.title as tool_title,
         t.specs as tool_specs, null::text as tool_city, t.state as tool_state,
         t.condition_grade as tool_condition, t.total_shots as tool_total_shots,
         q.lease_days, q.deposit_amount, t.listing_type
  from public.quotes q
  join public.rfqs  r on r.id = q.rfq_id
  join public.tools t on t.id = q.tool_id
  where r.buyer_id = auth.uid();

drop view if exists public.marketplace_tools;
create view public.marketplace_tools with (security_invoker = false) as
  select t.id, t.tool_code, t.tool_type, t.title, t.description, t.industry,
         t.specs, null::text as city, t.state, t.condition_grade, t.total_shots, t.photos,
         t.created_at, t.category, t.subcategory, t.listing_type,
         case when t.listing_type = 'lease' then round(t.declared_value * (coalesce((select (value #>> '{}')::numeric from public.app_settings where key = 'lease_owner_pct'), 10) + coalesce((select (value #>> '{}')::numeric from public.app_settings where key = 'lease_takshaya_pct'), 5)) / 100, 2) end as lease_monthly,
         case when t.listing_type = 'lease' then round(t.declared_value * coalesce((select (value #>> '{}')::numeric from public.app_settings where key = 'lease_deposit_pct'), 50) / 100, 2) end as lease_deposit
  from public.tools t
  join public.verification_applications oa
    on oa.user_id = t.owner_id and oa.status = 'APPROVED'
  where t.status = 'AVAILABLE'
    and public.is_approved();

-- dropping a view removes its permissions, so set them again
revoke all on public.my_payments, public.rfq_inbox, public.my_orders, public.quotes_received, public.marketplace_tools from public, anon, authenticated;
grant select on public.my_payments, public.rfq_inbox, public.my_orders, public.quotes_received, public.marketplace_tools to authenticated;

notify pgrst, 'reload schema';
