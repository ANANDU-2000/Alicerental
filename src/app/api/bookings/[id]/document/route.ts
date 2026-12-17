import { route, HttpError } from "@/lib/api";
import { buildDocument } from "@/lib/doc-service";
import type { DocType } from "@/lib/documents";

const TYPES: DocType[] = ["bill", "receipt", "invoice"];

/** The blocks of a bill, receipt or invoice, for the print preview. */
export const GET = route<{ id: string }>(async (req, { params }) => {
  const p = req.nextUrl.searchParams;
  const type = p.get("type") as DocType;
  if (!TYPES.includes(type)) throw new HttpError(400, "Unknown document type");
  return buildDocument(Number(params.id), type, Number(p.get("payment")) || undefined);
}, { perm: ["bills", "view"] });
