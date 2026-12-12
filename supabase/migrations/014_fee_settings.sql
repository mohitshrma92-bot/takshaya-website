-- Script 14: fee rates screen for the team
--
-- Lets the team see the two fee rates, and lets platform admins change them from the website
-- instead of SQL. A rate must be between 0 and 20. Every change is written to the audit log
-- with the old and new values. A change applies to quotes sent from then on; quotes already
-- sent and orders already placed keep the rate they were made with.
-- Run after 013. Safe to run more than once.

create or replace function public.get_fee_rates()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_staff_role(array['platform_admin', 'operations', 'finance']) then
    raise exception 'Only the Takshaya team can see this.';
  end if;
  return jsonb_build_object(
    'buyer_fee_pct', public.fee_pct('buyer_fee_pct'),
    'supplier_fee_pct', public.fee_pct('supplier_fee_pct'),
    'last_changed_at', (select max(at) from public.audit_log where action = 'fee_rates.change')
  );
end;
$$;

create or replace function public.set_fee_rates(p_buyer numeric, p_supplier numeric)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_old_b numeric;
  v_old_s numeric;
begin
  if not public.has_staff_role(array['platform_admin']) then
    raise exception 'Only a platform admin can change the fee rates.';
  end if;
  if p_buyer is null or p_supplier is null
     or p_buyer < 0 or p_buyer > 20 or p_supplier < 0 or p_supplier > 20 then
    raise exception 'Each rate must be between 0 and 20.';
  end if;

  v_old_b := public.fee_pct('buyer_fee_pct');
  v_old_s := public.fee_pct('supplier_fee_pct');

  insert into public.app_settings (key, value) values
    ('buyer_fee_pct', to_jsonb(round(p_buyer, 2))),
    ('supplier_fee_pct', to_jsonb(round(p_supplier, 2)))
  on conflict (key) do update set value = excluded.value;

  perform public.log_audit('fee_rates.change', 'app_settings', 'fee_rates',
    jsonb_build_object('buyer_old', v_old_b, 'buyer_new', round(p_buyer, 2),
                       'supplier_old', v_old_s, 'supplier_new', round(p_supplier, 2)));

  return public.get_fee_rates();
end;
$$;

revoke all on function public.get_fee_rates() from public, anon;
revoke all on function public.set_fee_rates(numeric, numeric) from public, anon;
grant execute on function public.get_fee_rates() to authenticated;
grant execute on function public.set_fee_rates(numeric, numeric) to authenticated;

notify pgrst, 'reload schema';
