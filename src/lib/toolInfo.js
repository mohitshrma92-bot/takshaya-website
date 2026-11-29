/* Shared labels for tool listings. */

export const TOOL_TYPES = [
  { value: "injection_mould", label: "Injection mould" },
  { value: "blow_mould", label: "Blow mould" },
  { value: "press_tool", label: "Press tool" },
  { value: "die_casting_tool", label: "Die-casting tool" },
  { value: "jig", label: "Jig" },
  { value: "fixture", label: "Fixture" },
  { value: "other", label: "Other" },
];

export const toolTypeLabel = (value) =>
  TOOL_TYPES.find((t) => t.value === value)?.label || value || "";

export const TOOL_STATUS_LABELS = {
  DRAFT: "Draft",
  PENDING_REVIEW: "Awaiting review",
  AVAILABLE: "Live",
  RESERVED: "Reserved",
  IN_USE: "In use",
  IN_INSPECTION: "In inspection",
  MAINTENANCE: "Maintenance",
  REJECTED: "Not approved",
  RETIRED: "Retired",
};

export const CONDITION_GRADES = [
  { value: "A", label: "A - like new, no repair needed" },
  { value: "B", label: "B - good, minor wear" },
  { value: "C", label: "C - needs repair before use" },
];

/* Optional technical details shown to buyers. */
export const SPEC_FIELDS = [
  { key: "cavities", label: "Number of cavities" },
  { key: "material", label: "Tool steel / material" },
  { key: "size", label: "Size (L x W x H, mm)" },
  { key: "weight", label: "Weight (kg)" },
  { key: "machine", label: "Machine needed (e.g. 150 T)" },
];

export const INDIAN_STATES = [
  "Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka",
  "Kerala", "Madhya Pradesh", "Maharashtra", "Odisha", "Punjab",
  "Rajasthan", "Tamil Nadu", "Telangana", "Uttar Pradesh", "Uttarakhand",
  "West Bengal", "Other",
];
