-- Payment reminders. A daily job tells buyers about an advance that is still unpaid and about a
-- balance that is coming due or overdue, and tells finance when a balance is overdue.
-- Each reminder is sent once (tracked in payment_reminders_sent).

-- The bill maths lives in one place. _order_bill_core has no access check and is for server use
-- only; order_bill keeps the buyer-and-team check and calls it.
CREATE OR REPLACE FUNCTION public._order_bill_core(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_o public.orders%rowtype;
  v_goods numeric(14,2); v_freight numeric(14,2);
  v_gst_g numeric(14,2); v_gst_f numeric(14,2); v_total numeric(14,2);
  v_adv_due numeric(14,2); v_paid numeric(14,2); v_adv_paid numeric(14,2);
  v_cn numeric(14,2); v_notes jsonb; v_dep jsonb;
begin
  select * into v_o from public.orders where id = p_order;
  if not found then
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
$function$;

revoke all on function public._order_bill_core(uuid) from public, anon, authenticated;

create or replace function public.order_bill(p_order uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_o public.orders%rowtype;
begin
  select * into v_o from public.orders where id = p_order;
  if not found or not (public.has_staff_role(array['platform_admin', 'operations', 'finance']) or v_o.buyer_id = auth.uid()) then
    raise exception 'Order not found.';
  end if;
  return public._order_bill_core(p_order);
end;
$$;
revoke all on function public.order_bill(uuid) from public, anon;
grant execute on function public.order_bill(uuid) to authenticated;

create table if not exists public.payment_reminders_sent (
  order_id uuid not null references public.orders(id) on delete cascade,
  kind     text not null,
  sent_on  date not null default current_date,
  primary key (order_id, kind)
);
alter table public.payment_reminders_sent enable row level security;
revoke all on public.payment_reminders_sent from public, anon, authenticated;

create or replace function public._money(p numeric) returns text
language sql immutable
as $$ select 'Rs ' || trim(to_char(coalesce(p, 0), 'FM999999999990.00')) $$;
revoke all on function public._money(numeric) from public, anon, authenticated;

-- Sends whatever is due today. Returns the number of reminders sent.
create or replace function public.send_payment_reminders()
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  o record;
  b jsonb;
  v_sent int := 0;
  v_age int;
  v_days int;
  v_owing numeric;
  v_adv_left numeric;
  v_kinds text[];
  v_top text;
  v_title text;
  v_body text;
begin
  for o in
    select id, order_no, buyer_id, status, created_at, advance_pct
      from public.orders
     where status not in ('CLOSED', 'CANCELLED', 'DISPUTED')
  loop
    b := public._order_bill_core(o.id);

    -- 1. Advance not yet paid
    v_adv_left := (b->>'advance_due')::numeric - (b->>'advance_paid')::numeric;
    if o.advance_pct > 0 and v_adv_left > 0 and o.status in ('PLACED', 'CONFIRMED') then
      v_age := current_date - o.created_at::date;
      v_kinds := array[]::text[];
      if v_age >= 1 then v_kinds := array_append(v_kinds, 'advance_1'::text); end if;
      if v_age >= 3 then v_kinds := array_append(v_kinds, 'advance_2'::text); end if;
      if v_age >= 7 then v_kinds := array_append(v_kinds, 'advance_3'::text); end if;
      if coalesce(array_length(v_kinds, 1), 0) > 0 then
        v_top := v_kinds[array_length(v_kinds, 1)];
        if not exists (select 1 from public.payment_reminders_sent where order_id = o.id and kind = v_top) then
          perform public.notify_user(o.buyer_id, 'payment_reminder', 'Advance payment pending',
            'The advance of ' || public._money(v_adv_left) || ' for order ' || o.order_no
              || ' is still pending. Please arrange it so we can confirm your order.',
            '/orders/' || o.id);
          insert into public.payment_reminders_sent (order_id, kind)
            select o.id, k from unnest(v_kinds) k on conflict do nothing;
          v_sent := v_sent + 1;
        end if;
      end if;
    end if;

    -- 2. Balance coming due or overdue (only once a due date exists)
    v_owing := (b->>'balance_due')::numeric;
    if b->>'due_date' is not null and v_owing > 0 then
      v_days := (b->>'due_date')::date - current_date;   -- negative once overdue
      v_kinds := array[]::text[];
      if v_days <= 3   then v_kinds := array_append(v_kinds, 'due_soon'::text);   end if;
      if v_days <= 0   then v_kinds := array_append(v_kinds, 'due_today'::text);  end if;
      if v_days <= -1  then v_kinds := array_append(v_kinds, 'overdue_1'::text);  end if;
      if v_days <= -7  then v_kinds := array_append(v_kinds, 'overdue_7'::text);  end if;
      if v_days <= -14 then v_kinds := array_append(v_kinds, 'overdue_14'::text); end if;
      if coalesce(array_length(v_kinds, 1), 0) > 0 then
        v_top := v_kinds[array_length(v_kinds, 1)];
        if not exists (select 1 from public.payment_reminders_sent where order_id = o.id and kind = v_top) then
          if v_top = 'due_soon' then
            v_title := 'Payment due soon';
            v_body := 'A payment of ' || public._money(v_owing) || ' for order ' || o.order_no
                      || ' is due on ' || to_char((b->>'due_date')::date, 'DD Mon YYYY') || '.';
          elsif v_top = 'due_today' then
            v_title := 'Payment due today';
            v_body := 'A payment of ' || public._money(v_owing) || ' for order ' || o.order_no || ' is due today.';
          else
            v_title := 'Payment overdue';
            v_body := 'A payment of ' || public._money(v_owing) || ' for order ' || o.order_no
                      || ' was due on ' || to_char((b->>'due_date')::date, 'DD Mon YYYY')
                      || ' and is overdue by ' || (-v_days) || ' day(s). Please pay as soon as you can.';
          end if;
          perform public.notify_user(o.buyer_id, 'payment_reminder', v_title, v_body, '/orders/' || o.id);
          if v_top like 'overdue%' then
            perform public.notify_staff(array['platform_admin', 'finance'], 'payment_overdue',
              'Overdue payment: ' || o.order_no,
              public._money(v_owing) || ' is overdue by ' || (-v_days) || ' day(s) on order ' || o.order_no || '.',
              '/orders/' || o.id);
          end if;
          insert into public.payment_reminders_sent (order_id, kind)
            select o.id, k from unnest(v_kinds) k on conflict do nothing;
          v_sent := v_sent + 1;
        end if;
      end if;
    end if;
  end loop;
  return v_sent;
end;
$$;
revoke all on function public.send_payment_reminders() from public, anon, authenticated;

-- For the team: run the reminders now.
create or replace function public.run_payment_reminders()
returns int
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['platform_admin', 'finance']) then
    raise exception 'Only finance or a platform admin can do this.';
  end if;
  return public.send_payment_reminders();
end;
$$;
revoke all on function public.run_payment_reminders() from public, anon;
grant execute on function public.run_payment_reminders() to authenticated;

-- Daily at 09:00 India time (03:30 UTC), where pg_cron is available.
do $cron$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'takshaya-payment-reminders';
    perform cron.schedule('takshaya-payment-reminders', '30 3 * * *', 'select public.send_payment_reminders()');
  else
    raise notice 'pg_cron is not available: schedule send_payment_reminders() another way.';
  end if;
end
$cron$;

notify pgrst, 'reload schema';
