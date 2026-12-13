-- Script 10: categories on requests
--
-- A request now has one of the eight categories. Open requests reach owners who have a
-- live listing in that category (by notification), and only listings in the same
-- category can be used to quote on an open request.
-- Existing requests become "Moulds & dies". Safe to run more than once. Run after 009.

alter table public.rfqs
  add column if not exists category text not null default 'moulds_dies';

alter table public.rfqs drop constraint if exists rfqs_category_check;
alter table public.rfqs add constraint rfqs_category_check check (category in (
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing'));

create index if not exists rfqs_category_idx on public.rfqs (category);

-- What sellers see (category added on the end so grants stay).
drop view if exists public.rfq_inbox;
create view public.rfq_inbox with (security_invoker = false) as
  select r.id, r.rfq_no, r.title, r.requirement, r.industry, r.tool_type,
         r.quantity, r.annual_volume, r.preferred_state, r.needed_by,
         r.drawing_path, r.target_tool_id, r.status, r.created_at,
         exists (select 1 from public.quotes q
                 where q.rfq_id = r.id and q.seller_id = auth.uid()) as i_quoted,
         r.category
  from public.rfqs r
  join public.verification_applications ba
    on ba.user_id = r.buyer_id and ba.status = 'APPROVED'
  where public.is_approved()
    and r.buyer_id <> auth.uid()
    and r.status in ('OPEN', 'QUOTED')
    and (r.target_tool_id is null
         or exists (select 1 from public.tools t
                    where t.id = r.target_tool_id and t.owner_id = auth.uid()));

-- Quoting: an open request must be answered from a listing in the same category.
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
  -- An open request is answered from a listing in the same category.
  if v_rfq.target_tool_id is null and v_tool.category <> v_rfq.category then
    raise exception 'Quote with a listing in the same category as the request.';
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

-- Notifications: owners with a live listing in the request's category.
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

-- dropping a view removes its permissions, so set them again
revoke all on public.rfq_inbox from public, anon, authenticated;
grant select on public.rfq_inbox to authenticated;

notify pgrst, 'reload schema';
