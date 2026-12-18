"use client";

import { useEffect, useMemo, useState } from "react";
import { useApi } from "@/lib/client/api";
import { roomState, ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import type { RoomView } from "@/app/api/rooms/route";
import type { Settings } from "@/lib/settings";
import { effectiveLayout } from "./geometry";
import type { MapRoom } from "./RoomMap";

/** Rooms with their state, map labels and layout, shared by Today and Rooms. */
export function useRoomMap(enabled = true) {
  const q = useApi<{ today: string; rooms: RoomView[] }>(enabled ? "/api/rooms" : null);
  const settings = useApi<Settings>(enabled ? "/api/settings" : null);
  const today = q.data?.today ?? "";
  const rooms = useMemo(() => (q.data?.rooms ?? []).filter((r) => !r.archived), [q.data]);
  const states = useMemo(() => new Map<number, RoomStateKey>(rooms.map((r) => [r.id, roomState(r, today)])), [rooms, today]);
  const layout = useMemo(() => effectiveLayout(rooms, settings.data?.layout), [rooms, settings.data?.layout]);
  const mapRooms: MapRoom[] = useMemo(() => rooms.map((r) => {
    const k = states.get(r.id)!;
    return { id: r.id, number: r.number, floor: r.floor, state: k, ariaLabel: `Room ${r.number}, ${ROOM_STATE[k].short}, ${r.floor === 0 ? "ground" : "first"} floor${ROOM_STATE[k].label !== ROOM_STATE[k].short ? `, ${ROOM_STATE[k].label}` : ""}${r.occupant ? `, ${r.occupant.guest_name}` : ""}` };
  }), [rooms, states]);
  return { q, settings, today, rooms, states, layout, mapRooms };
}

/** True on desktop widths; Today and Rooms share this breakpoint. */
export function useWide(query = "(min-width: 1024px)") {
  const [match, setMatch] = useState(true);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}
