import { route } from "@/lib/api";
import { getBooking } from "@/lib/bookings";
import { getSettings } from "@/lib/settings";
import { renderBill } from "@/lib/bill";

export const runtime = "nodejs";

export const GET = route<{ id: string }>(async (req, { params }) => {
  const data = await getBooking(Number(params.id));
  const { property } = await getSettings();
  const bytes = await renderBill({ property, booking: data.booking, payments: data.payments, summary: data.summary, due: data.due });
  const download = req.nextUrl.searchParams.get("download") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="bill-${data.booking.code}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
});
