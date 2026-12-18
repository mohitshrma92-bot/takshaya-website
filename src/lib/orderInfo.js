export const ORDER_STATUS_LABELS = {
  PLACED: "Placed",
  CONFIRMED: "Confirmed",
  IN_PROJECT: "Project running",
  COMPLETED: "Project complete",
  RETURN_PENDING: "Returning",
  INSPECTED: "Return inspected",
  CLOSED: "Closed",
  DISPUTED: "Under review",
  CANCELLED: "Cancelled",
};

/* Sales and leases use different steps. A sale is confirmed, delivered and closed. */
export const orderStatusLabel = (status, dealType) =>
  dealType === "sale" && status === "COMPLETED" ? "Delivered" : ORDER_STATUS_LABELS[status] ?? status;

export const DEAL_LABELS = { sale: "For sale", lease: "For lease" };

export const ORDER_DONE = ["CLOSED", "CANCELLED"];

export const MILESTONE_LABELS = {
  order_advance: "Advance at order",
  project_completion: "At project completion",
  final_settlement: "Final settlement",
  security_deposit: "Security deposit (refundable)",
};

export const PAYMENT_STATUS_LABELS = {
  pending: "Pending",
  received: "Payment received",
  released: "Settled to seller",
  refunded: "Refunded",
  failed: "Failed",
};

/* Checks made when a tool is handed over and when it comes back. */
export const INSPECTION_CHECKS = [
  { key: "surface", label: "Cavity and core surfaces clean, no damage" },
  { key: "cooling", label: "Cooling / water lines clear" },
  { key: "ejection", label: "Ejectors, slides and moving parts working" },
  { key: "parting", label: "Parting line and shut-off faces undamaged" },
  { key: "no_rust", label: "No rust, cracks or weld repairs" },
  { key: "accessories", label: "Accessories and documents included" },
];

/* A < B < C, so a later letter is worse. */
export const gradeLabel = (g) =>
  ({ A: "A - like new", B: "B - good, minor wear", C: "C - needs repair" }[g] || g || "-");
