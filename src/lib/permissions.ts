/**
 * Staff permissions. The owner can do everything. Staff can do only what the owner ticks.
 * Shared by the server (enforcement) and the UI (hiding actions a user can't take).
 */
export const MODULES = {
  dashboard: { label: "Dashboard", actions: ["view"] },
  rooms: { label: "Rooms", actions: ["view", "create", "edit", "delete"] },
  cleaning: { label: "Cleaning status", actions: ["view", "edit"] },
  bookings: { label: "Bookings and guests", actions: ["view", "create", "edit", "cancel"] },
  checkin: { label: "Check-in and check-out", actions: ["edit"] },
  payments: { label: "Payments", actions: ["view", "create", "edit", "cancel"] },
  refunds: { label: "Refunds", actions: ["create"] },
  bills: { label: "Bills and invoices", actions: ["view", "create", "edit"] },
  expenses: { label: "Expenses", actions: ["view", "create", "edit", "delete"] },
  closing: { label: "Daily closing", actions: ["view", "create", "edit"] },
  reports: { label: "Reports", actions: ["view"] },
  history: { label: "Activity history", actions: ["view"] },
  staff: { label: "Staff", actions: ["view", "manage"] },
  pricing: { label: "Prices", actions: ["edit"] },
  settings: { label: "Business settings", actions: ["view", "edit"] },
} as const;

export type Module = keyof typeof MODULES;
export type Action = "view" | "create" | "edit" | "cancel" | "delete" | "manage";
export type Permissions = Partial<Record<Module, Action[]>>;

export const ACTION_LABEL: Record<Action, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  cancel: "Cancel",
  delete: "Delete",
  manage: "Manage",
};

/** What each action means for a module, where the plain word would be unclear. */
export const ACTION_HINT: Partial<Record<Module, Partial<Record<Action, string>>>> = {
  checkin: { edit: "Check guests in and out" },
  payments: { create: "Record payments", edit: "Verify UPI/bank payments", cancel: "Void wrong entries" },
  refunds: { create: "Record refunds" },
  bills: { view: "View and print", create: "Issue bills and invoices", edit: "Reissue a corrected bill" },
  closing: { create: "Close the day", edit: "Opening cash and adjustments" },
  staff: { manage: "Add staff and change permissions" },
  pricing: { edit: "Change room prices and charges" },
  rooms: { delete: "Archive rooms" },
};

/** Sensible defaults for a receptionist. The owner can change them per person. */
export const RECEPTION_PRESET: Permissions = {
  dashboard: ["view"],
  rooms: ["view"],
  cleaning: ["view", "edit"],
  bookings: ["view", "create", "edit", "cancel"],
  checkin: ["edit"],
  payments: ["view", "create", "edit"],
  bills: ["view", "create"],
  expenses: ["view", "create"],
  closing: ["view"],
  history: ["view"],
};

export const CLEANING_PRESET: Permissions = {
  dashboard: ["view"],
  rooms: ["view"],
  cleaning: ["view", "edit"],
};

/** Money side: payments, refunds, bills, expenses and the daily closing. No check-in or cleaning. */
export const ACCOUNTS_PRESET: Permissions = {
  dashboard: ["view"],
  rooms: ["view"],
  bookings: ["view"],
  payments: ["view", "create", "edit", "cancel"],
  refunds: ["create"],
  bills: ["view", "create", "edit"],
  expenses: ["view", "create", "edit"],
  closing: ["view", "create", "edit"],
  reports: ["view"],
  history: ["view"],
};

export function can(user: { role: string; permissions?: Permissions | null } | null | undefined, module: Module, action: Action): boolean {
  if (!user) return false;
  if (user.role === "owner") return true;
  const list = user.permissions?.[module] ?? [];
  return list.includes(action) || list.includes("manage");
}

/** Keeps only known modules and actions. */
export function cleanPermissions(input: unknown): Permissions {
  const out: Permissions = {};
  if (!input || typeof input !== "object") return out;
  for (const [mod, acts] of Object.entries(input as Record<string, unknown>)) {
    if (!(mod in MODULES) || !Array.isArray(acts)) continue;
    const allowed = MODULES[mod as Module].actions as readonly string[];
    const kept = [...new Set(acts.filter((a): a is Action => typeof a === "string" && allowed.includes(a)))];
    if (kept.length) out[mod as Module] = kept;
  }
  return out;
}

type PermUser = { role: string; permissions?: Permissions | null };

/** Pages a signed-in user may open. Hiding a nav link does not stop someone typing the address. The server still checks every request. */
const PAGE_RULES: { prefix: string; allowed: (u: PermUser) => boolean; what: string }[] = [
  { prefix: "/bookings/new", allowed: (u) => can(u, "bookings", "create"), what: "make bookings" },
  { prefix: "/bookings", allowed: (u) => can(u, "bookings", "view"), what: "bookings" },
  { prefix: "/payments", allowed: (u) => can(u, "payments", "view"), what: "payments and bills" },
  { prefix: "/expenses", allowed: (u) => can(u, "expenses", "view"), what: "expenses" },
  { prefix: "/history", allowed: (u) => can(u, "bookings", "view"), what: "the activity history" },
  { prefix: "/bill", allowed: (u) => can(u, "bookings", "view") && (can(u, "bills", "view") || can(u, "payments", "create")), what: "quick billing" },
  { prefix: "/owner", allowed: (u) => can(u, "reports", "view"), what: "the owner overview" },
  { prefix: "/housekeeping", allowed: (u) => can(u, "cleaning", "view"), what: "housekeeping" },
  { prefix: "/reports", allowed: (u) => can(u, "reports", "view") || can(u, "closing", "view"), what: "reports" },
];

export function pageBlockedFor(user: PermUser | null, path: string): string | null {
  if (!user) return null;
  const rule = PAGE_RULES.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
  return rule && !rule.allowed(user) ? rule.what : null;
}

