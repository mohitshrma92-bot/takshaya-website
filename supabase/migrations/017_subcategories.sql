-- Script 17: sub-categories
--
-- Each of the seven categories has a list of sub-categories (for example Moulds & Dies has
-- injection moulds, blow moulds, press tools...). A listing or a request can carry one. The
-- database holds the list and rejects a sub-category that does not belong to the category.
-- A live listing whose sub-category is changed goes back for review, like a category change.
-- Run after 009 and 010. Safe to run more than once.

create table if not exists public.category_subcategories (
  category text not null,
  slug     text not null,
  label    text not null,
  sort     int  not null default 0,
  primary key (category, slug)
);

insert into public.category_subcategories (category, slug, label, sort) values
  ('moulds_dies', 'injection_moulds', 'Injection moulds', 1),
  ('moulds_dies', 'blow_moulds', 'Blow moulds', 2),
  ('moulds_dies', 'compression_moulds', 'Compression moulds', 3),
  ('moulds_dies', 'press_tools_dies', 'Press tools and stamping dies', 4),
  ('moulds_dies', 'die_casting_moulds', 'Die-casting moulds', 5),
  ('moulds_dies', 'used_refurbished', 'Used and refurbished moulds', 6),
  ('mould_components', 'ejector_pins_sleeves', 'Ejector pins and sleeves', 1),
  ('mould_components', 'guide_pillars_bushes', 'Guide pillars and bushes', 2),
  ('mould_components', 'hot_runner_systems', 'Hot runner systems', 3),
  ('mould_components', 'mould_bases_plates', 'Mould bases and plates', 4),
  ('mould_components', 'cooling_connectors', 'Cooling connectors and fittings', 5),
  ('mould_components', 'springs_inserts_standard', 'Springs, inserts and standard parts', 6),
  ('industrial_spares', 'bearings_belts', 'Bearings and belts', 1),
  ('industrial_spares', 'motors_gearboxes', 'Motors and gearboxes', 2),
  ('industrial_spares', 'hydraulic_pneumatic', 'Hydraulic and pneumatic components', 3),
  ('industrial_spares', 'electrical_components', 'Electrical components', 4),
  ('industrial_spares', 'cutting_tools_inserts', 'Cutting tools and inserts', 5),
  ('industrial_spares', 'fasteners_consumables', 'Fasteners and industrial consumables', 6),
  ('manufacturing_services', 'cnc_vmc_machining', 'CNC and VMC machining', 1),
  ('manufacturing_services', 'edm_wirecut', 'EDM and wire-cut services', 2),
  ('manufacturing_services', 'tool_room_services', 'Tool room services', 3),
  ('manufacturing_services', 'fabrication_welding', 'Fabrication and welding', 4),
  ('manufacturing_services', 'injection_moulding_job_work', 'Injection moulding job work', 5),
  ('manufacturing_services', 'surface_treatment', 'Surface treatment and finishing', 6),
  ('manufacturing_services', 'reverse_engineering_prototyping', 'Reverse engineering and prototyping', 7),
  ('raw_materials', 'tool_alloy_steel', 'Tool steel and alloy steel', 1),
  ('raw_materials', 'stainless_aluminium', 'Stainless steel and aluminium', 2),
  ('raw_materials', 'engineering_plastics', 'Engineering plastics', 3),
  ('raw_materials', 'polymer_granules_resins', 'Polymer granules and resins', 4),
  ('raw_materials', 'rubber_elastomers', 'Rubber and elastomers', 5),
  ('raw_materials', 'sheets_rods_plates', 'Industrial sheets, rods and plates', 6),
  ('machinery_equipment', 'cnc_vmc_machines', 'CNC and VMC machines', 1),
  ('machinery_equipment', 'injection_moulding_machines', 'Injection moulding machines', 2),
  ('machinery_equipment', 'press_machines', 'Press machines', 3),
  ('machinery_equipment', 'edm_machines', 'EDM machines', 4),
  ('machinery_equipment', 'compressors_chillers', 'Compressors and chillers', 5),
  ('machinery_equipment', 'auxiliary_equipment', 'Auxiliary manufacturing equipment', 6),
  ('machinery_equipment', 'new_preowned', 'New and pre-owned machinery', 7),
  ('inspection_testing', 'cmm_inspection', 'CMM inspection', 1),
  ('inspection_testing', 'tool_mould_inspection', 'Tool and mould inspection', 2),
  ('inspection_testing', 'material_testing', 'Material testing', 3),
  ('inspection_testing', 'dimensional_inspection', 'Dimensional inspection', 4),
  ('inspection_testing', 'calibration', 'Calibration services', 5),
  ('inspection_testing', 'quality_audits', 'Quality audits', 6),
  ('inspection_testing', 'third_party_inspection', 'Third-party inspection', 7)
on conflict (category, slug) do update set label = excluded.label, sort = excluded.sort;

alter table public.category_subcategories enable row level security;
drop policy if exists "subcategories: members read" on public.category_subcategories;
create policy "subcategories: members read" on public.category_subcategories for select to authenticated using (true);
revoke all on public.category_subcategories from anon, authenticated;
grant select on public.category_subcategories to authenticated;

alter table public.tools add column if not exists subcategory text;
alter table public.rfqs  add column if not exists subcategory text;

alter table public.tools drop constraint if exists tools_subcategory_fk;
alter table public.tools add constraint tools_subcategory_fk
  foreign key (category, subcategory) references public.category_subcategories (category, slug);

alter table public.rfqs drop constraint if exists rfqs_subcategory_fk;
alter table public.rfqs add constraint rfqs_subcategory_fk
  foreign key (category, subcategory) references public.category_subcategories (category, slug);

-- A change of category or sub-category on a live listing sends it back for review.
create or replace function public.tools_category_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.category is distinct from old.category or new.subcategory is distinct from old.subcategory then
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

-- Buyers browse this view; the new column goes on the end so existing grants stay.
drop view if exists public.marketplace_tools;
create view public.marketplace_tools with (security_invoker = false) as
  select t.id, t.tool_code, t.tool_type, t.title, t.description, t.industry,
         t.specs, t.city, t.state, t.condition_grade, t.total_shots, t.photos,
         t.created_at, t.category, t.subcategory
  from public.tools t
  join public.verification_applications oa
    on oa.user_id = t.owner_id and oa.status = 'APPROVED'
  where t.status = 'AVAILABLE'
    and public.is_approved();

-- What sellers see.
drop view if exists public.rfq_inbox;
create view public.rfq_inbox with (security_invoker = false) as
  select r.id, r.rfq_no, r.title, r.requirement, r.industry, r.tool_type,
         r.quantity, r.annual_volume, r.preferred_state, r.needed_by,
         r.drawing_path, r.target_tool_id, r.status, r.created_at,
         exists (select 1 from public.quotes q
                 where q.rfq_id = r.id and q.seller_id = auth.uid()) as i_quoted,
         r.category, r.subcategory
  from public.rfqs r
  join public.verification_applications ba
    on ba.user_id = r.buyer_id and ba.status = 'APPROVED'
  where public.is_approved()
    and r.buyer_id <> auth.uid()
    and r.status in ('OPEN', 'QUOTED')
    and (r.target_tool_id is null
         or exists (select 1 from public.tools t
                    where t.id = r.target_tool_id and t.owner_id = auth.uid()));

-- dropping a view removes its permissions, so set them again
revoke all on public.marketplace_tools, public.rfq_inbox from public, anon, authenticated;
grant select on public.marketplace_tools, public.rfq_inbox to authenticated;

notify pgrst, 'reload schema';
