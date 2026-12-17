import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import type { Block, DocModel, PaperSize } from "./documents";

const MM = 72 / 25.4;

interface Layout { width: number; height: number | null; margin: number; size: number }

const LAYOUTS: Record<PaperSize, Layout> = {
  "80": { width: 80 * MM, height: null, margin: 4 * MM, size: 8.5 },
  "58": { width: 58 * MM, height: null, margin: 2.5 * MM, size: 7.5 },
  a4: { width: 595.28, height: 841.89, margin: 48, size: 10.5 },
  a5: { width: 419.53, height: 595.28, margin: 30, size: 9.5 },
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
  | { kind: "text"; x: number; text: string; font: PDFFont; size: number; gray?: boolean }
  | { kind: "rule" }
  | { kind: "image"; x: number; w: number; h: number; image: PDFImage }
  | { kind: "line"; x1: number; x2: number };
type Line = { height: number; ops: Op[] };

function layoutBlocks(blocks: Block[], L: Layout, font: PDFFont, bold: PDFFont, logo: PDFImage | null): Line[] {
  const W = L.width - L.margin * 2;
  const s = L.size;
  const lh = s * 1.4;
  const lines: Line[] = [];
  const center = (t: string, f: PDFFont, size: number) => ({ kind: "text" as const, x: L.margin + (W - f.widthOfTextAtSize(t, size)) / 2, text: t, font: f, size });
  const narrow = L.width < 300;
  for (const b of blocks) {
    switch (b.t) {
      case "logo": {
        if (!logo) break;
        const maxH = (L.height ? 20 : 14) * MM;
        const maxW = W * 0.6;
        const scale = Math.min(maxH / logo.height, maxW / logo.width);
        const w = logo.width * scale, h = logo.height * scale;
        lines.push({ height: h + s * 0.6, ops: [{ kind: "image", x: L.margin + (W - w) / 2, w, h, image: logo }] });
        break;
      }
      case "signature": {
        if (!L.height) break; // thermal rolls have no signature line
        const x2 = L.margin + W, x1 = x2 - Math.min(W * 0.4, 170);
        lines.push({ height: lh * 3, ops: [] });
        lines.push({ height: lh * 0.6, ops: [{ kind: "line", x1, x2 }] });
        const t = safe(b.text);
        lines.push({ height: lh, ops: [{ kind: "text", x: x1 + (x2 - x1 - font.widthOfTextAtSize(t, s * 0.9)) / 2, text: t, font, size: s * 0.9, gray: true }] });
        break;
      }
      case "brand":
        for (const t of wrap(b.text, bold, s * 1.6, W)) lines.push({ height: s * 2.1, ops: [center(t, bold, s * 1.6)] });
        break;
      case "center": {
        const size = b.small ? s * 0.88 : s;
        for (const t of wrap(b.text, font, size, W)) lines.push({ height: size * 1.4, ops: [{ ...center(t, font, size), gray: true }] });
        break;
      }
      case "heading":
        lines.push({ height: lh * 0.5, ops: [] });
        for (const t of wrap(b.text, bold, s * 1.15, W)) lines.push({ height: s * 1.7, ops: [narrow ? center(t, bold, s * 1.15) : { kind: "text", x: L.margin, text: t, font: bold, size: s * 1.15 }] });
        break;
      case "kv": {
        const kw = narrow ? W * 0.36 : Math.min(W * 0.3, 130);
        const vl = wrap(b.v, font, s, W - kw);
        vl.forEach((t, i) => lines.push({ height: lh, ops: [...(i === 0 ? [{ kind: "text" as const, x: L.margin, text: safe(b.k), font, size: s, gray: true }] : []), { kind: "text" as const, x: L.margin + kw, text: t, font, size: s }] }));
        break;
      }
      case "amount": {
        const f = b.strong ? bold : font;
        const v = safe(b.v);
        const vw = f.widthOfTextAtSize(v, s);
        const kl = wrap(b.k, f, s, W - vw - s);
        kl.forEach((t, i) => {
          const ops: Op[] = [{ kind: "text", x: L.margin, text: t, font: f, size: s }];
          if (i === kl.length - 1) ops.push({ kind: "text", x: L.margin + W - vw, text: v, font: f, size: s });
          lines.push({ height: lh, ops });
        });
        break;
      }
      case "text": {
        const f = b.strong ? bold : font;
        const size = b.small ? s * 0.88 : s;
        for (const t of wrap(b.text, f, size, W)) lines.push({ height: size * 1.4, ops: [{ kind: "text", x: L.margin, text: t, font: f, size, gray: b.small }] });
        break;
      }
      case "rule":
        lines.push({ height: lh * 0.8, ops: [{ kind: "rule" }] });
        break;
      case "space":
        lines.push({ height: lh * 0.6, ops: [] });
        break;
    }
  }
  return lines;
}

export async function renderPdf(doc: DocModel, paper: PaperSize, logoFile?: { mime: string; data: Uint8Array } | null): Promise<Uint8Array> {
  const L = LAYOUTS[paper];
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(doc.title));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: PDFImage | null = null;
  if (logoFile) {
    try {
      logo = logoFile.mime === "image/png" ? await pdf.embedPng(logoFile.data) : await pdf.embedJpg(logoFile.data);
    } catch {
      logo = null; // a damaged image never stops the bill from printing
    }
  }
  const lines = layoutBlocks(doc.blocks, L, font, bold, logo);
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
    for (const op of line.ops) {
      if (op.kind === "image") {
        page.drawImage(op.image, { x: op.x, y: y + (line.height - op.h), width: op.w, height: op.h });
      } else if (op.kind === "line") {
        page.drawLine({ start: { x: op.x1, y: y + line.height / 2 }, end: { x: op.x2, y: y + line.height / 2 }, thickness: 0.6, color: ink });
      } else if (op.kind === "rule") {
        const ry = y + line.height / 2;
        page.drawLine({ start: { x: L.margin, y: ry }, end: { x: L.width - L.margin, y: ry }, thickness: 0.6, color: ink, dashArray: L.width < 300 ? [2, 2] : undefined });
      } else {
        page.drawText(op.text, { x: op.x, y: y + line.height * 0.28, size: op.size, font: op.font, color: op.gray ? gray : ink });
      }
    }
  }
  if (doc.draft && L.height) {
    page.drawText("DRAFT", { x: L.width - L.margin - bold.widthOfTextAtSize("DRAFT", 9), y: pageHeight - L.margin + 4, size: 9, font: bold, color: gray });
  }
  return pdf.save();
}
