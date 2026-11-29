-- Takshaya backend, part 3: tool listings, requests (RFQ), quotes, orders,
-- inspections, usage, payments, dashboards and file storage.
--
-- Run in the Supabase SQL Editor AFTER 001 and 002. Safe to re-run.
--
-- How access works (the rules live in the database, not only in the website):
--   * Only companies whose application is APPROVED can do anything here.
--   * A company sees its own data. Other companies' names and ids are hidden
--     until an order exists: buyers browse tools through marketplace_tools,
--     sellers browse requests through rfq_inbox, buyers read quotes through
--     quotes_received. None of those views contain the other side's id.
--   * Listings, quotes and orders change status only through the functions
--     below, which check who is allowed to do what and in which order.
--   * Money is recorded here, but this database does not move any money.

create extension if not exists pgcrypto;

create sequence if not exists public.tool_code_seq;
create sequence if not exists public.rfq_no_seq;
create sequence if not exists public.order_no_seq;

-- =====================================================================
-- 1. Helper checks (who is asking?)
-- =====================================================================

create or replace function public.is_approved()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.verification_applications a
    where a.user_id = auth.uid() and a.status = 'APPROVED'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.staff_users s where s.user_id = auth.uid());
$$;

create or replace function public.has_staff_role(p_roles text[])
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.staff_users s
    where s.user_id = auth.uid() and s.role = any (p_roles)
  );
$$;

-- Internal only (not callable from the website, and not used inside views,
-- because Postgres checks function permissions for a view as the person
-- reading it): is another user approved,
-- and what is their company name. Used inside views and functions.
create or replace function public.user_is_approved(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.verification_applications a
    where a.user_id = p_user and a.status = 'APPROVED'
  );
$$;

create or replace function public.company_name(p_user uuid)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select a.legal_company_name
  from public.verification_applications a
  where a.user_id = p_user and a.status <> 'REJECTED'
  order by a.submitted_at desc nulls last
  limit 1;
$$;

revoke all on function public.is_approved() from public, anon, authenticated;
revoke all on function public.is_staff() from public, anon, authenticated;
revoke all on function public.has_staff_role(text[]) from public, anon, authenticated;
revoke all on function public.user_is_approved(uuid) from public, anon, authenticated;
revoke all on function public.company_name(uuid) from public, anon, authenticated;

grant execute on function public.is_approved() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.has_staff_role(text[]) to authenticated;
-- user_is_approved and company_name are deliberately NOT granted.

-- =====================================================================
-- 2. Settings and audit trail
-- =====================================================================

create table if not exists public.app_settings (
  key   text primary key,
  value jsonb not null
);

-- Off by default so a single founder can release payments. Turn on once there
-- is a second finance person:
--   update public.app_settings set value = 'true' where key = 'require_second_approver';
insert into public.app_settings (key, value)
values ('require_second_approver', 'false')
on conflict (key) do nothing;

create table if not exists public.audit_log (
  id        bigserial primary key,
  actor_id  uuid,
  action    text not null,
  entity    text not null,
  entity_id text,
  details   jsonb,
  at        timestamptz not null default now()
);

create or replace function public.log_audit(
  p_action text, p_entity text, p_entity_id text, p_details jsonb default null
) returns void
language sql security definer
set search_path = public, pg_temp
as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_details);
$$;
revoke all on function public.log_audit(text, text, text, jsonb) from public, anon, authenticated;

-- =====================================================================
-- 3. Tool listings
-- =====================================================================

create table if not exists public.tools (
  id                   uuid primary key default gen_random_uuid(),
  tool_code            text not null unique
                       default ('TKS-T-' || lpad(nextval('public.tool_code_seq')::text, 5, '0')),
  owner_id             uuid not null references auth.users(id) on delete cascade,
  tool_type            text not null check (tool_type in
                         ('injection_mould','blow_mould','press_tool','die_casting_tool','jig','fixture','other')),
  title                text not null check (length(trim(title)) between 3 and 150),
  description          text check (length(description) <= 4000),
  industry             text check (length(industry) <= 100),
  specs                jsonb not null default '{}'::jsonb check (jsonb_typeof(specs) = 'object'),
  city                 text check (length(city) <= 100),
  state                text check (length(state) <= 100),
  condition_grade      char(1) check (condition_grade in ('A','B','C')),
  total_shots          bigint not null default 0 check (total_shots >= 0),
  photos               jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array'),
  ownership_proof_path text,
  status               text not null default 'DRAFT' check (status in
                         ('DRAFT','PENDING_REVIEW','AVAILABLE','RESERVED','IN_USE',
                          'IN_INSPECTION','MAINTENANCE','REJECTED','RETIRED')),
  rejection_reason     text,
  reviewed_by          uuid references auth.users(id) on delete set null,
  reviewed_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint tools_rejected_needs_reason
    check (status <> 'REJECTED' or coalesce(trim(rejection_reason), '') <> '')
);

