-- Takshaya backend, part 7: managed operations (the Takshaya team's own system).
-- Run after 001-006. Safe to re-run.
--
-- This is the internal back office for the managed, agency-first model: your
-- team records buyers and suppliers, logs requirements, collects and compares
-- supplier quotes, and tracks each order's commission, costs and profit.
-- Only Takshaya staff can see or change any of it. Customers cannot.
--
-- Money rule: "revenue" is Takshaya's own earnings (commission, service fees,
-- product margin), never the buyer's total spend. The order value (GMV) is
-- kept separately so it is never counted as revenue. Nothing here holds or
-- moves customer money.

create sequence if not exists public.req_no_seq;
create sequence if not exists public.morder_no_seq;

-- 1. Buyers, suppliers and partners -----------------------------------------

create table if not exists public.parties (
  id                 uuid primary key default gen_random_uuid(),
  kind               text not null check (kind in ('buyer', 'supplier', 'both', 'service_partner')),
  company_name       text not null check (length(trim(company_name)) between 2 and 200),
  contact_person     text check (length(contact_person) <= 150),
  email              text check (length(email) <= 200),
  phone              text check (length(phone) <= 40),
  city               text check (length(city) <= 100),
  state              text check (length(state) <= 100),
  gstin              text check (length(gstin) <= 20),
  categories         text[] not null default '{}'
                     check (categories <@ array['moulds_dies', 'mould_components', 'industrial_spares',
                       'manufacturing_services', 'raw_materials', 'machinery_equipment',
                       'inspection_testing', 'logistics_support']::text[]),
  status             text not null default 'PROSPECT'
                     check (status in ('PROSPECT', 'CONTACTED', 'ACTIVE', 'INACTIVE')),
  verification       text not null default 'unverified'
                     check (verification in ('unverified', 'self_declared', 'verified')),
  verification_notes text check (length(verification_notes) <= 2000),
  source             text check (length(source) <= 100),
  last_touch         date,
  next_action        text check (length(next_action) <= 300),
  next_action_date   date,
  notes              text check (length(notes) <= 4000),
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists parties_kind_idx on public.parties (kind, status);

-- 2. Requirements (what a buyer needs) -----------------------------------------

create table if not exists public.requirements (
  id               uuid primary key default gen_random_uuid(),
  req_no           text not null unique
                   default ('REQ-' || lpad(nextval('public.req_no_seq')::text, 5, '0')),
  buyer_party_id   uuid not null references public.parties(id) on delete restrict,
  category         text not null check (category in ('moulds_dies', 'mould_components',
                     'industrial_spares', 'manufacturing_services', 'raw_materials',
                     'machinery_equipment', 'inspection_testing', 'logistics_support')),
  title            text not null check (length(trim(title)) between 3 and 200),
  specification    text check (length(specification) <= 6000),
  quantity         text check (length(quantity) <= 100),
  delivery_location text check (length(delivery_location) <= 200),
  needed_by        date,
  status           text not null default 'NEW'
                   check (status in ('NEW', 'CLARIFYING', 'SOURCING', 'QUOTED', 'PRESENTED',
                                     'ORDERED', 'LOST', 'CANCELLED')),
  lost_reason      text check (length(lost_reason) <= 500),
  notes            text check (length(notes) <= 4000),
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists requirements_status_idx on public.requirements (status);
create index if not exists requirements_buyer_idx  on public.requirements (buyer_party_id);

-- 3. Supplier quotes (for the side-by-side comparison) ----------------------------

create table if not exists public.supplier_quotes (
  id                uuid primary key default gen_random_uuid(),
  requirement_id    uuid not null references public.requirements(id) on delete cascade,
  supplier_party_id uuid not null references public.parties(id) on delete restrict,
  status            text not null default 'REQUESTED'
                    check (status in ('REQUESTED', 'RECEIVED', 'SHORTLISTED', 'SELECTED',
                                      'REJECTED', 'NO_RESPONSE')),
  amount            numeric(14,2) check (amount > 0),
  taxes_note        text check (length(taxes_note) <= 200),
  lead_time_days    int check (lead_time_days between 0 and 1000),
  payment_terms     text check (length(payment_terms) <= 300),
  warranty          text check (length(warranty) <= 300),
  freight           text check (length(freight) <= 300),
  exceptions        text check (length(exceptions) <= 1000),
  valid_until       date,
  requested_on      date not null default current_date,
  received_on       date,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (requirement_id, supplier_party_id),
  constraint quote_needs_amount
    check (status not in ('RECEIVED', 'SHORTLISTED', 'SELECTED') or amount is not null)
);
-- Only one quote can be selected for a requirement.
create unique index if not exists one_selected_quote
  on public.supplier_quotes (requirement_id) where status = 'SELECTED';

-- 4. Orders and per-order profit ---------------------------------------------------

create table if not exists public.managed_orders (
  id                  uuid primary key default gen_random_uuid(),
  order_no            text not null unique
                      default ('MO-' || lpad(nextval('public.morder_no_seq')::text, 5, '0')),
  requirement_id      uuid references public.requirements(id) on delete set null,
  quote_id            uuid references public.supplier_quotes(id) on delete set null,
  buyer_party_id      uuid not null references public.parties(id) on delete restrict,
  supplier_party_id   uuid not null references public.parties(id) on delete restrict,
  model               text not null default 'agency' check (model in ('agency', 'reseller')),
  description         text check (length(description) <= 500),
  po_number           text check (length(po_number) <= 100),
  gmv                 numeric(14,2) not null check (gmv > 0),
  commission_revenue  numeric(14,2) not null default 0 check (commission_revenue >= 0),
  service_revenue     numeric(14,2) not null default 0 check (service_revenue >= 0),
  product_margin      numeric(14,2) not null default 0 check (product_margin >= 0),
  direct_costs        numeric(14,2) not null default 0 check (direct_costs >= 0),
  contribution        numeric(14,2) generated always as
                      (commission_revenue + service_revenue + product_margin - direct_costs) stored,
  status              text not null default 'CONFIRMED'
                      check (status in ('CONFIRMED', 'IN_PROGRESS', 'DISPATCHED', 'DELIVERED',
                                        'ACCEPTED', 'CLOSED', 'DISPUTED', 'CANCELLED')),
  confirmed_on        date not null default current_date,
  delivered_on        date,
  invoice_no          text check (length(invoice_no) <= 100),
  invoice_date        date,
  collect_due         date,
  collected_on        date,
  supplier_paid_on    date,
  notes               text check (length(notes) <= 4000),
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (buyer_party_id <> supplier_party_id)
);
create index if not exists managed_orders_status_idx on public.managed_orders (status);

-- 5. Notes log -------------------------------------------------------------------

create table if not exists public.activity (
  id         bigserial primary key,
  entity     text not null check (entity in ('party', 'requirement', 'order')),
  entity_id  uuid not null,
  note       text not null check (length(trim(note)) between 1 and 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists activity_entity_idx on public.activity (entity, entity_id, created_at desc);

-- Keep updated_at fresh.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists parties_touch on public.parties;
create trigger parties_touch before update on public.parties
  for each row execute function public.touch_updated_at();
drop trigger if exists requirements_touch on public.requirements;
create trigger requirements_touch before update on public.requirements
  for each row execute function public.touch_updated_at();
drop trigger if exists supplier_quotes_touch on public.supplier_quotes;
create trigger supplier_quotes_touch before update on public.supplier_quotes
  for each row execute function public.touch_updated_at();
drop trigger if exists managed_orders_touch on public.managed_orders;
create trigger managed_orders_touch before update on public.managed_orders
  for each row execute function public.touch_updated_at();

revoke all on function public.touch_updated_at() from public, anon, authenticated;

-- 6. Access: Takshaya staff only ---------------------------------------------------
--   platform_admin, operations: read and write everything
--   finance: read everything, and update orders (money fields)

alter table public.parties         enable row level security;
alter table public.requirements    enable row level security;
alter table public.supplier_quotes enable row level security;
alter table public.managed_orders  enable row level security;
alter table public.activity        enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['parties', 'requirements', 'supplier_quotes', 'managed_orders', 'activity'] loop
    execute format('drop policy if exists "%1$s: staff read" on public.%1$s', t);
    execute format('drop policy if exists "%1$s: ops add" on public.%1$s', t);
    execute format('drop policy if exists "%1$s: ops change" on public.%1$s', t);
    execute format('drop policy if exists "%1$s: admin delete" on public.%1$s', t);
    execute format($p$create policy "%1$s: staff read" on public.%1$s for select to authenticated
      using (public.has_staff_role(array['platform_admin', 'operations', 'finance']))$p$, t);
    execute format($p$create policy "%1$s: ops add" on public.%1$s for insert to authenticated
      with check (public.has_staff_role(array['platform_admin', 'operations']))$p$, t);
  end loop;

  foreach t in array array['parties', 'requirements', 'supplier_quotes'] loop
    execute format($p$create policy "%1$s: ops change" on public.%1$s for update to authenticated
      using (public.has_staff_role(array['platform_admin', 'operations']))
      with check (public.has_staff_role(array['platform_admin', 'operations']))$p$, t);
    execute format($p$create policy "%1$s: admin delete" on public.%1$s for delete to authenticated
      using (public.has_staff_role(array['platform_admin']))$p$, t);
  end loop;
end $$;

drop policy if exists "managed_orders: ops or finance change" on public.managed_orders;
create policy "managed_orders: ops or finance change" on public.managed_orders
  for update to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations', 'finance']))
  with check (public.has_staff_role(array['platform_admin', 'operations', 'finance']));
-- Orders are cancelled, never deleted; activity notes are never edited or deleted.

revoke all on public.parties, public.requirements, public.supplier_quotes,
              public.managed_orders, public.activity from anon, authenticated;
grant select, insert, update, delete on public.parties, public.requirements,
              public.supplier_quotes to authenticated;
grant select, insert, update on public.managed_orders to authenticated;
grant select, insert on public.activity to authenticated;
grant usage on sequence public.req_no_seq, public.morder_no_seq to authenticated;
grant usage on sequence public.activity_id_seq to authenticated;

-- 7. Turn a selected quote into an order -------------------------------------------

create or replace function public.create_order_from_quote(
  p_quote_id uuid,
  p_model text default 'agency',
  p_commission numeric default 0,
  p_service numeric default 0,
  p_margin numeric default 0,
  p_direct_costs numeric default 0,
  p_po text default null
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
     gmv, commission_revenue, service_revenue, product_margin, direct_costs)
  values
    (v_r.id, v_q.id, v_r.buyer_party_id, v_q.supplier_party_id, p_model, v_r.title, nullif(trim(p_po), ''),
     v_q.amount, coalesce(p_commission, 0), coalesce(p_service, 0), coalesce(p_margin, 0),
     coalesce(p_direct_costs, 0))
  returning id into v_id;

  update public.requirements set status = 'ORDERED' where id = v_r.id;
  update public.supplier_quotes set status = 'REJECTED'
   where requirement_id = v_r.id and id <> v_q.id and status in ('REQUESTED', 'RECEIVED', 'SHORTLISTED');

  perform public.log_audit('managed_order.create', 'managed_order', v_id::text,
    jsonb_build_object('quote', p_quote_id, 'gmv', v_q.amount));
  return v_id;
end;
$$;

-- 8. KPI numbers from the business plan ----------------------------------------------

create or replace function public.ops_kpis()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
    raise exception 'Only the Takshaya team can see this.';
  end if;

  return jsonb_build_object(
    'buyers_contacted', (select count(*) from public.parties
                          where kind in ('buyer', 'both') and status <> 'PROSPECT'),
    'buyers_total', (select count(*) from public.parties where kind in ('buyer', 'both')),
    'suppliers_identified', (select count(*) from public.parties
                              where kind in ('supplier', 'both', 'service_partner')),
    'suppliers_verified', (select count(*) from public.parties
                            where kind in ('supplier', 'both', 'service_partner')
                              and verification = 'verified'),
    'requirements_by_status', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.requirements group by status) s), '{}'::jsonb),
    'requirements_total', (select count(*) from public.requirements),
    'quotes_received', (select count(*) from public.supplier_quotes
                         where status in ('RECEIVED', 'SHORTLISTED', 'SELECTED', 'REJECTED')
                           and amount is not null),
    'orders_total', (select count(*) from public.managed_orders where status <> 'CANCELLED'),
    'orders_completed', (select count(*) from public.managed_orders where status in ('ACCEPTED', 'CLOSED')),
    'repeat_buyers', (select count(*) from (
        select buyer_party_id from public.managed_orders
         where status <> 'CANCELLED' group by buyer_party_id having count(*) >= 2) r),
    'revenue_total', coalesce((select sum(commission_revenue + service_revenue + product_margin)
                                 from public.managed_orders where status <> 'CANCELLED'), 0),
    'contribution_total', coalesce((select sum(contribution)
                                      from public.managed_orders where status <> 'CANCELLED'), 0),
    'gmv_total', coalesce((select sum(gmv) from public.managed_orders where status <> 'CANCELLED'), 0),
    'overdue_count', (select count(*) from public.managed_orders
                       where status <> 'CANCELLED' and invoice_date is not null
                         and collected_on is null and collect_due < current_date),
    'overdue_amount', coalesce((select sum(commission_revenue + service_revenue + product_margin)
                                  from public.managed_orders
                                 where status <> 'CANCELLED' and invoice_date is not null
                                   and collected_on is null and collect_due < current_date), 0),
    'monthly', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'revenue', rev,
                                                              'contribution', con, 'orders', n) order by m)
                           from (
        select to_char(date_trunc('month', confirmed_on), 'YYYY-MM') as m,
               sum(commission_revenue + service_revenue + product_margin) as rev,
               sum(contribution) as con, count(*) as n
          from public.managed_orders
         where status <> 'CANCELLED' and confirmed_on >= date_trunc('month', current_date) - interval '11 months'
         group by 1) x), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_order_from_quote(uuid, text, numeric, numeric, numeric, numeric, text)
  from public, anon, authenticated;
revoke all on function public.ops_kpis() from public, anon, authenticated;
grant execute on function public.create_order_from_quote(uuid, text, numeric, numeric, numeric, numeric, text) to authenticated;
grant execute on function public.ops_kpis() to authenticated;

-- Remove the broad default permissions Supabase gives new tables.
revoke truncate, references, trigger on public.parties, public.requirements,
  public.supplier_quotes, public.managed_orders, public.activity from anon, authenticated;

notify pgrst, 'reload schema';
