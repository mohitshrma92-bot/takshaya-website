-- Script 9: the 8 categories on listings and the marketplace
--
-- Every listing gets a category (the same 8 shown on the website).
-- Existing listings become "Moulds & Dies", which is what they all are today.
-- Changing the category of a live listing sends it back for review, like any other edit.
-- Safe to run more than once. Run after 003.

alter table public.tools
  add column if not exists category text not null default 'moulds_dies';

alter table public.tools drop constraint if exists tools_category_check;
alter table public.tools add constraint tools_category_check check (category in (
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing'));

create index if not exists tools_category_idx on public.tools (category) where status = 'AVAILABLE';

-- Runs after tools_guard (triggers run in name order).
create or replace function public.tools_category_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.category is distinct from old.category then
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

drop trigger if exists tools_zz_category_guard on public.tools;
create trigger tools_zz_category_guard
  before update on public.tools
  for each row execute function public.tools_category_guard();

-- Buyers browse this view; the new column goes on the end so existing grants stay.
drop view if exists public.marketplace_tools;
create view public.marketplace_tools with (security_invoker = false) as
  select t.id, t.tool_code, t.tool_type, t.title, t.description, t.industry,
         t.specs, t.city, t.state, t.condition_grade, t.total_shots, t.photos,
         t.created_at, t.category
  from public.tools t
  join public.verification_applications oa
    on oa.user_id = t.owner_id and oa.status = 'APPROVED'
  where t.status = 'AVAILABLE'
    and public.is_approved();

-- dropping a view removes its permissions, so set them again
revoke all on public.marketplace_tools from public, anon, authenticated;
grant select on public.marketplace_tools to authenticated;

notify pgrst, 'reload schema';
