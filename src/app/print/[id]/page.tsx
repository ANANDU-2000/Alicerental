"use client";

import Link from "next/link";
import { Suspense, use, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer, Download, Share2, MessageCircle, FileCheck2, RotateCcw } from "lucide-react";
import { Button, Dialog, ErrorNote, Field, Input, Notice, Segmented, Skeleton, useToast, cn } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/client/api";
import { can } from "@/lib/permissions";
import { waLink } from "@/lib/whatsapp";
import type { Block, DocModel, DocType, PaperSize } from "@/lib/documents";
import { tableLayout } from "@/lib/doc-layout";
import type { SessionUser } from "@/lib/auth";
import { printPage } from "@/lib/client/platform";

const SIZES: { value: PaperSize; label: string }[] = [
  { value: "80", label: "80 mm" },
  { value: "58", label: "58 mm" },
  { value: "a4", label: "A4" },
  { value: "a5", label: "A5" },
];
const DEFAULT_SIZE: Record<DocType, PaperSize> = { bill: "80", receipt: "58", invoice: "a4" };
const PAGE_CSS: Record<PaperSize, string> = {
  "80": "@page { size: 80mm auto; margin: 0 }",
  "58": "@page { size: 58mm auto; margin: 0 }",
  a4: "@page { size: A4; margin: 14mm }",
  a5: "@page { size: A5; margin: 10mm }",
};
const PAPER: Record<PaperSize, string> = {
  "80": "w-[80mm] px-[3mm] py-[4mm] text-[10.5px] leading-snug",
  "58": "w-[58mm] px-[2mm] py-[3mm] text-[9px] leading-snug",
  a4: "w-full max-w-[210mm] px-[12mm] py-[12mm] text-[12.5px] leading-snug",
  a5: "w-full max-w-[148mm] px-[9mm] py-[9mm] text-[11px] leading-snug",
};

