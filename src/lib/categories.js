/* The eight categories shown on the website. Used for listings, the marketplace and the team's CRM. */

export const CATEGORIES = [
  { value: "moulds_dies", label: "Moulds & dies", blurb: "Injection moulds, press tools and dies" },
  { value: "mould_components", label: "Mould components", blurb: "Ejector pins, guide pillars, bushes, inserts" },
  { value: "industrial_spares", label: "Industrial spares", blurb: "Bearings, motors, sensors, hydraulics" },
  { value: "manufacturing_services", label: "Manufacturing services", blurb: "CNC, VMC, EDM, fabrication, job work" },
  { value: "raw_materials", label: "Raw materials", blurb: "Polymers, tool steel, metals" },
  { value: "machinery_equipment", label: "Machinery & equipment", blurb: "New and pre-owned production equipment" },
  { value: "inspection_testing", label: "Inspection & testing", blurb: "Quality checks, tooling inspection, measurement" },
  { value: "logistics_support", label: "Logistics & support", blurb: "Industrial transport, installation, maintenance" },
];

export const categoryLabel = (v) => CATEGORIES.find((c) => c.value === v)?.label || v || "";

/* Categories where shots, mould type and mould specifications make sense. */
export const TOOLING = ["moulds_dies", "mould_components"];
export const isTooling = (v) => TOOLING.includes(v);
