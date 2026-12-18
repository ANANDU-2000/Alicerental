/**
 * One state per room for the map, the room list and the Needs-you queue.
 * Built only from data the app already stores: room status, cleaning status and today's bookings.
 */
export type RoomStateKey =
  | "ready" | "arriving" | "occupied" | "due_out"
  | "needs_cleaning" | "cleaning" | "inspection" | "out_of_service" | "needs_you";

export interface RoomStateInput {
  status: "active" | "maintenance";
  archived?: boolean;
  cleaning_status: "ready" | "needs_cleaning" | "in_progress" | "inspection";
  occupant: { status: string; check_in?: string; check_out: string } | null;
}

export const ROOM_STATE: Record<RoomStateKey, { label: string; short: string; order: number }> = {
  needs_you: { label: "Needs you now", short: "Needs you", order: 0 },
  due_out: { label: "Due out today", short: "Due out", order: 1 },
  arriving: { label: "Arriving today", short: "Arriving", order: 2 },
  needs_cleaning: { label: "Needs cleaning", short: "To clean", order: 3 },
  cleaning: { label: "Cleaning", short: "Cleaning", order: 4 },
  inspection: { label: "Inspection", short: "Inspect", order: 5 },
  occupied: { label: "Occupied", short: "Occupied", order: 6 },
  ready: { label: "Ready", short: "Ready", order: 7 },
  out_of_service: { label: "Out of service", short: "Closed", order: 8 },
};

export function roomState(r: RoomStateInput, today: string): RoomStateKey {
  if (r.archived || r.status === "maintenance") return "out_of_service";
  const occ = r.occupant;
  if (occ?.status === "checked_in") return occ.check_out <= today ? "due_out" : "occupied";
  if (occ) return r.cleaning_status === "ready" ? "arriving" : "needs_you";
  if (r.cleaning_status === "needs_cleaning") return "needs_cleaning";
  if (r.cleaning_status === "in_progress") return "cleaning";
  if (r.cleaning_status === "inspection") return "inspection";
  return "ready";
}

/** True for states someone should act on today. */
export function needsAction(k: RoomStateKey) {
  return k === "needs_you" || k === "due_out" || k === "arriving" || k === "needs_cleaning";
}