function PrintInner({ id }: { id: string }) {
  const params = useSearchParams();
  const toast = useToast();
  const type = (["bill", "receipt", "invoice"].includes(params.get("type") ?? "") ? params.get("type") : "bill") as DocType;
  const payment = params.get("payment");
  // ?size= (from Quick bill's Print 80 mm / 58 mm buttons) wins over the size last used on this device.
  const askedSize = SIZES.find((x) => x.value === params.get("size"))?.value;
  const [size, setSize] = useState<PaperSize>(askedSize ?? DEFAULT_SIZE[type]);
  const me = useApi<{ user: SessionUser }>("/api/auth/me");
  const docUrl = `/api/bookings/${id}/document?type=${type}${payment ? `&payment=${payment}` : ""}`;
  const doc = useApi<DocModel>(docUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reissue, setReissue] = useState(false);

  useEffect(() => {
    if (askedSize) return;
    const saved = localStorage.getItem(`ah:paper:${type}`) as PaperSize | null;
    if (saved && SIZES.some((s) => s.value === saved)) setSize(saved);
  }, [type, askedSize]);
  const pickSize = (s: PaperSize) => {
    setSize(s);
    localStorage.setItem(`ah:paper:${type}`, s);
  };

  const [fresh, setFresh] = useState<DocModel | null>(null);
  const d = fresh ?? doc.data;
  const refetch = async () => setFresh(await api<DocModel>(docUrl));
  const user = me.data?.user ?? null;
  const needsNumber = type !== "receipt" && d?.draft;
  const pdfUrl = `/api/bookings/${id}/pdf?type=${type}&size=${size}${payment ? `&payment=${payment}` : ""}`;

  /** A bill or invoice gets its number the first time it is printed or shared. */
  const ensureNumber = async () => {
    if (!needsNumber) return true;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${id}/bills`, { method: "POST", body: { kind: type === "invoice" ? "invoice" : "guest" } });
      await refetch();
      return true;
    } catch (e) {
      setError((e as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const print = async () => {
    if (!(await ensureNumber())) return;
    setTimeout(async () => {
      const r = await printPage();
      if (!r.ok) setError(r.error);
    }, 150);
  };

  const sharePdf = async () => {
    if (!(await ensureNumber())) return;
    try {
      const res = await fetch(pdfUrl, { credentials: "same-origin" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const file = new File([blob], `${(d?.title ?? "document").replace(/[^\w-]+/g, "-").toLowerCase()}.pdf`, { type: "application/pdf" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: d?.title });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast("Sharing files isn't supported here, so the PDF was downloaded", "info");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("Couldn't get the PDF. Check the connection.", "bad");
    }
  };

  return (
    <div className="min-h-dvh bg-canvas print:bg-white">
      <style>{`${PAGE_CSS[size]} @media print { body { background: #fff } }`}</style>
      <div className="no-print sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 px-4 py-3">
          <Link href={`/bookings/${id}`} className="mr-auto inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Booking
          </Link>
          <Segmented ariaLabel="Paper size" value={size} onChange={pickSize} options={SIZES} />
        </div>
        <div className="mx-auto flex max-w-4xl flex-wrap gap-2 px-4 pb-3">
          <Button onClick={print} loading={busy} disabled={!d}>
            {needsNumber ? <FileCheck2 className="h-4 w-4" /> : <Printer className="h-4 w-4" />} {needsNumber ? "Issue number and print" : "Print"}
          </Button>
          <Button
            variant="secondary"
            disabled={!d || busy}
            onClick={async () => {
              if (await ensureNumber()) window.location.href = `${pdfUrl}&download=1`;
            }}
          >
            <Download className="h-4 w-4" /> PDF
          </Button>
          <Button variant="secondary" size="icon" onClick={sharePdf} disabled={!d || busy} aria-label="Share PDF" title="Share PDF"><Share2 className="h-4 w-4" /></Button>
          {d ? (
            <a
              href={waLink(d.guestPhone, d.shareText)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 lg:h-9 items-center gap-2 rounded-lg border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas"
              onClick={async (e) => {
                if (needsNumber) {
                  e.preventDefault();
                  if (await ensureNumber()) toast("Number issued. Tap WhatsApp again to share.", "info");
                }
              }}
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
          ) : null}
          {type !== "receipt" && d && !d.draft && user && can(user, "bills", "edit") ? (
            <Button variant="ghost" onClick={() => setReissue(true)}><RotateCcw className="h-4 w-4" /> Correct and reissue</Button>
          ) : null}
        </div>
        {needsNumber ? (
          <p className="mx-auto max-w-4xl px-4 pb-3 text-xs text-ink-3">This is a preview. {type === "invoice" ? "An invoice" : "A bill"} number is given the first time you print, download or share it.</p>
        ) : null}
      </div>

      <div className="mx-auto max-w-4xl px-4 py-6 print:p-0">
        {error ? <div className="no-print mb-4"><ErrorNote>{error}</ErrorNote></div> : null}
        {doc.error && !d ? <ErrorNote onRetry={doc.reload}>{doc.error}</ErrorNote> : null}
        {!d ? (
          doc.error ? null : <Skeleton className="mx-auto h-[480px] w-[80mm]" />
        ) : (
          <article className={cn("mx-auto bg-white text-black shadow-card print:shadow-none", PAPER[size])} aria-label={d.title}>
            {d.blocks.map((b, i) => <DocBlock key={i} b={b} size={size} />)}
          </article>
        )}
      </div>
      {reissue && d ? <ReissueDialog id={id} kind={type === "invoice" ? "invoice" : "guest"} number={d.number} onClose={() => setReissue(false)} onDone={() => { refetch().catch(() => doc.reload()); }} /> : null}
    </div>
  );
}

function DocBlock({ b, size }: { b: Block; size: PaperSize }) {
  const thermal = size === "80" || size === "58";
  const line = thermal ? "border-dashed border-black" : "border-black";
  switch (b.t) {
    case "logo":
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={`/api/files/${b.fileId}`} alt="" className={cn("mx-auto mb-0.5 object-contain", thermal ? "max-h-12 max-w-[50%] grayscale" : "max-h-16 max-w-[40%]")} />;
    case "brand":
      return <p className={cn("text-center leading-tight", thermal ? "text-[1.4em] font-bold" : "font-display text-[2.1em] tracking-[0.01em]")}>{b.text}</p>;
    case "center":
      return <p className={cn("text-center", b.small && "text-[0.9em]", b.strong && "font-bold")}>{b.text}</p>;
    case "title":
      return (
        <div className={cn("mb-1 border-b pb-0.5", line)}>
          <p className="text-center text-[1.15em] font-bold tracking-wider">{b.text}</p>
          <p className="flex flex-wrap justify-between gap-x-3 font-semibold">
            <span>{b.left}</span>
            <span>{b.right}</span>
          </p>
        </div>
      );
    case "grid":
      return (
        <dl className={cn("mb-1 grid gap-x-3", thermal ? "grid-cols-1" : "grid-cols-2")}>
          {b.pairs.map(([k, v], i) => (
            <div key={i} className="flex min-w-0">
              <dt className={cn("shrink-0 text-gray-600", size === "58" ? "w-[34%]" : thermal ? "w-[28%]" : "w-[30%]")}>{k}</dt>
              <dd className="min-w-0 break-words">: {v}</dd>
            </div>
          ))}
        </dl>
      );
    case "table": {
      const tl = tableLayout(b.cols, b.rows, thermal);
      return (
        <table className={cn("mb-1 w-full table-fixed border-collapse", b.small && "text-[0.9em]", thermal ? "border-y border-dashed border-black" : "border border-black")}>
          <colgroup>{tl.cols.map((c, i) => <col key={i} style={{ width: `${c.w * 100}%` }} />)}</colgroup>
          <thead>
            <tr className={cn(thermal ? "border-b border-dashed border-black" : "bg-gray-100")}>
              {tl.cols.map((c, i) => <th key={i} className={cn("font-bold", ALIGN[c.align ?? "l"], thermal ? "px-0.5" : "border border-black px-1.5 py-0.5")}>{c.h}</th>)}
            </tr>
          </thead>
          <tbody>
            {tl.rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => <td key={j} className={cn("break-words align-top tabular-nums", tl.cols[j]?.align === "r" && "whitespace-nowrap", ALIGN[tl.cols[j]?.align ?? "l"], thermal ? "px-0.5" : "border border-black px-1.5 py-0.5")}>{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    case "totals":
      return (
        <div className={cn("mb-1 ml-auto", thermal ? "w-[70%] border-b border-dashed border-black" : "w-1/2 border-y border-black")}>
          {b.rows.map((r, i) => (
            <p key={i} className={cn("flex justify-between gap-2", r.strong && "font-bold")}>
              <span>{r.k}</span>
              <span className="text-right tabular-nums">{r.v}</span>
            </p>
          ))}
        </div>
      );
    case "words":
      return <p className="mb-1 italic">{b.text}</p>;
    case "signature":
      if (thermal) return null;
      return (
        <div className="mt-10 flex justify-end">
          <p className="w-44 border-t border-black pt-0.5 text-center text-[0.9em] text-gray-600">{b.text}</p>
        </div>
      );
    case "rule":
      return <hr className={cn("my-1", line)} />;
    case "text":
      return <p className={cn(b.small && "text-[0.9em]", b.strong && "font-bold")}>{b.text}</p>;
    case "space":
      return <div className="h-1.5" />;
  }
}

const ALIGN = { l: "text-left", r: "text-right", c: "text-center" } as const;

function ReissueDialog({ id, kind, number, onClose, onDone }: { id: string; kind: "guest" | "invoice"; number: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (reason.trim().length < 3) return setError("Give a reason for the correction");
    setBusy(true);
    try {
      const res = await api<{ number: string }>(`/api/bookings/${id}/bills`, { method: "POST", body: { kind, reissueReason: reason.trim() } });
      toast(`${number} replaced by ${res.number}`);
      onDone();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Replace ${number}?`}
      description="Use this after correcting the booking. The new document gets a new number. The old one stays on record, marked as replaced."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={go} loading={busy}>Reissue</Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Reason" htmlFor="ri" required>
          <Input id="ri" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} autoFocus />
        </Field>
        <Notice tone="info">Change the booking first if the amounts were wrong. The reissued document shows the booking as it is now.</Notice>
      </div>
    </Dialog>
  );
}

export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <PrintInner id={id} />
    </Suspense>
  );
}
