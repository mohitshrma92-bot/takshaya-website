-- Takshaya backend, part 5: notifications (in-app now, email through the
-- send-notifications function). Run after 001-004. Safe to re-run.
--
-- Messages use reference numbers only (RFQ-00012, ORD-00003, TKS-T-00005),
-- never company names, so nothing is revealed before an order exists.
-- A problem creating a notification never blocks the real action.

create table if not exists public.notifications (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  emailed_at  timestamptz,
  email_error text,
  attempts    int not null default 0
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (user_id) where read_at is null;
create index if not exists notifications_unsent_idx
  on public.notifications (id) where emailed_at is null;

alter table public.notifications enable row level security;

drop policy if exists "notifications: own read"   on public.notifications;
drop policy if exists "notifications: own mark read" on public.notifications;

create policy "notifications: own read" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "notifications: own mark read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Internal helpers (not callable from the website) ---------------------------

create or replace function public.notify_user(
  p_user uuid, p_kind text, p_title text, p_body text, p_link text
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, kind, title, body, link)
  values (p_user, p_kind, p_title, p_body, p_link);
exception when others then
  raise warning 'notification failed: %', sqlerrm;
end;
$$;

create or replace function public.notify_staff(
  p_roles text[], p_kind text, p_title text, p_body text, p_link text
) returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  for r in select distinct user_id from public.staff_users where role = any (p_roles) loop
    perform public.notify_user(r.user_id, p_kind, p_title, p_body, p_link);
  end loop;
exception when others then
  raise warning 'staff notification failed: %', sqlerrm;
end;
$$;

revoke all on function public.notify_user(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.notify_staff(text[], text, text, text, text) from public, anon, authenticated;

-- Events ----------------------------------------------------------------------

-- New request: the owner of the targeted listing, or owners who currently
-- have a live tool of the requested type (open requests).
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
  elsif new.tool_type is not null then
    for r in
      select distinct t.owner_id
        from public.tools t
        join public.verification_applications a
          on a.user_id = t.owner_id and a.status = 'APPROVED'
       where t.status = 'AVAILABLE' and t.tool_type = new.tool_type
         and t.owner_id <> new.buyer_id
       limit 50
    loop
      perform public.notify_user(r.owner_id, 'rfq_open', 'New request matching your tools',
        new.rfq_no || ' asks for a tool type you list. Log in to view it and send a quote.',
        '/rfq-inbox');
    end loop;
  end if;
  return new;
exception when others then
  raise warning 'rfq notification failed: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.trg_notify_quote()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  perform public.notify_user(
    (select buyer_id from public.rfqs where id = new.rfq_id),
    'quote_received', 'New quote on your request',
    'You have a new quote on ' || (select rfq_no from public.rfqs where id = new.rfq_id) ||
    '. Log in to compare quotes.',
    '/rfqs');
  return new;
exception when others then
  raise warning 'quote notification failed: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.trg_notify_order_event()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  link text;
  no text;
begin
  select * into o from public.orders where id = new.order_id;
  if not found then return new; end if;
  link := '/orders/' || o.id;
  no := o.order_no;

  if new.to_status = 'PLACED' then
    perform public.notify_user(o.seller_id, 'order_placed', 'New order',
      'A quote of yours was accepted. Order ' || no || ' is waiting for you to confirm.', link);
  elsif new.to_status = 'CONFIRMED' then
    perform public.notify_user(o.buyer_id, 'order_confirmed', 'Order confirmed',
      'Order ' || no || ' was confirmed by the tool owner.', link);
  elsif new.to_status = 'IN_PROJECT' then
    perform public.notify_user(o.buyer_id, 'order_started', 'Tool handed over',
      'Order ' || no || ': the tool has been handed over and the project has started.', link);
  elsif new.to_status = 'COMPLETED' then
    perform public.notify_user(o.seller_id, 'order_completed', 'Project complete',
      'Order ' || no || ' was marked complete. The buyer will send the tool back.', link);
  elsif new.to_status = 'RETURN_PENDING' then
    perform public.notify_user(o.seller_id, 'order_return', 'Tool on its way back',
      'Order ' || no || ': please inspect the tool when it arrives.', link);
  elsif new.to_status = 'INSPECTED' then
    perform public.notify_user(o.buyer_id, 'order_inspected', 'Return inspected',
      'Order ' || no || ': the returned tool has been inspected.', link);
  elsif new.to_status = 'DISPUTED' then
    perform public.notify_staff(array['platform_admin', 'operations'], 'order_review',
      'Order needs review', 'Order ' || no || ' came back in worse condition than it left.', link);
    perform public.notify_user(o.buyer_id, 'order_review', 'Order under review',
      'Order ' || no || ' is being reviewed by Takshaya.', link);
    perform public.notify_user(o.seller_id, 'order_review', 'Order under review',
      'Order ' || no || ' is being reviewed by Takshaya.', link);
  elsif new.to_status = 'CLOSED' then
    perform public.notify_user(o.buyer_id, 'order_closed', 'Order closed', 'Order ' || no || ' is closed.', link);
    perform public.notify_user(o.seller_id, 'order_closed', 'Order closed', 'Order ' || no || ' is closed.', link);
  elsif new.to_status = 'CANCELLED' then
    if o.buyer_id is distinct from new.actor_id then
      perform public.notify_user(o.buyer_id, 'order_cancelled', 'Order cancelled', 'Order ' || no || ' was cancelled.', link);
    end if;
    if o.seller_id is distinct from new.actor_id then
      perform public.notify_user(o.seller_id, 'order_cancelled', 'Order cancelled', 'Order ' || no || ' was cancelled.', link);
    end if;
  end if;
  return new;
exception when others then
  raise warning 'order notification failed: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.trg_notify_tool()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'PENDING_REVIEW'
     and (tg_op = 'INSERT' or old.status is distinct from 'PENDING_REVIEW') then
    perform public.notify_staff(array['platform_admin', 'kyc_reviewer'], 'tool_review',
      'Listing waiting for review', new.tool_code || ' is waiting for your review.', '/admin/tools');
  elsif tg_op = 'UPDATE' and old.status = 'PENDING_REVIEW' and new.status = 'AVAILABLE' then
    perform public.notify_user(new.owner_id, 'tool_approved', 'Listing approved',
      new.tool_code || ' is now live in the marketplace.', '/tools');
  elsif tg_op = 'UPDATE' and old.status = 'PENDING_REVIEW' and new.status = 'REJECTED' then
    perform public.notify_user(new.owner_id, 'tool_rejected', 'Listing not approved',
      new.tool_code || ' was not approved. Log in to see the reason.', '/tools');
  end if;
  return new;
exception when others then
  raise warning 'tool notification failed: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.trg_notify_application()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' and new.status = 'PENDING_REVIEW' then
    perform public.notify_staff(array['platform_admin', 'kyc_reviewer'], 'kyc_review',
      'New business verification', 'A company has submitted its verification and is waiting for review.', '/admin/review');
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    if new.status = 'APPROVED' then
      perform public.notify_user(new.user_id, 'kyc_approved', 'Your business is verified',
        'You can now browse the marketplace, list tools and raise requests.', '/dashboard');
    elsif new.status = 'REJECTED' then
      perform public.notify_user(new.user_id, 'kyc_rejected', 'Verification not approved',
        'We could not approve your application. Log in to see the reason.', '/dashboard');
    elsif new.status = 'SUSPENDED' then
      perform public.notify_user(new.user_id, 'kyc_suspended', 'Account suspended',
        'Your account has been suspended. Please contact Takshaya support.', '/dashboard');
    end if;
  end if;
  return new;
exception when others then
  raise warning 'application notification failed: %', sqlerrm;
  return new;
end;
$$;

create or replace function public.trg_notify_payment()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
begin
  if tg_op = 'UPDATE' and old.status = new.status then return new; end if;
  select * into o from public.orders where id = new.order_id;
  if not found then return new; end if;

  if new.status = 'received' then
    perform public.notify_user(o.buyer_id, 'payment_received', 'Payment recorded',
      'We recorded your payment on order ' || o.order_no || '.', '/orders/' || o.id);
    perform public.notify_user(o.seller_id, 'payment_received', 'Payment received by Takshaya',
      'A payment was received for order ' || o.order_no || '.', '/orders/' || o.id);
  elsif new.status = 'released' then
    perform public.notify_user(o.seller_id, 'payment_released', 'Payment released',
      'A payment for order ' || o.order_no || ' has been released to you.', '/orders/' || o.id);
  end if;
  return new;
exception when others then
  raise warning 'payment notification failed: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.trg_notify_rfq(), public.trg_notify_quote(),
  public.trg_notify_order_event(), public.trg_notify_tool(),
  public.trg_notify_application(), public.trg_notify_payment()
  from public, anon, authenticated;

drop trigger if exists notify_rfq_trg on public.rfqs;
create trigger notify_rfq_trg after insert on public.rfqs
  for each row execute function public.trg_notify_rfq();

drop trigger if exists notify_quote_trg on public.quotes;
create trigger notify_quote_trg after insert on public.quotes
  for each row execute function public.trg_notify_quote();

drop trigger if exists notify_order_event_trg on public.order_events;
create trigger notify_order_event_trg after insert on public.order_events
  for each row execute function public.trg_notify_order_event();

drop trigger if exists notify_tool_trg on public.tools;
create trigger notify_tool_trg after insert or update of status on public.tools
  for each row execute function public.trg_notify_tool();

drop trigger if exists notify_application_trg on public.verification_applications;
create trigger notify_application_trg after insert or update of status on public.verification_applications
  for each row execute function public.trg_notify_application();

drop trigger if exists notify_payment_trg on public.payments;
create trigger notify_payment_trg after insert or update of status on public.payments
  for each row execute function public.trg_notify_payment();

notify pgrst, 'reload schema';
