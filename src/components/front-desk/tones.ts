import type { RoomStateKey } from "@/lib/room-state";

/**
 * One colour story for rooms everywhere: free green, arriving purple, in house blue,
 * to clean amber, needs you red, closed grey. Tiles use the soft fill; text carries the meaning.
 */
export const ROOM_TONE: Record<RoomStateKey, { tile: string; text: string; dot: string; word: string }> = {
  ready: { tile: "bg-ok-50", text: "text-ok-700", dot: "bg-ok-500", word: "Free" },
  arriving: { tile: "bg-plum-50", text: "text-plum-700", dot: "bg-plum-500", word: "Arriving" },
  occupied: { tile: "bg-info-50", text: "text-info-700", dot: "bg-info-500", word: "In house" },
  due_out: { tile: "bg-info-50", text: "text-info-700", dot: "bg-info-500", word: "Leaving today" },
  needs_cleaning: { tile: "bg-warn-50", text: "text-warn-700", dot: "bg-warn-500", word: "To clean" },
  cleaning: { tile: "bg-warn-50", text: "text-warn-700", dot: "bg-warn-500", word: "Cleaning" },
  inspection: { tile: "bg-warn-50", text: "text-warn-700", dot: "bg-warn-500", word: "To check" },
  out_of_service: { tile: "bg-sunken", text: "text-ink-2", dot: "bg-ink-3", word: "Closed" },
  needs_you: { tile: "bg-bad-50", text: "text-bad-700", dot: "bg-bad-500", word: "Not clean yet" },
};

export const LEGEND: { key: RoomStateKey; word: string }[] = [
  { key: "ready", word: "Free" },
  { key: "arriving", word: "Arriving" },
  { key: "occupied", word: "In house" },
  { key: "needs_cleaning", word: "To clean" },
];
