/** Amounts are stored as integer paise. */
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function formatINR(paise: number): string {
  return inr.format(paise / 100);
}

/** Plain text for PDFs (standard PDF fonts have no rupee glyph). */
export function formatRs(paise: number): string {
  const n = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(Math.abs(paise) / 100);
  return `${paise < 0 ? "-" : ""}Rs. ${n}`;
}

/** Parse a rupee amount typed by staff ("2000", "2,000.50") into paise. */
export function toPaise(input: string | number): number | null {
  const s = String(input).replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function rupees(paise: number): string {
  return (paise / 100).toFixed(paise % 100 ? 2 : 0);
}
