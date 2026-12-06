/* Labels for the Takshaya team's operations screens. */

export { CATEGORIES, categoryLabel } from "./categories";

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

export const SHIPMENT_STATUSES = {
  PLANNED: "Planned",
  BOOKED: "Booked",
  IN_TRANSIT: "In transit",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

/* The most Takshaya may add to the transport cost when charging the buyer (also enforced in the database). */
export const MAX_FREIGHT_MARGIN = 5;
