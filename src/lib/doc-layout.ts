export type Align = "l" | "c" | "r";

/** w = width on A4/A5. tw = width on thermal rolls (80/58 mm); tw 0 leaves the column out there. */
export interface Col { h: string; w: number; tw?: number; align?: Align }

/** The columns and cells a table shows at this paper size. Narrow rolls drop
 *  less useful columns and widen the money ones, so amounts never split mid-number. */
export function tableLayout(cols: Col[], rows: string[][], thermal: boolean): { cols: Col[]; rows: string[][] } {
  if (!thermal) return { cols, rows };
  const keep = cols.map((c) => c.tw !== 0);
  const kept = cols.filter((_, i) => keep[i]).map((c) => ({ ...c, w: c.tw ?? c.w }));
  const sum = kept.reduce((a, c) => a + c.w, 0) || 1;
  return {
    cols: kept.map((c) => ({ ...c, w: c.w / sum })),
    rows: rows.map((r) => r.filter((_, i) => keep[i])),
  };
}