create index if not exists tools_owner_idx  on public.tools (owner_id);
create index if not exists tools_status_idx on public.tools (status);

create or replace function public.tools_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_photo   jsonb;
  v_content boolean;
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  -- Changes made by the checked functions below, or by an administrator in
  -- the SQL Editor, run as a different database role and skip these rules.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if public.has_staff_role(array['platform_admin', 'kyc_reviewer']) then
    return new;
  end if;

  if auth.uid() is null or not public.is_approved() then
    raise exception 'Your company must be verified to manage tool listings.';
  end if;

  -- Uploaded files must sit in the owner's own folder.
  if new.ownership_proof_path is not null
     and new.ownership_proof_path not like new.owner_id::text || '/%' then
    raise exception 'The ownership document must be in your own upload folder.';
  end if;

  for v_photo in select * from jsonb_array_elements(new.photos) loop
    if coalesce(v_photo ->> 'path', '') not like new.owner_id::text || '/%' then
      raise exception 'Photos must be in your own upload folder.';
    end if;
  end loop;

  if tg_op = 'INSERT' then
    if new.status not in ('DRAFT', 'PENDING_REVIEW') then
      raise exception 'A new listing must start as a draft or be sent for review.';
    end if;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.rejection_reason := null;
    return new;
  end if;

  -- UPDATE by the owner
  if new.owner_id <> old.owner_id
     or new.tool_code <> old.tool_code
     or new.created_at <> old.created_at then
    raise exception 'These fields cannot be changed.';
  end if;

  if (new.condition_grade is distinct from old.condition_grade
      or new.total_shots <> old.total_shots)
     and old.status not in ('DRAFT', 'REJECTED') then
    raise exception 'Condition and shot count are updated by inspections, not by hand.';
  end if;

  -- Review fields belong to the reviewers.
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;
  new.rejection_reason := old.rejection_reason;

  v_content :=
    (new.tool_type, new.title, new.description, new.industry, new.specs,
     new.city, new.state, new.photos, new.ownership_proof_path)
    is distinct from
    (old.tool_type, old.title, old.description, old.industry, old.specs,
     old.city, old.state, old.photos, old.ownership_proof_path);

  if new.status = old.status then
    if old.status in ('RESERVED', 'IN_USE', 'IN_INSPECTION') and v_content then
      raise exception 'This tool is committed to an order and cannot be edited now.';
    end if;
    -- Editing a live listing sends it back for review.
    if old.status = 'AVAILABLE' and v_content then
      new.status := 'PENDING_REVIEW';
    end if;
    return new;
  end if;

  if not ((old.status, new.status) in (
        ('DRAFT', 'PENDING_REVIEW'), ('PENDING_REVIEW', 'DRAFT'),
        ('REJECTED', 'PENDING_REVIEW'), ('REJECTED', 'DRAFT'),
        ('DRAFT', 'RETIRED'), ('AVAILABLE', 'RETIRED'),
        ('MAINTENANCE', 'PENDING_REVIEW'), ('MAINTENANCE', 'RETIRED'))) then
    raise exception 'You cannot change a listing from % to %.', old.status, new.status;
  end if;

  if old.status = 'REJECTED' and new.status = 'PENDING_REVIEW' then
    new.rejection_reason := null;
  end if;

  return new;
end;
$$;

drop trigger if exists tools_guard_trg on public.tools;
create trigger tools_guard_trg
  before insert or update on public.tools
  for each row execute function public.tools_guard();

alter table public.tools enable row level security;

drop policy if exists "tools: owner read"   on public.tools;
drop policy if exists "tools: owner add"    on public.tools;
drop policy if exists "tools: owner edit"   on public.tools;
drop policy if exists "tools: owner delete" on public.tools;
drop policy if exists "tools: reviewer read" on public.tools;

create policy "tools: owner read" on public.tools for select to authenticated
  using (owner_id = auth.uid());
create policy "tools: owner add" on public.tools for insert to authenticated
  with check (owner_id = auth.uid() and public.is_approved());
create policy "tools: owner edit" on public.tools for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "tools: owner delete" on public.tools for delete to authenticated
  using (owner_id = auth.uid() and status = 'DRAFT');
create policy "tools: reviewer read" on public.tools for select to authenticated
  using (public.has_staff_role(array['platform_admin', 'kyc_reviewer', 'operations']));

revoke all on public.tools from anon;
grant select, insert, update, delete on public.tools to authenticated;
grant usage on sequence public.tool_code_seq to authenticated;

-- What buyers browse. No owner id and no ownership document.
drop view if exists public.marketplace_tools;
create view public.marketplace_tools with (security_invoker = false) as
  select t.id, t.tool_code, t.tool_type, t.title, t.description, t.industry,
         t.specs, t.city, t.state, t.condition_grade, t.total_shots, t.photos,
         t.created_at
  from public.tools t
  join public.verification_applications oa
    on oa.user_id = t.owner_id and oa.status = 'APPROVED'
  where t.status = 'AVAILABLE'
    and public.is_approved();
