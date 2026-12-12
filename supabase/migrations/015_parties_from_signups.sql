-- Script 15: fill "Buyers & suppliers" from the companies that sign up
--
-- The list used to hold only what the team typed in. Now every company that signs up on the
-- website appears in it automatically, with its contact details, location, GSTIN, verification
-- state and (for sellers) the categories they have listed in. The team keeps the same record
-- and adds status, notes and next steps on top. Nothing the team typed is overwritten.
--
--  * Kind: buyer, supplier or both, worked out from the roles chosen at sign-up and from what
--    the company has done on the site (listed tools, raised requests).
--  * Verification: approved = verified; waiting for review = self-declared; rejected or
--    suspended = not verified.
--  * The list stays up to date as applications are submitted or reviewed. A button on the
--    screen re-imports everyone, for people who signed up but have not applied yet.
-- Run after 007 and 011. Safe to run more than once.

alter table public.parties
  add column if not exists user_id uuid unique references auth.users(id) on delete set null;

create or replace function public.party_upsert(p_user uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  a        public.verification_applications%rowtype;
  v_email  text;
  v_meta   jsonb;
  v_name   text;
  v_person jsonb;
  v_addr   jsonb;
  v_roles  text[];
  v_sup    boolean;
  v_buy    boolean;
  v_has_t  boolean;
  v_has_r  boolean;
  v_kind   text;
  v_ver    text;
  v_cats   text[];
begin
  select * into a from public.verification_applications
   where user_id = p_user order by submitted_at desc nulls last, created_at desc limit 1;
  select u.email, coalesce(u.raw_user_meta_data, '{}'::jsonb) into v_email, v_meta
    from auth.users u where u.id = p_user;
  if not found then return false; end if;

  v_name := coalesce(nullif(trim(a.legal_company_name), ''), nullif(trim(a.trade_brand_name), ''),
                     nullif(trim(v_meta ->> 'company_name'), ''));
  if v_name is null or length(v_name) < 2 then return false; end if;

  v_person := case when jsonb_typeof(a.authorized_person) = 'object' then a.authorized_person else '{}'::jsonb end;
  v_addr   := case when jsonb_typeof(a.factory_addresses) = 'array' and jsonb_array_length(a.factory_addresses) > 0
                   then a.factory_addresses -> 0 else '{}'::jsonb end;

  select coalesce(array_agg(lower(case when jsonb_typeof(r) = 'string' then r #>> '{}'
                                       else coalesce(r ->> 'label', r ->> 'name', r ->> 'id') end)), '{}')
    into v_roles
    from jsonb_array_elements(case when jsonb_typeof(a.business_roles) = 'array' then a.business_roles else '[]'::jsonb end) r;

  v_sup := v_roles && array['material supplier', 'service provider', 'tool room', 'mould / tooling owner',
                            'component manufacturer', 'contract manufacturer'];
  v_buy := v_roles && array['manufacturer', 'oem', 'brand owner', 'brand / product owner'];
  v_has_t := exists (select 1 from public.tools where owner_id = p_user);
  v_has_r := exists (select 1 from public.rfqs where buyer_id = p_user);

  v_kind := case
    when (v_has_t or v_sup) and (v_has_r or v_buy) then 'both'
    when v_has_t or v_sup then 'supplier'
    when v_has_r or v_buy then 'buyer'
    else 'both' end;

  v_ver := case a.status
    when 'APPROVED' then 'verified'
    when 'PENDING_REVIEW' then 'self_declared'
    when 'UNDER_REVIEW' then 'self_declared'
    else 'unverified' end;
  if a.id is null then v_ver := 'unverified'; end if;

  select coalesce(array_agg(distinct category), '{}') into v_cats
    from public.tools where owner_id = p_user;

  insert into public.parties
    (user_id, kind, company_name, contact_person, email, phone, city, state, gstin,
     categories, verification, source)
  values
    (p_user, v_kind, left(v_name, 200),
     left(nullif(trim(v_person ->> 'fullName'), ''), 150),
     left(coalesce(nullif(trim(v_person ->> 'businessEmail'), ''), v_email), 200),
     left(nullif(trim(v_person ->> 'mobileNumber'), ''), 40),
     left(nullif(trim(coalesce(v_addr ->> 'city', v_addr ->> 'City')), ''), 100),
     left(nullif(trim(coalesce(v_addr ->> 'state', v_addr ->> 'State')), ''), 100),
     left(nullif(trim(a.gstin), ''), 20),
     v_cats, v_ver, 'Website sign-up')
  on conflict (user_id) do update set
    -- 'both' means undecided: refine it as we learn more. A kind the team chose is never changed.
    kind           = case when public.parties.kind = 'both' then excluded.kind else public.parties.kind end,
    company_name   = excluded.company_name,
    contact_person = coalesce(excluded.contact_person, public.parties.contact_person),
    email          = coalesce(excluded.email, public.parties.email),
    phone          = coalesce(excluded.phone, public.parties.phone),
    city           = coalesce(excluded.city, public.parties.city),
    state          = coalesce(excluded.state, public.parties.state),
    gstin          = coalesce(excluded.gstin, public.parties.gstin),
    verification   = excluded.verification,
    categories     = (select coalesce(array_agg(distinct c), '{}')
                        from unnest(public.parties.categories || excluded.categories) c);
  return true;
end;
$$;
revoke all on function public.party_upsert(uuid) from public, anon, authenticated;

-- Keep the list up to date when an application is submitted or reviewed.
-- A problem here must never stop a sign-up or a review, so errors are swallowed.
create or replace function public.parties_from_application()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  begin
    perform public.party_upsert(new.user_id);
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.parties_from_application() from public, anon, authenticated;

drop trigger if exists parties_from_application_trg on public.verification_applications;
create trigger parties_from_application_trg
  after insert or update on public.verification_applications
  for each row execute function public.parties_from_application();

-- The button on the screen: import everyone who has signed up.
create or replace function public.import_parties_from_signups()
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  if not public.has_staff_role(array['platform_admin', 'operations']) then
    raise exception 'Only the Takshaya team can do this.';
  end if;
  for r in
    select u.id from auth.users u
     where exists (select 1 from public.verification_applications a where a.user_id = u.id)
        or nullif(trim(coalesce(u.raw_user_meta_data ->> 'company_name', '')), '') is not null
  loop
    if public.party_upsert(r.id) then n := n + 1; end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.import_parties_from_signups() from public, anon;
grant execute on function public.import_parties_from_signups() to authenticated;

-- Fill the list now with everyone who has already signed up.
do $$
declare r record;
begin
  for r in
    select u.id from auth.users u
     where exists (select 1 from public.verification_applications a where a.user_id = u.id)
        or nullif(trim(coalesce(u.raw_user_meta_data ->> 'company_name', '')), '') is not null
  loop
    begin
      perform public.party_upsert(r.id);
    exception when others then
      null;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';
