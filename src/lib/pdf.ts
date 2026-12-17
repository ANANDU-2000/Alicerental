import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import type { Block, DocModel, PaperSize } from "./documents";
import { tableLayout } from "./doc-layout";

const MM = 72 / 25.4;

interface Layout { width: number; height: number | null; margin: number; size: number }

const LAYOUTS: Record<PaperSize, Layout> = {
  "80": { width: 80 * MM, height: null, margin: 3 * MM, size: 7.5 },
  "58": { width: 58 * MM, height: null, margin: 2 * MM, size: 6.5 },
  a4: { width: 595.28, height: 841.89, margin: 40, size: 10 },
  a5: { width: 419.53, height: 595.28, margin: 28, size: 8.5 },
};

/** Standard PDF fonts only cover Latin-1: swap the few symbols we use and drop anything else. */
function safe(s: string) {
  return s
    .replace(/₹\s?/g, "Rs. ")
    .replace(/[−–—]/g, "-")
    .replace(/→/g, "->")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  const words = safe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= max) line = next;
    else {
      if (line) lines.push(line);
      // A single word wider than the line: hard-break it.
      let word = w;
      while (font.widthOfTextAtSize(word, size) > max && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > max) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

type Op =
  /** base: distance from the top of the line to the text baseline (default: 72% of the line). */
  | { kind: "text"; x: number; text: string; font: PDFFont; size: number; gray?: boolean; base?: number }
  | { kind: "rule" }
  | { kind: "image"; x: number; w: number; h: number; image: PDFImage }
  | { kind: "line"; x1: number; x2: number }
  | { kind: "hline"; x1: number; x2: number; pos: "top" | "bottom"; dash?: boolean }
  | { kind: "vline"; x: number }
  | { kind: "fill"; x1: number; x2: number };
type Line = { height: number; ops: Op[] };

interface Fonts { font: PDFFont; bold: PDFFont; italic: PDFFont }

function layoutBlocks(blocks: Block[], L: Layout, { font, bold, italic }: Fonts, logo: PDFImage | null): Line[] {
  const W = L.width - L.margin * 2;
  const s = L.size;
  const lh = s * 1.3;
  const lines: Line[] = [];
  const thermal = !L.height;
  const narrow = L.width < 200; // 58 mm
  const left = L.margin, right = L.margin + W;
  const center = (t: string, f: PDFFont, size: number) => ({ kind: "text" as const, x: left + (W - f.widthOfTextAtSize(t, size)) / 2, text: t, font: f, size });
  const gap = (h: number) => lines.push({ height: h, ops: [] });

  /** A row of cells, each wrapped inside its own column; returns one Line as tall as the tallest cell. */
  const cellRow = (cells: { x: number; w: number; text: string; f: PDFFont; size: number; align?: "l" | "r" | "c"; gray?: boolean }[], pad: number) => {
    const wrapped = cells.map((c) => wrap(c.text, c.f, c.size, Math.max(4, c.w - pad * 2)));
    const rowsN = Math.max(1, ...wrapped.map((w) => w.length));
    const size = cells[0]?.size ?? s;
    const step = size * 1.3;
    const ops: Op[] = [];
    cells.forEach((c, i) => {
      wrapped[i].forEach((t, j) => {
        if (!t) return;
        const tw = c.f.widthOfTextAtSize(t, c.size);
        const x = c.align === "r" ? c.x + c.w - pad - tw : c.align === "c" ? c.x + (c.w - tw) / 2 : c.x + pad;
        ops.push({ kind: "text", x, text: t, font: c.f, size: c.size, gray: c.gray, base: pad + step * j + size * 1.0 });
      });
    });
    return { height: rowsN * step + pad * 2, ops };
  };

  blocks.forEach((b, bi) => {
    switch (b.t) {
      case "logo": {
        if (!logo) break;
        const maxH = (thermal ? 12 : 18) * MM;
        const maxW = W * 0.5;
        const scale = Math.min(maxH / logo.height, maxW / logo.width);
        const w = logo.width * scale, h = logo.height * scale;
        lines.push({ height: h + s * 0.4, ops: [{ kind: "image", x: left + (W - w) / 2, w, h, image: logo }] });
        break;
      }
      case "brand": {
        const size = s * (thermal ? 1.45 : 1.7);
        for (const t of wrap(b.text, bold, size, W)) lines.push({ height: size * 1.25, ops: [center(t, bold, size)] });
        break;
      }
      case "center": {
        const size = b.small ? s * 0.9 : s;
        const f = b.strong ? bold : font;
        for (const t of wrap(b.text, f, size, W)) lines.push({ height: size * 1.3, ops: [center(t, f, size)] });
        break;
      }
      case "title": {
        const size = s * 1.15;
        lines.push({ height: size * 1.45, ops: [center(safe(b.text), bold, size)] });
        const l = safe(b.left), r = safe(b.right);
        const rw = bold.widthOfTextAtSize(r, s);
        if (bold.widthOfTextAtSize(l, s) + rw + s * 1.5 <= W) {
          lines.push({ height: lh, ops: [{ kind: "text", x: left, text: l, font: bold, size: s }, { kind: "text", x: right - rw, text: r, font: bold, size: s }] });
        } else {
          lines.push({ height: lh, ops: [{ kind: "text", x: left, text: l, font: bold, size: s }] });
          lines.push({ height: lh, ops: [{ kind: "text", x: left, text: r, font: bold, size: s }] });
        }
        lines.push({ height: lh * 0.5, ops: [{ kind: "hline", x1: left, x2: right, pos: "bottom", dash: thermal }] });
        gap(s * 0.3);
        break;
      }
      case "grid": {
        const perRow = thermal ? 1 : 2;
        const colW = W / perRow;
        const kw = colW * (narrow ? 0.34 : thermal ? 0.28 : 0.3);
        for (let i = 0; i < b.pairs.length; i += perRow) {
          const cells = b.pairs.slice(i, i + perRow).flatMap(([k, v], j) => [
            { x: left + j * colW, w: kw, text: k, f: font, size: s, gray: true },
            { x: left + j * colW + kw, w: colW - kw, text: `: ${v}`, f: font, size: s },
          ]);
          lines.push(cellRow(cells, 0));
        }
        gap(s * 0.4);
        break;
      }
      case "table": {
        const tl = tableLayout(b.cols, b.rows, thermal);
        const size = b.small ? s * 0.9 : s;
        const pad = thermal ? 0.8 : 3;
        const xs: number[] = [];
        let acc = left;
        for (const c of tl.cols) { xs.push(acc); acc += c.w * W; }
        const row = (vals: string[], f: PDFFont) => cellRow(tl.cols.map((c, i) => ({ x: xs[i], w: c.w * W, text: vals[i] ?? "", f, size, align: c.align ?? "l" })), pad);
        const borders = (line: Line, top: boolean, header: boolean) => {
          if (thermal) {
            if (top) line.ops.push({ kind: "hline", x1: left, x2: right, pos: "top", dash: true });
            if (header) line.ops.push({ kind: "hline", x1: left, x2: right, pos: "bottom", dash: true });
          } else {
            if (header) line.ops.unshift({ kind: "fill", x1: left, x2: right });
            line.ops.push({ kind: "hline", x1: left, x2: right, pos: "bottom" });
            if (top) line.ops.push({ kind: "hline", x1: left, x2: right, pos: "top" });
            for (const x of [...xs, right]) line.ops.push({ kind: "vline", x });
          }
          return line;
        };
        lines.push(borders(row(tl.cols.map((c) => c.h), bold), true, true));
        tl.rows.forEach((r) => lines.push(borders(row(r, font), false, false)));
        // Close the table with a dashed line, unless a full-width rule follows anyway.
        if (thermal && blocks[bi + 1]?.t !== "rule") lines.push({ height: lh * 0.4, ops: [{ kind: "hline", x1: left, x2: right, pos: "top", dash: true }] });
        gap(s * 0.4);
        break;
      }
      case "totals": {
        const x0 = left + W * (thermal ? 0.3 : 0.5);
        b.rows.forEach((r, i) => {
          const f = r.strong ? bold : font;
          const v = safe(r.v);
          const line: Line = { height: lh * 1.05, ops: [{ kind: "text", x: x0, text: safe(r.k), font: f, size: s }, { kind: "text", x: right - f.widthOfTextAtSize(v, s), text: v, font: f, size: s }] };
          if (i === 0 && !thermal) line.ops.push({ kind: "hline", x1: x0, x2: right, pos: "top" });
          if (i === b.rows.length - 1) line.ops.push({ kind: "hline", x1: x0, x2: right, pos: "bottom", dash: thermal });
          lines.push(line);
        });
        gap(s * 0.3);
        break;
      }
      case "words":
        for (const t of wrap(b.text, italic, s * 0.95, W)) lines.push({ height: s * 1.25, ops: [{ kind: "text", x: left, text: t, font: italic, size: s * 0.95 }] });
        gap(s * 0.4);
        break;
      case "signature": {
        if (thermal) break; // thermal rolls have no signature line
        const x1 = right - Math.min(W * 0.35, 160);
        gap(lh * 2.6);
        lines.push({ height: lh * 0.4, ops: [{ kind: "line", x1, x2: right }] });
        const t = safe(b.text);
        lines.push({ height: lh, ops: [{ kind: "text", x: x1 + (right - x1 - font.widthOfTextAtSize(t, s * 0.9)) / 2, text: t, font, size: s * 0.9, gray: true }] });
        break;
      }
      case "text": {
        const f = b.strong ? bold : font;
        const size = b.small ? s * 0.9 : s;
        for (const t of wrap(b.text, f, size, W)) lines.push({ height: size * 1.35, ops: [{ kind: "text", x: left, text: t, font: f, size }] });
        break;
      }
      case "rule":
        lines.push({ height: lh * 0.6, ops: [{ kind: "rule" }] });
        break;
      case "space":
        gap(lh * 0.5);
        break;
    }
  });
  return lines;
}

export async function renderPdf(doc: DocModel, paper: PaperSize, logoFile?: { mime: string; data: Uint8Array } | null): Promise<Uint8Array> {
  const L = LAYOUTS[paper];
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(doc.title));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  let logo: PDFImage | null = null;
  if (logoFile) {
    try {
      logo = logoFile.mime === "image/png" ? await pdf.embedPng(logoFile.data) : await pdf.embedJpg(logoFile.data);
    } catch {
      logo = null; // a damaged image never stops the bill from printing
    }
  }
  const lines = layoutBlocks(doc.blocks, L, { font, bold, italic }, logo);
  const contentHeight = lines.reduce((h, l) => h + l.height, 0);
  // Thermal rolls: one page exactly as tall as the content.
  const pageHeight = L.height ?? contentHeight + L.margin * 2 + 10;
  let page: PDFPage = pdf.addPage([L.width, pageHeight]);
  let y = pageHeight - L.margin;
  const ink = rgb(0, 0, 0);
  const gray = rgb(0.3, 0.3, 0.3);
  for (const line of lines) {
    if (L.height && y - line.height < L.margin) {
      page = pdf.addPage([L.width, pageHeight]);
      y = pageHeight - L.margin;
    }
    y -= line.height;
    const top = y + line.height;
    for (const op of line.ops) {
      if (op.kind === "fill") {
        page.drawRectangle({ x: op.x1, y, width: op.x2 - op.x1, height: line.height, color: rgb(0.92, 0.92, 0.92) });
      } else if (op.kind === "image") {
        page.drawImage(op.image, { x: op.x, y: y + (line.height - op.h), width: op.w, height: op.h });
      } else if (op.kind === "line") {
        page.drawLine({ start: { x: op.x1, y: y + line.height / 2 }, end: { x: op.x2, y: y + line.height / 2 }, thickness: 0.6, color: ink });
      } else if (op.kind === "hline") {
        const ly = op.pos === "top" ? top : y;
        page.drawLine({ start: { x: op.x1, y: ly }, end: { x: op.x2, y: ly }, thickness: 0.5, color: ink, dashArray: op.dash ? [1.5, 1.5] : undefined });
      } else if (op.kind === "vline") {
        page.drawLine({ start: { x: op.x, y }, end: { x: op.x, y: top }, thickness: 0.5, color: ink });
      } else if (op.kind === "rule") {
        const ry = y + line.height / 2;
        page.drawLine({ start: { x: L.margin, y: ry }, end: { x: L.width - L.margin, y: ry }, thickness: 0.6, color: ink, dashArray: L.width < 300 ? [1.5, 1.5] : undefined });
      } else {
        page.drawText(op.text, { x: op.x, y: op.base !== undefined ? top - op.base : y + line.height * 0.28, size: op.size, font: op.font, color: op.gray ? gray : ink });
      }
    }
  }
  if (doc.draft && L.height) {
    page.drawText("DRAFT", { x: L.width - L.margin - bold.widthOfTextAtSize("DRAFT", 9), y: pageHeight - L.margin + 4, size: 9, font: bold, color: gray });
  }
  return pdf.save();
}
