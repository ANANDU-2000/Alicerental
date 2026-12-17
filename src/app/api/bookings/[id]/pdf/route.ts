import { route, HttpError } from "@/lib/api";
import { buildDocument, loadLogo } from "@/lib/doc-service";
import { renderPdf } from "@/lib/pdf";
import type { DocType, PaperSize } from "@/lib/documents";

export const runtime = "nodejs";

const TYPES: DocType[] = ["bill", "receipt", "invoice"];
const SIZES: PaperSize[] = ["80", "58", "a4", "a5"];

export const GET = route<{ id: string }>(async (req, { params }) => {
  const p = req.nextUrl.searchParams;
  const type = (p.get("type") ?? "bill") as DocType;
  const size = (p.get("size") ?? "a4") as PaperSize;
  if (!TYPES.includes(type) || !SIZES.includes(size)) throw new HttpError(400, "Unknown document type or paper size");
  const doc = await buildDocument(Number(params.id), type, Number(p.get("payment")) || undefined);
  const bytes = await renderPdf(doc, size, await loadLogo());
  const name = `${doc.title.replace(/[^\w-]+/g, "-").toLowerCase()}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${p.get("download") === "1" ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}, { perm: ["bills", "view"] });