revoke all on public.marketplace_tools from public, anon;
grant select on public.marketplace_tools to authenticated;

-- Reviewers approve or reject a listing that is waiting for review.
create or replace function public.review_tool(
  p_tool_id uuid, p_approve boolean, p_reason text default null
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tool public.tools%rowtype;
begin
  if not public.has_staff_role(array['platform_admin', 'kyc_reviewer']) then
    raise exception 'Only Takshaya reviewers can review listings.';
  end if;

  select * into v_tool from public.tools where id = p_tool_id for update;
  if not found or v_tool.status <> 'PENDING_REVIEW' then
    raise exception 'This listing is not waiting for review.';
  end if;

  if p_approve then
    update public.tools
       set status = 'AVAILABLE', rejection_reason = null,
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_tool_id;
  else
    if coalesce(trim(p_reason), '') = '' then
      raise exception 'Write a reason. The owner will see it.';
    end if;
    update public.tools
       set status = 'REJECTED', rejection_reason = trim(p_reason),
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_tool_id;
  end if;

  perform public.log_audit(
    case when p_approve then 'tool.approve' else 'tool.reject' end,
    'tool', p_tool_id::text, jsonb_build_object('reason', p_reason));
end;
$$;

-- =====================================================================
-- 4. Requests (RFQ)
-- =====================================================================

create table if not exists public.rfqs (
  id             uuid primary key default gen_random_uuid(),
  rfq_no         text not null unique
                 default ('RFQ-' || lpad(nextval('public.rfq_no_seq')::text, 5, '0')),
  buyer_id       uuid not null references auth.users(id) on delete cascade,
  target_tool_id uuid references public.tools(id) on delete set null,
  title          text not null check (length(trim(title)) between 3 and 150),
  requirement    text not null check (length(trim(requirement)) between 10 and 4000),
  industry       text check (length(industry) <= 100),
  tool_type      text check (tool_type in
                   ('injection_mould','blow_mould','press_tool','die_casting_tool','jig','fixture','other')),
  quantity       text check (length(quantity) <= 100),
  annual_volume  text check (length(annual_volume) <= 100),
  preferred_state text check (length(preferred_state) <= 100),
  needed_by      date,
  drawing_path   text,
  status         text not null default 'OPEN'
                 check (status in ('OPEN','QUOTED','AWARDED','CANCELLED','EXPIRED')),
  created_at     timestamptz not null default now()
);

create index if not exists rfqs_buyer_idx  on public.rfqs (buyer_id);
create index if not exists rfqs_status_idx on public.rfqs (status);

-- Checks on a new request. Runs with extra rights so it can look at the
-- targeted listing, which the buyer is not allowed to read directly.
create or replace function public.rfqs_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tool public.tools%rowtype;
begin
  if new.buyer_id is distinct from auth.uid() or not public.is_approved() then
    raise exception 'Your company must be verified to raise requests.';
  end if;

  if new.status <> 'OPEN' then
    raise exception 'A new request must be open.';
  end if;

  if new.drawing_path is not null
     and new.drawing_path not like new.buyer_id::text || '/%' then
    raise exception 'The drawing must be in your own upload folder.';
  end if;

  if new.target_tool_id is not null then
    select * into v_tool from public.tools where id = new.target_tool_id;
    if not found or v_tool.status <> 'AVAILABLE' then
      raise exception 'That listing is not available.';
    end if;
    if v_tool.owner_id = new.buyer_id then
      raise exception 'You cannot send an enquiry to your own listing.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists rfqs_guard_trg on public.rfqs;
create trigger rfqs_guard_trg
  before insert on public.rfqs
  for each row execute function public.rfqs_guard();

alter table public.rfqs enable row level security;

drop policy if exists "rfqs: buyer read"  on public.rfqs;
drop policy if exists "rfqs: buyer add"   on public.rfqs;
drop policy if exists "rfqs: staff read"  on public.rfqs;

create policy "rfqs: buyer read" on public.rfqs for select to authenticated
  using (buyer_id = auth.uid());
create policy "rfqs: buyer add" on public.rfqs for insert to authenticated
  with check (buyer_id = auth.uid());
create policy "rfqs: staff read" on public.rfqs for select to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations']));
-- No update or delete policy: requests change only through cancel_rfq,
-- submit_quote and accept_quote.

revoke all on public.rfqs from anon;
revoke update, delete on public.rfqs from authenticated;
grant select, insert on public.rfqs to authenticated;
grant usage on sequence public.rfq_no_seq to authenticated;

-- =====================================================================
-- 5. Quotes
-- =====================================================================

create table if not exists public.quotes (
  id          uuid primary key default gen_random_uuid(),
  rfq_id      uuid not null references public.rfqs(id) on delete cascade,
  seller_id   uuid not null references auth.users(id) on delete cascade,
  tool_id     uuid not null references public.tools(id) on delete cascade,
  amount      numeric(14,2) not null check (amount > 0),
  terms       text check (length(terms) <= 2000),
  valid_until date,
  status      text not null default 'SUBMITTED'
              check (status in ('SUBMITTED','ACCEPTED','REJECTED','WITHDRAWN')),
  created_at  timestamptz not null default now(),
  unique (rfq_id, seller_id)
);

create index if not exists quotes_seller_idx on public.quotes (seller_id);

alter table public.quotes enable row level security;

drop policy if exists "quotes: seller read" on public.quotes;
drop policy if exists "quotes: staff read"  on public.quotes;

create policy "quotes: seller read" on public.quotes for select to authenticated
  using (seller_id = auth.uid());
create policy "quotes: staff read" on public.quotes for select to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations']));

revoke all on public.quotes from anon;
revoke insert, update, delete on public.quotes from authenticated;
grant select on public.quotes to authenticated;

-- What sellers see: requests they can quote on. No buyer id.
drop view if exists public.rfq_inbox;
create view public.rfq_inbox with (security_invoker = false) as
  select r.id, r.rfq_no, r.title, r.requirement, r.industry, r.tool_type,
         r.quantity, r.annual_volume, r.preferred_state, r.needed_by,
         r.drawing_path, r.target_tool_id, r.status, r.created_at,
         exists (select 1 from public.quotes q
                 where q.rfq_id = r.id and q.seller_id = auth.uid()) as i_quoted
  from public.rfqs r
  join public.verification_applications ba
    on ba.user_id = r.buyer_id and ba.status = 'APPROVED'
  where public.is_approved()
    and r.buyer_id <> auth.uid()
    and r.status in ('OPEN', 'QUOTED')
    and (r.target_tool_id is null
         or exists (select 1 from public.tools t
                    where t.id = r.target_tool_id and t.owner_id = auth.uid()));
revoke all on public.rfq_inbox from public, anon;
grant select on public.rfq_inbox to authenticated;

-- What buyers see: quotes on their own requests. No seller id.
drop view if exists public.quotes_received;
create view public.quotes_received with (security_invoker = false) as
  select q.id, q.rfq_id, q.amount, q.terms, q.valid_until, q.status, q.created_at,
         t.id as tool_id, t.tool_code, t.tool_type, t.title as tool_title,
         t.specs as tool_specs, t.city as tool_city, t.state as tool_state,
         t.condition_grade as tool_condition, t.total_shots as tool_total_shots
  from public.quotes q
  join public.rfqs  r on r.id = q.rfq_id
  join public.tools t on t.id = q.tool_id
  where r.buyer_id = auth.uid();
revoke all on public.quotes_received from public, anon;
grant select on public.quotes_received to authenticated;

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
begin
  if v_uid is null or not public.is_approved() then
    raise exception 'Your company must be verified to send quotes.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a quote amount above zero.';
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

  if v_rfq.target_tool_id is not null then
    if v_rfq.target_tool_id <> p_tool_id then
      raise exception 'This enquiry is for one listing. Quote with that listing.';
    end if;
  end if;

  begin
    insert into public.quotes (rfq_id, seller_id, tool_id, amount, terms, valid_until)
    values (p_rfq_id, v_uid, p_tool_id, p_amount, nullif(trim(p_terms), ''), p_valid_until)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You have already quoted this request.';
  end;

  update public.rfqs set status = 'QUOTED' where id = p_rfq_id and status = 'OPEN';

  perform public.log_audit('quote.submit', 'quote', v_id::text,
    jsonb_build_object('rfq', p_rfq_id, 'tool', p_tool_id, 'amount', p_amount));
  return v_id;
end;
$$;

create or replace function public.withdraw_quote(p_quote_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_q public.quotes%rowtype;
begin
  select * into v_q from public.quotes where id = p_quote_id for update;
  if not found or v_q.seller_id <> auth.uid() or v_q.status <> 'SUBMITTED' then
    raise exception 'This quote cannot be withdrawn.';
  end if;

  update public.quotes set status = 'WITHDRAWN' where id = p_quote_id;

  update public.rfqs r set status = 'OPEN'
   where r.id = v_q.rfq_id and r.status = 'QUOTED'
     and not exists (select 1 from public.quotes q
                     where q.rfq_id = r.id and q.status = 'SUBMITTED');

  perform public.log_audit('quote.withdraw', 'quote', p_quote_id::text, null);
end;
$$;

create or replace function public.cancel_rfq(p_rfq_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_rfq public.rfqs%rowtype;
begin
  select * into v_rfq from public.rfqs where id = p_rfq_id for update;
  if not found or v_rfq.buyer_id <> auth.uid() or v_rfq.status not in ('OPEN', 'QUOTED') then
    raise exception 'This request cannot be cancelled.';
  end if;

  update public.rfqs set status = 'CANCELLED' where id = p_rfq_id;
  update public.quotes set status = 'REJECTED'
   where rfq_id = p_rfq_id and status = 'SUBMITTED';

  perform public.log_audit('rfq.cancel', 'rfq', p_rfq_id::text, null);
end;
$$;

-- =====================================================================
-- 6. Orders, timeline, usage, inspections, payments
-- =====================================================================

create table if not exists public.orders (
  id           uuid primary key default gen_random_uuid(),
  order_no     text not null unique
               default ('ORD-' || lpad(nextval('public.order_no_seq')::text, 5, '0')),
  rfq_id       uuid references public.rfqs(id) on delete set null,
  quote_id     uuid references public.quotes(id) on delete set null,
  buyer_id     uuid not null references auth.users(id) on delete restrict,
  seller_id    uuid not null references auth.users(id) on delete restrict,
  tool_id      uuid not null references public.tools(id) on delete restrict,
  amount       numeric(14,2) not null check (amount > 0),
  status       text not null default 'PLACED' check (status in
                 ('PLACED','CONFIRMED','IN_PROJECT','COMPLETED','RETURN_PENDING',
                  'INSPECTED','CLOSED','DISPUTED','CANCELLED')),
  starts_on    date,
  ends_on      date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (buyer_id <> seller_id)
);

create index if not exists orders_buyer_idx  on public.orders (buyer_id);
create index if not exists orders_seller_idx on public.orders (seller_id);
create index if not exists orders_tool_idx   on public.orders (tool_id);

create table if not exists public.order_events (
  id          bigserial primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  from_status text,
  to_status   text not null,
  actor_id    uuid,
  note        text check (length(note) <= 1000),
  at          timestamptz not null default now()
);

create table if not exists public.usage_logs (
  id          bigserial primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  tool_id     uuid not null references public.tools(id) on delete restrict,
  shots_start bigint not null check (shots_start >= 0),
  shots_end   bigint not null,
  logged_by   uuid,
  logged_at   timestamptz not null default now(),
  check (shots_end >= shots_start)
);

create table if not exists public.inspections (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  tool_id      uuid not null references public.tools(id) on delete restrict,
  stage        text not null check (stage in ('handover', 'return')),
  grade        char(1) not null check (grade in ('A','B','C')),
  checklist    jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object'),
  photo_paths  text[] not null default '{}',
  notes        text check (length(notes) <= 2000),
  inspected_by uuid,
  inspected_at timestamptz not null default now(),
  unique (order_id, stage)
);

create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  milestone   text not null check (milestone in
                ('order_advance','project_completion','final_settlement')),
  amount      numeric(14,2) not null check (amount >= 0),
  status      text not null default 'pending' check (status in
                ('pending','received','released','refunded','failed')),
  provider    text,
  provider_ref text,
  recorded_by uuid,
  approved_by uuid,
  at          timestamptz not null default now(),
  unique (order_id, milestone)
);

-- Who is in this order?
create or replace function public.is_order_party(p_order_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id and (o.buyer_id = auth.uid() or o.seller_id = auth.uid())
  );
$$;
revoke all on function public.is_order_party(uuid) from public, anon, authenticated;
grant execute on function public.is_order_party(uuid) to authenticated;

alter table public.orders       enable row level security;
alter table public.order_events enable row level security;
alter table public.usage_logs   enable row level security;
alter table public.inspections  enable row level security;
alter table public.payments     enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_log    enable row level security;

drop policy if exists "orders: parties and ops read"  on public.orders;
drop policy if exists "events: parties and ops read"  on public.order_events;
drop policy if exists "usage: parties and ops read"   on public.usage_logs;
drop policy if exists "inspections: parties and ops read" on public.inspections;
drop policy if exists "payments: parties and staff read"  on public.payments;
drop policy if exists "settings: staff read" on public.app_settings;
drop policy if exists "audit: ops read" on public.audit_log;

create policy "orders: parties and ops read" on public.orders for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid()
         or public.has_staff_role(array['platform_admin', 'operations', 'finance']));
create policy "events: parties and ops read" on public.order_events for select to authenticated
  using (public.is_order_party(order_id)
         or public.has_staff_role(array['platform_admin', 'operations', 'finance']));
create policy "usage: parties and ops read" on public.usage_logs for select to authenticated
  using (public.is_order_party(order_id)
         or public.has_staff_role(array['platform_admin', 'operations']));
create policy "inspections: parties and ops read" on public.inspections for select to authenticated
  using (public.is_order_party(order_id)
         or public.has_staff_role(array['platform_admin', 'operations']));
create policy "payments: parties and staff read" on public.payments for select to authenticated
  using (public.is_order_party(order_id)
         or public.has_staff_role(array['platform_admin', 'operations', 'finance']));
create policy "settings: staff read" on public.app_settings for select to authenticated
  using (public.is_staff());
create policy "audit: ops read" on public.audit_log for select to authenticated
  using (public.has_staff_role(array['platform_admin', 'operations']));

revoke all on public.orders, public.order_events, public.usage_logs,
              public.inspections, public.payments, public.app_settings,
              public.audit_log from anon;
revoke insert, update, delete on public.orders, public.order_events, public.usage_logs,
              public.inspections, public.payments, public.app_settings,
              public.audit_log from authenticated;
grant select on public.orders, public.order_events, public.usage_logs,
              public.inspections, public.payments, public.app_settings,
              public.audit_log to authenticated;

-- Orders with both company names (names are revealed once an order exists).
drop view if exists public.my_orders;
create view public.my_orders with (security_invoker = false) as
  select o.id, o.order_no, o.status, o.amount, o.starts_on, o.ends_on,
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
         (o.seller_id = auth.uid()) as i_am_seller
  from public.orders o
  join public.tools t on t.id = o.tool_id
  where o.buyer_id = auth.uid() or o.seller_id = auth.uid()
     or public.has_staff_role(array['platform_admin', 'operations', 'finance']);
revoke all on public.my_orders from public, anon;
grant select on public.my_orders to authenticated;

create or replace function public.add_order_event(
  p_order uuid, p_from text, p_to text, p_note text
) returns void
language sql security definer
set search_path = public, pg_temp
as $$
  insert into public.order_events (order_id, from_status, to_status, actor_id, note)
  values (p_order, p_from, p_to, auth.uid(), nullif(trim(p_note), ''));
$$;
revoke all on function public.add_order_event(uuid, text, text, text) from public, anon, authenticated;

-- The buyer picks a quote. This creates the order and locks the tool.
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

  insert into public.orders (rfq_id, quote_id, buyer_id, seller_id, tool_id, amount)
  values (v_rfq.id, v_q.id, v_uid, v_q.seller_id, v_q.tool_id, v_q.amount)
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

create or replace function public.log_usage(
  p_order_id uuid, p_shots_start bigint, p_shots_end bigint
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_o    public.orders%rowtype;
  v_last bigint;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found or (v_o.buyer_id <> auth.uid() and v_o.seller_id <> auth.uid()
                   and not public.has_staff_role(array['platform_admin', 'operations'])) then
    raise exception 'Order not found.';
  end if;
  if v_o.status <> 'IN_PROJECT' then
    raise exception 'Usage can be logged only while the project is running.';
  end if;
  if p_shots_start is null or p_shots_end is null or p_shots_start < 0
     or p_shots_end < p_shots_start then
    raise exception 'The end count must not be below the start count.';
  end if;

  select max(shots_end) into v_last from public.usage_logs where order_id = p_order_id;
  if v_last is not null and p_shots_start < v_last then
    raise exception 'The start count must continue from the last entry (%).', v_last;
  end if;

  insert into public.usage_logs (order_id, tool_id, shots_start, shots_end, logged_by)
  values (p_order_id, v_o.tool_id, p_shots_start, p_shots_end, auth.uid());
end;
$$;

-- The tool owner (or operations) records the tool's condition at hand-over
-- and again when it comes back.
create or replace function public.record_inspection(
  p_order_id uuid, p_stage text, p_grade text,
  p_checklist jsonb default '{}'::jsonb,
  p_photo_paths text[] default '{}',
  p_notes text default null
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_o    public.orders%rowtype;
  v_path text;
  v_id   uuid;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found or (v_o.seller_id <> v_uid
                   and not public.has_staff_role(array['platform_admin', 'operations'])) then
    raise exception 'Only the tool owner can record an inspection.';
  end if;

  if p_stage not in ('handover', 'return') then
    raise exception 'Stage must be handover or return.';
  end if;
  if p_grade not in ('A', 'B', 'C') then
    raise exception 'Grade must be A, B or C.';
  end if;
  if p_stage = 'handover' and v_o.status <> 'CONFIRMED' then
    raise exception 'The hand-over inspection is recorded after the order is confirmed.';
  end if;
  if p_stage = 'return' and v_o.status <> 'RETURN_PENDING' then
    raise exception 'The return inspection is recorded once the tool is on its way back.';
  end if;

  foreach v_path in array coalesce(p_photo_paths, '{}') loop
    if v_path not like v_uid::text || '/%' then
      raise exception 'Photos must be in your own upload folder.';
    end if;
  end loop;

  begin
    insert into public.inspections
      (order_id, tool_id, stage, grade, checklist, photo_paths, notes, inspected_by)
    values
      (p_order_id, v_o.tool_id, p_stage, p_grade, coalesce(p_checklist, '{}'::jsonb),
       coalesce(p_photo_paths, '{}'), nullif(trim(p_notes), ''), v_uid)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This inspection has already been recorded.';
  end;

  perform public.log_audit('inspection.record', 'order', p_order_id::text,
    jsonb_build_object('stage', p_stage, 'grade', p_grade));
  return v_id;
end;
$$;

-- Moves an order one step. Who may do each step, and in which order, is
-- decided here.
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
begin
  select * into v_o from public.orders where id = p_order_id for update;
  v_ops    := public.has_staff_role(array['platform_admin', 'operations']);
  v_buyer  := found and v_o.buyer_id  = v_uid;
  v_seller := found and v_o.seller_id = v_uid;

  if not found or not (v_buyer or v_seller or v_ops) then
    raise exception 'Order not found.';
  end if;

  -- who may take which step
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

  if not v_ok then
    raise exception 'You are not allowed to make this change.';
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

-- Payments are recorded by finance. Nothing here moves money.
create or replace function public.record_payment(
  p_order_id uuid, p_milestone text, p_amount numeric, p_status text,
  p_provider text default null, p_provider_ref text default null
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_existing public.payments%rowtype;
begin
  if not public.has_staff_role(array['platform_admin', 'finance']) then
    raise exception 'Only the finance team can record payments.';
  end if;
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'Order not found.';
  end if;
  if p_status not in ('pending', 'received', 'failed', 'refunded') then
    raise exception 'Use release_payment to mark a payment as released.';
  end if;

  select * into v_existing from public.payments
   where order_id = p_order_id and milestone = p_milestone for update;
  if found and v_existing.status = 'released' then
    raise exception 'A released payment cannot be changed.';
  end if;

  insert into public.payments
    (order_id, milestone, amount, status, provider, provider_ref, recorded_by)
  values
    (p_order_id, p_milestone, p_amount, p_status, p_provider, p_provider_ref, auth.uid())
  on conflict (order_id, milestone) do update
    set amount = excluded.amount, status = excluded.status,
        provider = excluded.provider, provider_ref = excluded.provider_ref,
        recorded_by = excluded.recorded_by, at = now()
  returning id into v_id;

  perform public.log_audit('payment.record', 'payment', v_id::text,
    jsonb_build_object('order', p_order_id, 'milestone', p_milestone,
                       'amount', p_amount, 'status', p_status));
  return v_id;
end;
$$;

create or replace function public.release_payment(p_payment_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_p public.payments%rowtype;
  v_second boolean;
begin
  if not public.has_staff_role(array['platform_admin', 'finance']) then
    raise exception 'Only the finance team can release payments.';
  end if;

  select * into v_p from public.payments where id = p_payment_id for update;
  if not found or v_p.status <> 'received' then
    raise exception 'Only a received payment can be released.';
  end if;

  select coalesce((value)::text = 'true', false) into v_second
    from public.app_settings where key = 'require_second_approver';
  if coalesce(v_second, false) and v_p.recorded_by = auth.uid() then
    raise exception 'A second finance person must release this payment.';
  end if;

  update public.payments
     set status = 'released', approved_by = auth.uid(), at = now()
   where id = p_payment_id;

  perform public.log_audit('payment.release', 'payment', p_payment_id::text, null);
end;
$$;

-- =====================================================================
-- 7. Dashboard numbers
-- =====================================================================

create or replace function public.dashboard_summary()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please log in.';
  end if;

  return jsonb_build_object(
    'tools', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.tools
         where owner_id = v_uid group by status) s), '{}'::jsonb),
    'requests', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.rfqs
         where buyer_id = v_uid group by status) s), '{}'::jsonb),
    'quotes_sent', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.quotes
         where seller_id = v_uid group by status) s), '{}'::jsonb),
    'quotes_waiting_for_me', (select count(*) from public.quotes q
        join public.rfqs r on r.id = q.rfq_id
        where r.buyer_id = v_uid and q.status = 'SUBMITTED'),
    'requests_to_quote', (select count(*) from public.rfq_inbox where not i_quoted),
    'orders_as_buyer', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.orders
         where buyer_id = v_uid group by status) s), '{}'::jsonb),
    'orders_as_seller', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.orders
         where seller_id = v_uid group by status) s), '{}'::jsonb)
  );
