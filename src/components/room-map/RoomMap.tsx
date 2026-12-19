"use client";

import { useRef } from "react";
import { cn } from "@/components/ui";
import { ICONS } from "@/lib/icons";
import { ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import { iso, poly, planFloor, floorBox, WALL, UNIT, type PlacedRoom, type FloorPlan } from "./geometry";
import type { RoomLayout } from "@/lib/settings";

export interface MapRoom { id: number; number: string; floor: number; state: RoomStateKey; ariaLabel: string; /** Guest or next arrival, shown on the floor plan. */ sub?: string | null }

/* Literal class names, so Tailwind generates them. Status tints are pale; the tag carries the word and icon. */
const FLOOR_FILL: Record<RoomStateKey, string> = {
  ready: "fill-ok-50",
  arriving: "fill-plum-50",
  occupied: "fill-info-50",
  due_out: "fill-info-50",
  needs_cleaning: "fill-warn-50",
  cleaning: "fill-warn-50",
  inspection: "fill-warn-50",
  out_of_service: "fill-sunken",
  needs_you: "fill-bad-50",
};
const TAG: Record<RoomStateKey, string> = {
  ready: "fill-ok-50 stroke-ok-200 text-ok-700",
  arriving: "fill-plum-50 stroke-plum-100 text-plum-700",
  occupied: "fill-info-50 stroke-info-200 text-info-700",
  due_out: "fill-info-50 stroke-info-500 text-info-700",
  needs_cleaning: "fill-warn-50 stroke-warn-200 text-warn-700",
  cleaning: "fill-warn-50 stroke-warn-200 text-warn-700",
  inspection: "fill-warn-50 stroke-warn-500 text-warn-700",
  out_of_service: "fill-sunken stroke-line-2 text-ink-2",
  needs_you: "fill-bad-600 stroke-bad-600 text-white",
};
export const STATE_ICON: Record<RoomStateKey, typeof ICONS.ready> = {
  ready: ICONS.ready, arriving: ICONS.arriving, occupied: ICONS.occupied, due_out: ICONS.dueOut,
  needs_cleaning: ICONS.needsCleaning, cleaning: ICONS.cleaning, inspection: ICONS.inspection,
  out_of_service: ICONS.outOfService, needs_you: ICONS.needsYouNow,
};

const FLOOR_NAME = ["Ground floor", "First floor"];

export function RoomMap({ rooms, layout, floors, selectedId, onSelect, dimmed, compact }: {
  rooms: MapRoom[];
  layout: Record<string, RoomLayout>;
  /** Floors to draw, top of the picture first. */
  floors: number[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** Room ids drawn faded because a filter leaves them out. */
  dimmed?: Set<number>;
  /** Phones: tags show the number and icon only. */
  compact?: boolean;
}) {
  const refs = useRef(new Map<number, SVGGElement>());
  const plans = floors.map((f) => planFloor(f, rooms, layout)).filter((p) => p.rooms.length);
  const GAP = 1.5 * UNIT;
  const LABEL = compact ? 0 : 112;
  // Stack floors: each floor's origin is shifted so the boxes line up on the left and sit one above the other.
  let y = 0;
  const minX = Math.min(...plans.map((p) => floorBox(p).minX));
  const placed = plans.map((p) => {
    const b = floorBox(p);
    const oy = y - b.minY;
    y = oy + b.maxY + GAP;
    return { plan: p, ox: LABEL - minX, oy };
  });
  const width = LABEL - minX + Math.max(...plans.map((p) => floorBox(p).maxX), 0) + 16;
  const height = Math.max(y - GAP + 8, 60);
  const order = placed.flatMap(({ plan }) => plan.rooms.map((r) => r.id));
  const byId = new Map(rooms.map((r) => [r.id, r]));

  const move = (id: number, delta: number) => {
    const i = order.indexOf(id);
    const next = order.at((i + delta + order.length) % order.length);
    if (next != null) { refs.current.get(next)?.focus(); onSelect(next); }
  };

  if (!plans.length) return <p className="py-10 text-center text-meta text-ink-3">No rooms on this floor yet.</p>;

  return (
    <svg viewBox={`0 0 ${width.toFixed(0)} ${height.toFixed(0)}`} className="mx-auto block h-auto w-full select-none" style={{ maxWidth: `${Math.round(width * (compact ? 1.25 : 1.35))}px` }} role="group" aria-label="Room map">
      <defs>
        <pattern id="ah-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" className="stroke-line-2" strokeWidth="2" />
        </pattern>
      </defs>
      {placed.map(({ plan, ox, oy }) => (
        <g key={plan.floor}>
          <Plate plan={plan} ox={ox} oy={oy} />
          {!compact ? (
            <text x={iso(ox, oy, 0, plan.depth).x - 10} y={iso(ox, oy, 0, plan.depth - 1).y} textAnchor="end" className="fill-ink-3 text-[11px] font-semibold uppercase tracking-[0.08em]" stroke="none">
              {FLOOR_NAME[plan.floor]}
            </text>
          ) : null}
          {plan.rooms.map((p) => {
            const r = byId.get(p.id)!;
            return <Block key={p.id} p={p} ox={ox} oy={oy} state={r.state} selected={selectedId === p.id} dim={!!dimmed?.has(p.id)} />;
          })}
          {plan.rooms.map((p) => {
            const r = byId.get(p.id)!;
            return (
              <Tag
                key={p.id}
                p={p} ox={ox} oy={oy} room={r} compact={compact}
                selected={selectedId === p.id} dim={!!dimmed?.has(p.id)}
                refCb={(el) => { if (el) refs.current.set(p.id, el); else refs.current.delete(p.id); }}
                onSelect={() => onSelect(p.id)}
                onMove={(d) => move(p.id, d)}
              />
            );
          })}
        </g>
      ))}
    </svg>
  );
}

function Plate({ plan, ox, oy }: { plan: FloorPlan; ox: number; oy: number }) {
  return <polygon points={poly(ox, oy, [[0, 0, 0], [plan.length, 0, 0], [plan.length, plan.depth, 0], [0, plan.depth, 0]])} className="fill-raised stroke-line-2" strokeWidth="1" />;
}

function Block({ p, ox, oy, state, selected, dim }: { p: PlacedRoom; ox: number; oy: number; state: RoomStateKey; selected: boolean; dim: boolean }) {
  const { x0, y0, w } = p;
  const y1 = y0 + 5;
  const front = p.side === "front";
  const doorA = x0 + w - 1.7, doorB = x0 + w - 0.7;
  const bed = (bx: number, by: number, bw: number, bd: number) => {
    const a = iso(ox, oy, bx, by + 0.55, 0.35), b = iso(ox, oy, bx + bw, by + 0.55, 0.35);
    return (
      <g key={`${bx}-${by}`}>
        <polygon points={poly(ox, oy, [[bx, by, 0.35], [bx + bw, by, 0.35], [bx + bw, by + bd, 0.35], [bx, by + bd, 0.35]])} className="fill-surface stroke-line-2" strokeWidth="0.9" />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-line-2" strokeWidth="0.9" />
      </g>
    );
  };
  const beds = p.bed === "twin"
    ? [bed(x0 + 0.5, y0 + 0.4, 1.1, 2.5), bed(x0 + 2.0, y0 + 0.4, 1.1, 2.5)]
    : p.bed === "family"
      ? [bed(x0 + 0.5, y0 + 0.4, 1.9, 2.6), bed(x0 + w - 1.6, y0 + 0.4, 1.1, 2.5)]
      : [bed(x0 + 0.7, y0 + 0.4, 2, 2.7)];
  const win = [iso(ox, oy, x0 + 1, y0, 0.55), iso(ox, oy, x0 + w - 1.2, y0, 0.55)];
  const d1 = iso(ox, oy, doorA, y1, 0), d2 = iso(ox, oy, doorB, y1, 0);
  return (
    <g className={cn("transition-[opacity,transform] duration-200 ease-[var(--ease-out)] motion-reduce:transition-none", dim && "opacity-35", selected && "-translate-y-1 motion-reduce:translate-y-0")}>
      <polygon points={poly(ox, oy, [[x0, y0, 0], [x0 + w, y0, 0], [x0 + w, y1, 0], [x0, y1, 0]])} className={cn(FLOOR_FILL[state], selected ? "stroke-brand-600" : "stroke-line-2")} strokeWidth={selected ? 2 : 1} />
      {state === "out_of_service" ? <polygon points={poly(ox, oy, [[x0, y0, 0], [x0 + w, y0, 0], [x0 + w, y1, 0], [x0, y1, 0]])} fill="url(#ah-hatch)" /> : null}
      {/* far wall, with a door gap for rooms across the corridor */}
      {front ? (
        <>
          <polygon points={poly(ox, oy, [[x0, y0, 0], [doorA, y0, 0], [doorA, y0, WALL], [x0, y0, WALL]])} className="fill-sand-100 stroke-line-2" strokeWidth="1" />
          <polygon points={poly(ox, oy, [[doorB, y0, 0], [x0 + w, y0, 0], [x0 + w, y0, WALL], [doorB, y0, WALL]])} className="fill-sand-100 stroke-line-2" strokeWidth="1" />
        </>
      ) : (
        <polygon points={poly(ox, oy, [[x0, y0, 0], [x0 + w, y0, 0], [x0 + w, y0, WALL], [x0, y0, WALL]])} className="fill-sand-100 stroke-line-2" strokeWidth="1" />
      )}
      <polygon points={poly(ox, oy, [[x0, y0, 0], [x0, y1, 0], [x0, y1, WALL], [x0, y0, WALL]])} className="fill-sand-200 stroke-line-2" strokeWidth="1" />
      {!front ? <line x1={win[0]!.x} y1={win[0]!.y} x2={win[1]!.x} y2={win[1]!.y} className="stroke-info-200" strokeWidth="2.5" strokeLinecap="round" /> : null}
      {beds}
      {!front ? <line x1={d1.x} y1={d1.y} x2={d2.x} y2={d2.y} className="stroke-ink-3" strokeWidth="3" strokeLinecap="round" /> : null}
    </g>
  );
}

function Tag({ p, ox, oy, room, compact, selected, dim, refCb, onSelect, onMove }: {
  p: PlacedRoom; ox: number; oy: number; room: MapRoom; compact?: boolean; selected: boolean; dim: boolean;
  refCb: (el: SVGGElement | null) => void; onSelect: () => void; onMove: (d: number) => void;
}) {
  const c = iso(ox, oy, p.x0 + p.w / 2, p.y0 + 2.5, 2.3);
  const Icon = STATE_ICON[room.state];
  const word = ROOM_STATE[room.state].short;
  const w = compact ? 52 : 30 + 14 + word.length * 6.6 + 18;
  const h = 24;
  return (
    <g
      ref={refCb}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={room.ariaLabel}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); }
        else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); onMove(1); }
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); onMove(-1); }
      }}
      className={cn("group cursor-pointer outline-none transition-[opacity,transform] duration-200 motion-reduce:transition-none", dim && "opacity-40", selected && "-translate-y-1 motion-reduce:translate-y-0")}
    >
      {/* invisible hit area over the whole room, so clicking the floor selects it too */}
      <polygon points={poly(ox, oy, [[p.x0, p.y0, 0], [p.x0 + p.w, p.y0, 0], [p.x0 + p.w, p.y0 + 5, 0], [p.x0, p.y0 + 5, 0]])} fill="transparent" />
      <line x1={c.x} y1={c.y + h / 2} x2={c.x} y2={iso(ox, oy, p.x0 + p.w / 2, p.y0 + 2.5, 0.4).y} className="stroke-line-control/50" strokeWidth="1" />
      <g className={TAG[room.state]}>
        <rect x={c.x - w / 2} y={c.y - h / 2} width={w} height={h} rx={h / 2} strokeWidth={selected ? 0 : 1} className="transition-[filter] group-hover:brightness-[0.97]" />
        {selected ? <rect x={c.x - w / 2 - 2} y={c.y - h / 2 - 2} width={w + 4} height={h + 4} rx={h / 2 + 2} fill="none" className="stroke-brand-600" strokeWidth="2" /> : null}
        <rect x={c.x - w / 2 - 3} y={c.y - h / 2 - 3} width={w + 6} height={h + 6} rx={h / 2 + 3} fill="none" className="stroke-brand-500 opacity-0 group-focus-visible:opacity-100" strokeWidth="2" />
        {/* One text element, so assistive tech reads the marker as "06 Ready" (with the space) */}
        <text x={c.x - w / 2 + 10} y={c.y + 4.5} stroke="none" className="fill-current text-[12.5px] font-semibold tabular-nums">
          {room.number}
          {compact ? null : <tspan x={c.x - w / 2 + 45} y={c.y + 4} className="text-[11.5px] font-medium">{" " + word}</tspan>}
        </text>
        <Icon x={c.x - w / 2 + 30} y={c.y - 7} width={14} height={14} strokeWidth={2} fill="none" stroke="currentColor" aria-hidden />
      </g>
    </g>
  );
}
