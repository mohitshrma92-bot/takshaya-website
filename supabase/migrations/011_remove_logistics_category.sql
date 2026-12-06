-- Script 11: remove "Logistics & support" as a category
--
-- The category list is now seven. Anything already filed under logistics is kept:
--   buyers/suppliers: the logistics tag is removed from their category list
--   requirements, listings, requests: moved to "Manufacturing services"
-- Safe to run more than once. Run after 007, 009 and 010.

-- 1. Move existing rows.
update public.parties set categories = array_remove(categories, 'logistics_support')
 where 'logistics_support' = any(categories);
update public.requirements set category = 'manufacturing_services' where category = 'logistics_support';
update public.tools        set category = 'manufacturing_services' where category = 'logistics_support';
update public.rfqs         set category = 'manufacturing_services' where category = 'logistics_support';

-- 2. Replace the checks (looked up by what they contain, so names do not matter).
do $$
declare r record;
begin
  for r in
    select conrelid::regclass as tbl, conname
      from pg_constraint
     where contype = 'c'
       and conrelid in ('public.parties'::regclass, 'public.requirements'::regclass,
                        'public.tools'::regclass, 'public.rfqs'::regclass)
       and pg_get_constraintdef(oid) like '%logistics_support%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.parties drop constraint if exists parties_categories_check;
alter table public.parties add constraint parties_categories_check check (categories <@ array[
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing']::text[]);

alter table public.requirements drop constraint if exists requirements_category_check;
alter table public.requirements add constraint requirements_category_check check (category in (
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing'));

alter table public.tools drop constraint if exists tools_category_check;
alter table public.tools add constraint tools_category_check check (category in (
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing'));

alter table public.rfqs drop constraint if exists rfqs_category_check;
alter table public.rfqs add constraint rfqs_category_check check (category in (
  'moulds_dies', 'mould_components', 'industrial_spares', 'manufacturing_services',
  'raw_materials', 'machinery_equipment', 'inspection_testing'));

notify pgrst, 'reload schema';
