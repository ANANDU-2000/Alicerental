/**
 * WhatsApp click-to-chat. Staff review the prepared message in WhatsApp and press send
 * themselves; nothing is sent automatically.
 */
import { formatINR } from "./money";
import { formatDate } from "./time";

/** Indian 10-digit mobile numbers get the 91 country code. */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const d = phone.replace(/\D/g, "");
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

export function waLink(phone: string | null | undefined, text: string): string {
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

interface B {
  code: string;
  guest_name: string;
  room_number: string;
  ac: boolean;
  check_in: string;
  check_out: string;
  check_in_time: string;
  check_out_time: string;
  adults: number;
  children: number;
}

export function confirmationText(property: { name: string; phone?: string; address?: string }, b: B, total: number, paid: number) {
  const lines = [
    `Dear ${b.guest_name},`,
    ``,
    `Your booking at ${property.name} is confirmed.`,
    ``,
    `Booking ID: ${b.code}`,
    `Room: ${b.room_number} (${b.ac ? "AC" : "Non-AC"})`,
    `Check-in: ${formatDate(b.check_in, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, from ${b.check_in_time}`,
    `Check-out: ${formatDate(b.check_out, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, by ${b.check_out_time}`,
    `Guests: ${b.adults} adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""}`,
    `Total: ${formatINR(total)}`,
    paid > 0 ? `Paid so far: ${formatINR(paid)}` : ``,
    paid < total ? `Balance at check-in/out: ${formatINR(total - paid)}` : `Fully paid`,
    ``,
    property.address ? `Address: ${property.address}` : ``,
    property.phone ? `Contact: ${property.phone}` : ``,
    `We look forward to your stay.`,
  ];
  return lines.filter((l, i, a) => !(l === "" && (a[i - 1] === "" || i === a.length - 1))).join("\n");
}

/** A short, polite payment reminder. Only the name, room and amount: nothing private. */
export function reminderText(propertyName: string, guestName: string, room: string, balance: number, upiId?: string | null) {
  const first = guestName.trim().split(/\s+/)[0] || guestName;
  const pay = upiId ? `You can pay at the desk, or by UPI to ${upiId}.` : "You can pay at the desk by cash or UPI.";
  return `Hello ${first}, a gentle reminder from ${propertyName}: the balance for your stay in room ${room} is ${formatINR(balance)}. ${pay} Thank you!`;
}
