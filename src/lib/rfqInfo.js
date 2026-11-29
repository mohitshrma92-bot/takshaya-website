export const RFQ_STATUS_LABELS = {
  OPEN: "Open",
  QUOTED: "Quotes received",
  AWARDED: "Order placed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export const QUOTE_STATUS_LABELS = {
  SUBMITTED: "Sent",
  ACCEPTED: "Accepted",
  REJECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
};

export const rupees = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value));

export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN") : "";
