/* The seven categories, each with its sub-categories. Used for listings, requests, the marketplace,
   the homepage and the team's CRM. The database holds the same list (script 17) and rejects anything else. */

export const CATEGORIES = [
  {
    value: "moulds_dies", label: "Moulds & Dies",
    blurb: "Injection, blow, compression, die-casting moulds and press tools",
    subs: [
      { value: "injection_moulds", label: "Injection moulds" },
      { value: "blow_moulds", label: "Blow moulds" },
      { value: "compression_moulds", label: "Compression moulds" },
      { value: "press_tools_dies", label: "Press tools and stamping dies" },
      { value: "die_casting_moulds", label: "Die-casting moulds" },
      { value: "used_refurbished", label: "Used and refurbished moulds" },
    ],
  },
  {
    value: "mould_components", label: "Mould Components & Accessories",
    blurb: "Ejector pins, guide pillars, hot runners, mould bases and standard parts",
    subs: [
      { value: "ejector_pins_sleeves", label: "Ejector pins and sleeves" },
      { value: "guide_pillars_bushes", label: "Guide pillars and bushes" },
      { value: "hot_runner_systems", label: "Hot runner systems" },
      { value: "mould_bases_plates", label: "Mould bases and plates" },
      { value: "cooling_connectors", label: "Cooling connectors and fittings" },
      { value: "springs_inserts_standard", label: "Springs, inserts and standard parts" },
    ],
  },
  {
    value: "industrial_spares", label: "Industrial Spares & Consumables",
    blurb: "Bearings, motors, hydraulics, electricals, cutting tools and fasteners",
    subs: [
      { value: "bearings_belts", label: "Bearings and belts" },
      { value: "motors_gearboxes", label: "Motors and gearboxes" },
      { value: "hydraulic_pneumatic", label: "Hydraulic and pneumatic components" },
      { value: "electrical_components", label: "Electrical components" },
      { value: "cutting_tools_inserts", label: "Cutting tools and inserts" },
      { value: "fasteners_consumables", label: "Fasteners and industrial consumables" },
    ],
  },
  {
    value: "manufacturing_services", label: "Manufacturing Services & Job Work",
    blurb: "CNC and VMC machining, EDM, tool room, fabrication and job work",
    subs: [
      { value: "cnc_vmc_machining", label: "CNC and VMC machining" },
      { value: "edm_wirecut", label: "EDM and wire-cut services" },
      { value: "tool_room_services", label: "Tool room services" },
      { value: "fabrication_welding", label: "Fabrication and welding" },
      { value: "injection_moulding_job_work", label: "Injection moulding job work" },
      { value: "surface_treatment", label: "Surface treatment and finishing" },
      { value: "reverse_engineering_prototyping", label: "Reverse engineering and prototyping" },
    ],
  },
  {
    value: "raw_materials", label: "Industrial Raw Materials",
    blurb: "Tool steel, stainless, engineering plastics, polymers, rubber and sheets",
    subs: [
      { value: "tool_alloy_steel", label: "Tool steel and alloy steel" },
      { value: "stainless_aluminium", label: "Stainless steel and aluminium" },
      { value: "engineering_plastics", label: "Engineering plastics" },
      { value: "polymer_granules_resins", label: "Polymer granules and resins" },
      { value: "rubber_elastomers", label: "Rubber and elastomers" },
      { value: "sheets_rods_plates", label: "Industrial sheets, rods and plates" },
    ],
  },
  {
    value: "machinery_equipment", label: "Machinery & Equipment",
    blurb: "CNC, injection moulding, press and EDM machines, compressors and auxiliaries",
    subs: [
      { value: "cnc_vmc_machines", label: "CNC and VMC machines" },
      { value: "injection_moulding_machines", label: "Injection moulding machines" },
      { value: "press_machines", label: "Press machines" },
      { value: "edm_machines", label: "EDM machines" },
      { value: "compressors_chillers", label: "Compressors and chillers" },
      { value: "auxiliary_equipment", label: "Auxiliary manufacturing equipment" },
      { value: "new_preowned", label: "New and pre-owned machinery" },
    ],
  },
  {
    value: "inspection_testing", label: "Inspection, Testing & Quality Services",
    blurb: "CMM and dimensional inspection, material testing, calibration and audits",
    subs: [
      { value: "cmm_inspection", label: "CMM inspection" },
      { value: "tool_mould_inspection", label: "Tool and mould inspection" },
      { value: "material_testing", label: "Material testing" },
      { value: "dimensional_inspection", label: "Dimensional inspection" },
      { value: "calibration", label: "Calibration services" },
      { value: "quality_audits", label: "Quality audits" },
      { value: "third_party_inspection", label: "Third-party inspection" },
    ],
  },
];

export const categoryLabel = (v) => CATEGORIES.find((c) => c.value === v)?.label || v || "";

export const subcategoriesOf = (category) => CATEGORIES.find((c) => c.value === category)?.subs ?? [];

export const subcategoryLabel = (category, sub) =>
  subcategoriesOf(category).find((s) => s.value === sub)?.label || "";

/* Categories where shots, mould type and mould specifications make sense. */
export const TOOLING = ["moulds_dies", "mould_components"];
export const isTooling = (v) => TOOLING.includes(v);
