/* Labels for the Takshaya team's operations screens. */

export const CATEGORIES = [
  { value: "moulds_dies", label: "Moulds & dies" },
  { value: "mould_components", label: "Mould components" },
  { value: "industrial_spares", label: "Industrial spares" },
  { value: "manufacturing_services", label: "Manufacturing services" },
  { value: "raw_materials", label: "Raw materials" },
  { value: "machinery_equipment", label: "Machinery & equipment" },
  { value: "inspection_testing", label: "Inspection & testing" },
  { value: "logistics_support", label: "Logistics & support" },
];

export const categoryLabel = (v) => CATEGORIES.find((c) => c.value === v)?.label || v;

export const PARTY_KINDS = [
  { value: "buyer", label: "Buyer" },
  { value: "supplier", label: "Supplier" },
  { value: "both", label: "Buyer and supplier" },
  { value: "service_partner", label: "Service partner" },
];
export const partyKindLabel = (v) => PARTY_KINDS.find((k) => k.value === v)?.label || v;

export const PARTY_STATUSES = {
  PROSPECT: "Prospect",
  CONTACTED: "Contacted",
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export const VERIFICATION = {
  unverified: "Not verified",
  self_declared: "Self-declared",
  verified: "Verified",
};

export const REQ_STATUSES = {
  NEW: "New",
  CLARIFYING: "Clarifying",
  SOURCING: "Sourcing",
  QUOTED: "Quotes in",
  PRESENTED: "Presented to buyer",
  ORDERED: "Ordered",
  LOST: "Lost",
  CANCELLED: "Cancelled",
};
export const REQ_OPEN = ["NEW", "CLARIFYING", "SOURCING", "QUOTED", "PRESENTED"];

export const QUOTE_STATUSES = {
  REQUESTED: "Requested",
  RECEIVED: "Received",
  SHORTLISTED: "Shortlisted",
  SELECTED: "Selected",
  REJECTED: "Not selected",
  NO_RESPONSE: "No response",
};

export const MORDER_STATUSES = {
  CONFIRMED: "Confirmed",
  IN_PROGRESS: "In progress",
  DISPATCHED: "Dispatched",
  DELIVERED: "Delivered",
  ACCEPTED: "Accepted by buyer",
  CLOSED: "Closed",
  DISPUTED: "Disputed",
  CANCELLED: "Cancelled",
};

/* Empty text boxes are saved as "no value". */
export const clean = (v) => {
  if (typeof v !== "string") return v;
  const t = v.trim();
  return t === "" ? null : t;
};

export const num = (v) => (v === "" || v == null ? null : Number(v));
