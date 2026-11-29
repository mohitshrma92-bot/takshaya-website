-- Takshaya backend, part 4: security tightening found in the review.
-- Run in the Supabase SQL Editor after 001-003. Safe to re-run.
--
--   * Removes database permissions nobody needs (second line of defence;
--     the row rules already blocked these).
--   * Limits how much one account can create, so it cannot be used for spam.
--   * Stops an order being cancelled while money is recorded on it. Refund
--     the payment first, then cancel.

-- 1. Remove unneeded permissions ------------------------------------------

revoke insert, update, delete on
  public.marketplace_tools, public.rfq_inbox,
  public.quotes_received, public.my_orders
  from authenticated, anon;

-- Supabase hands every new table broad default permissions. Customers never
-- need to empty tables, add triggers or create references.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

revoke insert, update, delete on public.staff_users from authenticated, anon;
revoke all on public.staff_users from anon;
revoke delete on public.verification_applications from authenticated;

revoke all on function public.can_review_kyc() from public, anon;
grant execute on function public.can_review_kyc() to authenticated;

revoke all on function public.tools_guard() from public, anon, authenticated;
revoke all on function public.rfqs_guard() from public, anon, authenticated;

-- 2. Limits per account ----------------------------------------------------

create or replace function public.limit_rfqs()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.rfqs
       where buyer_id = new.buyer_id
         and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'You have raised many requests today. Please try again tomorrow or contact Takshaya.';
  end if;
  return new;
end;
$$;

create or replace function public.limit_tools()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.tools
       where owner_id = new.owner_id and status <> 'RETIRED') >= 200 then
    raise exception 'You have reached the listing limit. Retire old listings or contact Takshaya.';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_rfqs() from public, anon, authenticated;
revoke all on function public.limit_tools() from public, anon, authenticated;

drop trigger if exists rfqs_limit_trg on public.rfqs;
create trigger rfqs_limit_trg before insert on public.rfqs
  for each row execute function public.limit_rfqs();

drop trigger if exists tools_limit_trg on public.tools;
create trigger tools_limit_trg before insert on public.tools
  for each row execute function public.limit_tools();

-- 3. No cancelling an order that has money on it ----------------------------

create or replace function public.orders_cancel_check()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'CANCELLED' and old.status <> 'CANCELLED'
     and exists (select 1 from public.payments p
                  where p.order_id = new.id and p.status in ('received', 'released')) then
    raise exception 'A payment is recorded on this order. Refund it first, then cancel.';
  end if;
  return new;
end;
$$;

revoke all on function public.orders_cancel_check() from public, anon, authenticated;

drop trigger if exists orders_cancel_trg on public.orders;
create trigger orders_cancel_trg before update of status on public.orders
  for each row execute function public.orders_cancel_check();

notify pgrst, 'reload schema';