end;
$$;

create or replace function public.admin_summary()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff() then
    raise exception 'Only the Takshaya team can see this.';
  end if;

  return jsonb_build_object(
    'applications', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.verification_applications
         group by status) s), '{}'::jsonb),
    'tools', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.tools group by status) s), '{}'::jsonb),
    'orders', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.orders group by status) s), '{}'::jsonb),
    'payments', coalesce((select jsonb_object_agg(status, n) from (
        select status, count(*) as n from public.payments group by status) s), '{}'::jsonb)
  );
end;
$$;

-- Functions the website may call (all check who is asking).
revoke all on function public.review_tool(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.submit_quote(uuid, uuid, numeric, text, date) from public, anon, authenticated;
revoke all on function public.withdraw_quote(uuid) from public, anon, authenticated;
revoke all on function public.cancel_rfq(uuid) from public, anon, authenticated;
revoke all on function public.accept_quote(uuid) from public, anon, authenticated;
revoke all on function public.log_usage(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function public.record_inspection(uuid, text, text, jsonb, text[], text) from public, anon, authenticated;
revoke all on function public.advance_order(uuid, text, text) from public, anon, authenticated;
revoke all on function public.record_payment(uuid, text, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.release_payment(uuid) from public, anon, authenticated;
revoke all on function public.dashboard_summary() from public, anon, authenticated;
revoke all on function public.admin_summary() from public, anon, authenticated;

grant execute on function public.review_tool(uuid, boolean, text) to authenticated;
grant execute on function public.submit_quote(uuid, uuid, numeric, text, date) to authenticated;
grant execute on function public.withdraw_quote(uuid) to authenticated;
grant execute on function public.cancel_rfq(uuid) to authenticated;
grant execute on function public.accept_quote(uuid) to authenticated;
grant execute on function public.log_usage(uuid, bigint, bigint) to authenticated;
grant execute on function public.record_inspection(uuid, text, text, jsonb, text[], text) to authenticated;
grant execute on function public.advance_order(uuid, text, text) to authenticated;
grant execute on function public.record_payment(uuid, text, numeric, text, text, text) to authenticated;
grant execute on function public.release_payment(uuid) to authenticated;
grant execute on function public.dashboard_summary() to authenticated;
grant execute on function public.admin_summary() to authenticated;

-- =====================================================================
-- 8. File storage (private buckets; files are opened with short-lived links)
--    tool-photos        listing photos, visible to verified buyers once live
--    rfq-files          part drawings, visible to sellers who can quote
--    inspection-photos  condition photos, visible to the two order parties
-- Every file lives under a folder named after the uploader's user id.
-- =====================================================================

create or replace function public.can_view_tool_photo(p_name text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.is_approved() and exists (
    select 1 from public.tools t
    where t.status = 'AVAILABLE'
      and t.owner_id::text = split_part(p_name, '/', 1)
      and t.photos @> jsonb_build_array(jsonb_build_object('path', p_name))
  );
$$;

create or replace function public.can_view_rfq_file(p_name text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.is_approved() and exists (
    select 1 from public.rfqs r
    where r.drawing_path = p_name
      and (
        r.buyer_id = auth.uid()
        or exists (select 1 from public.quotes q
                   where q.rfq_id = r.id and q.seller_id = auth.uid())
        or (r.status in ('OPEN', 'QUOTED')
            and (r.target_tool_id is null
                 or exists (select 1 from public.tools t
                            where t.id = r.target_tool_id and t.owner_id = auth.uid())))
      )
  );
$$;

create or replace function public.can_view_inspection_photo(p_name text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.inspections i
    join public.orders o on o.id = i.order_id
    where p_name = any (i.photo_paths)
      and (o.buyer_id = auth.uid() or o.seller_id = auth.uid())
  );
$$;

revoke all on function public.can_view_tool_photo(text) from public, anon, authenticated;
revoke all on function public.can_view_rfq_file(text) from public, anon, authenticated;
revoke all on function public.can_view_inspection_photo(text) from public, anon, authenticated;
grant execute on function public.can_view_tool_photo(text) to authenticated;
grant execute on function public.can_view_rfq_file(text) to authenticated;
grant execute on function public.can_view_inspection_photo(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('tool-photos', 'tool-photos', false, 5242880,
     array['image/jpeg', 'image/png', 'image/webp']),
  ('rfq-files', 'rfq-files', false, 10485760,
     array['application/pdf', 'image/jpeg', 'image/png']),
  ('inspection-photos', 'inspection-photos', false, 5242880,
     array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "tool photos: upload own folder" on storage.objects;
drop policy if exists "tool photos: read"              on storage.objects;
drop policy if exists "tool photos: delete own"        on storage.objects;
drop policy if exists "rfq files: upload own folder"   on storage.objects;
drop policy if exists "rfq files: read"                on storage.objects;
drop policy if exists "rfq files: delete own"          on storage.objects;
drop policy if exists "inspection photos: upload own folder" on storage.objects;
drop policy if exists "inspection photos: read"              on storage.objects;

create policy "tool photos: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'tool-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_approved());
create policy "tool photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'tool-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.can_view_tool_photo(name)
              or public.has_staff_role(array['platform_admin', 'kyc_reviewer', 'operations'])));
create policy "tool photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'tool-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "rfq files: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'rfq-files'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_approved());
create policy "rfq files: read" on storage.objects for select to authenticated
  using (bucket_id = 'rfq-files'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.can_view_rfq_file(name)
              or public.has_staff_role(array['platform_admin', 'operations'])));
create policy "rfq files: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'rfq-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "inspection photos: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'inspection-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_approved());
create policy "inspection photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'inspection-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.can_view_inspection_photo(name)
              or public.has_staff_role(array['platform_admin', 'operations'])));

-- Tell the API to pick up the new tables, views and functions.
notify pgrst, 'reload schema';
