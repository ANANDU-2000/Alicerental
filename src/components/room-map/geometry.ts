import type { LayoutSettings, RoomLayout } from "@/lib/settings";

/** Isometric (2:1) projection. Plan units: a standard room is 4 wide and 5 deep, the corridor 2 deep. */
export const UNIT = 16;
const C = 0.866;
export const ROOM_DEPTH = 5;
export const CORRIDOR = 2;
export const WALL = 0.9;

export interface Pt { x: number; y: number }
export const iso = (ox: number, oy: number, x: number, y: number, z = 0): Pt => ({
  x: ox + (x - y) * C * UNIT,
  y: oy + (x + y) * 0.5 * UNIT - z * UNIT,
});
export const poly = (ox: number, oy: number, pts: [number, number, number][]) =>
  pts.map(([x, y, z]) => { const p = iso(ox, oy, x, y, z); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(" ");

export interface PlacedRoom { id: number; x0: number; y0: number; w: number; side: "back" | "front"; bed: RoomLayout["bed"] }
export interface FloorPlan { floor: number; length: number; depth: number; rooms: PlacedRoom[] }

/** Rooms with no saved position go in number order: one row along the corridor, or two rows when more than 4. */
export function defaultLayout(rooms: { id: number; floor: number }[]): Record<string, RoomLayout> {
  const out: Record<string, RoomLayout> = {};
  for (const floor of [0, 1]) {
    const list = rooms.filter((r) => r.floor === floor);
    const backCount = list.length <= 4 ? list.length : Math.ceil(list.length / 2);
    list.forEach((r, i) => { out[r.id] = { order: i < backCount ? i : i - backCount, side: i < backCount ? "back" : "front", size: 1, bed: "double" }; });
  }
  return out;
}

export function effectiveLayout(rooms: { id: number; floor: number }[], saved: LayoutSettings | undefined) {
  const auto = defaultLayout(rooms);
  const out: Record<string, RoomLayout> = {};
  for (const r of rooms) out[r.id] = saved?.rooms?.[r.id] ?? auto[r.id]!;
  return out;
}

export function planFloor(floor: number, rooms: { id: number; floor: number }[], layout: Record<string, RoomLayout>): FloorPlan {
  const list = rooms.filter((r) => r.floor === floor);
  const place = (side: "back" | "front") => {
    let x = 0;
    return list
      .filter((r) => layout[r.id]!.side === side)
      .sort((a, b) => layout[a.id]!.order - layout[b.id]!.order || a.id - b.id)
      .map((r) => {
        const l = layout[r.id]!;
        const w = l.size === 2 ? 6 : 4;
        const p: PlacedRoom = { id: r.id, x0: x, y0: side === "back" ? 0 : ROOM_DEPTH + CORRIDOR, w, side, bed: l.bed };
        x += w;
        return p;
      });
  };
  const back = place("back"), front = place("front");
  const length = Math.max(4, ...[...back, ...front].map((p) => p.x0 + p.w));
  const depth = front.length ? ROOM_DEPTH * 2 + CORRIDOR : ROOM_DEPTH + CORRIDOR;
  return { floor, length, depth, rooms: [...back, ...front] };
}

/** Screen box of a floor drawn with its origin at 0,0, including walls and tags above. */
export function floorBox(f: FloorPlan) {
  return { minX: -f.depth * C * UNIT, maxX: f.length * C * UNIT, minY: -3.2 * UNIT, maxY: (f.length + f.depth) * 0.5 * UNIT };
}
