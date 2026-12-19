"use client";

import { useRef } from "react";
import { cn } from "@/components/ui";
import { ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import { planFloor } from "./geometry";
import { STATE_ICON, type MapRoom } from "./RoomMap";
import type { RoomLayout } from "@/lib/settings";

/* Literal class names, so Tailwind generates them. One quiet surface per room; the state shows as a
   coloured edge, an icon and a word, never as colour alone. */
const EDGE: Record<RoomStateKey, string> = {
  ready: "bg-ok-500",
  arriving: "bg-plum-500",
  occupied: "bg-info-500",
  due_out: "bg-info-500",
  needs_cleaning: "bg-warn-500",
  cleaning: "bg-warn-500",
  inspection: "bg-warn-500",
  out_of_service: "bg-ink-3",
  needs_you: "bg-bad-500",
};
const WORD: Record<RoomStateKey, string> = {
  ready: "text-ok-700",
  arriving: "text-plum-700",
  occupied: "text-info-700",
  due_out: "text-info-700",
  needs_cleaning: "text-warn-700",
  cleaning: "text-warn-700",
  inspection: "text-warn-700",
  out_of_service: "text-ink-2",
  needs_you: "text-bad-700",
};

export const floorName = (f: number) => (f === 0 ? "Ground floor" : f === 1 ? "First floor" : f === 2 ? "Second floor" : `Floor ${f}`);

/**
 * A flat floor plan: for each floor, the rooms on the back side of the corridor, the corridor, then
 * the rooms on the front side, in the order and widths saved in the layout. Rooms and floors come
 * from the room list, so a room the owner adds appears here without code changes.
 */
export function FloorPlan({ rooms, layout, floors, selectedId, onSelect, dimmed, compact, subtitle }: {
  rooms: MapRoom[];
  layout: Record<string, RoomLayout>;
  /** Floors to draw, top of the building first. */
  floors: number[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** Room ids shown faded because a filter leaves them out. */
  dimmed?: Set<number>;
  /** Phones: tiles show the number and icon only. */
  compact?: boolean;
  /** A short line under each floor name, e.g. how many rooms need someone. */
  subtitle?: (floor: number) => string | null;
}) {
  const refs = useRef(new Map<number, HTMLButtonElement>());
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const plans = floors.map((f) => planFloor(f, rooms, layout)).filter((p) => p.rooms.length);
  // Reading order for arrow keys: floor by floor, back row then front row, left to right.
  const order = plans.flatMap((p) => [...p.rooms.filter((x) => x.side === "back"), ...p.rooms.filter((x) => x.side === "front")].map((x) => x.id));
  const move = (from: number, step: number) => {
    const i = order.indexOf(from);
    const next = order[(i + step + order.length) % order.length];
    if (next != null) { refs.current.get(next)?.focus(); onSelect(next); }
  };

  return (
    <div className="space-y-4" role="group" aria-label="Floor plan">
      {plans.map((plan) => {
        const back = plan.rooms.filter((x) => x.side === "back");
        const front = plan.rooms.filter((x) => x.side === "front");
        const row = (list: typeof back) => (
          <div className="flex gap-1.5">
            {list.map((p) => {
              const r = byId.get(p.id)!;
              const st = ROOM_STATE[r.state];
              const Icon = STATE_ICON[r.state];
              const sel = selectedId === r.id;
              return (
                <button
                  key={r.id}
                  ref={(el) => { if (el) refs.current.set(r.id, el); else refs.current.delete(r.id); }}
                  onClick={() => onSelect(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(r.id, 1); }
                    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(r.id, -1); }
                  }}
                  aria-pressed={sel}
                  style={{ flexGrow: p.w, flexBasis: 0 }}
                  className={cn(
                    "press relative flex min-w-0 overflow-hidden rounded-md border bg-surface text-left transition-[border-color,box-shadow,opacity] duration-150",
                    compact ? "h-[68px]" : "h-[84px]",
                    sel ? "border-brand-600 shadow-[0_0_0_3px_var(--color-brand-100)]" : "border-line hover:border-line-2 hover:shadow-[var(--shadow-raise)]",
                    dimmed?.has(r.id) && !sel ? "opacity-35" : "",
                  )}
                >
                  <span className={cn("w-1 shrink-0", EDGE[r.state])} aria-hidden />
                  <span className={cn("flex min-w-0 flex-1 flex-col justify-between", compact ? "px-2 py-1.5" : "px-3 py-2")}>
                    <span className="flex items-center justify-between gap-1">
                      <span className={cn("font-semibold tracking-[-0.01em] text-ink tabular", compact ? "text-[1rem]" : "text-[1.125rem]")}>{r.number}</span>
                      <Icon className={cn("h-4 w-4 shrink-0", WORD[r.state])} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      {!compact && r.sub ? <span className="block truncate text-meta font-medium text-ink-2">{r.sub}</span> : null}
                      <span className={cn("block truncate font-semibold", WORD[r.state], compact ? "text-[10.5px]" : "text-xs")}>{st.short}</span>
                    </span>
                    <span className="sr-only">. {r.ariaLabel}</span>
                  </span>
                </button>
              );
            })}
          </div>
        );
        const sub = subtitle?.(plan.floor);
        return (
          <section key={plan.floor} aria-label={floorName(plan.floor)} className="rounded-lg border border-line bg-canvas/60 p-2.5 sm:p-3">
            <div className="mb-2 flex min-w-0 items-baseline justify-between gap-3 px-0.5">
              <h3 className="shrink-0 text-meta font-semibold text-ink">{floorName(plan.floor)}</h3>
              {sub ? <p className="min-w-0 truncate text-xs text-ink-3">{sub}</p> : null}
            </div>
            {back.length ? row(back) : null}
            <div className="my-1.5 flex h-6 items-center justify-center rounded-sm border border-dashed border-line-2 text-[10.5px] font-medium uppercase tracking-[0.12em] text-ink-3" aria-hidden>
              Corridor
            </div>
            {front.length ? row(front) : null}
          </section>
        );
      })}
    </div>
  );
}
