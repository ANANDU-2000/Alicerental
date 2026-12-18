import type postgres from "postgres";
import { db, lockClientRef, type Tx } from "./db";
import { HttpError, requirePerm } from "./api";
import type { SessionUser } from "./auth";
import { audit } from "./audit";
import { billableUnits, charges, extraGuestCount, paymentSummary, amountDue, type BillingMode, type PaymentLike } from "./pricing";
import { getSettings } from "./settings";
import { todayIST, addDays, daysBetween, formatDate } from "./time";
import { formatINR } from "./money";
import type { NewBooking, EditBooking, NewPayment } from "./schemas";

const METHOD_NAME: Record<string, string> = { cash: "cash", upi: "UPI", bank: "bank transfer", other: "other" };

const MAX_NIGHTS = 60;

export interface BookingRow {
  id: number;
  code: string;
  source: "walk_in" | "reservation";
  room_id: number;
  room_number: string;
  room_floor: number;
  room_status: "active" | "maintenance";
  room_cleaning: "ready" | "needs_cleaning" | "in_progress" | "inspection";
  ac: boolean;
  guest_name: string;
  guest_phone: string | null;
  guest_address: string | null;
  adults: number;
  children: number;
  extra_beds: number;
  id_proof: string | null;
  notes: string | null;
  company_name: string | null;
  company_address: string | null;
  company_contact: string | null;
  company_gstin: string | null;
  check_in: string;
  check_out: string;
  arrival_time: string | null;
  check_in_time: string;
  check_out_time: string;
  status: "confirmed" | "checked_in" | "checked_out" | "cancelled";
  cancel_type: "cancelled" | "no_show" | null;
  billing_mode: BillingMode;
  grace_minutes: number;
  base_occupancy: number;
  rate_paise: number;
  bed_rate_paise: number;
  guest_rate_paise: number;
  units: number;
  room_charge_paise: number;
  bed_charge_paise: number;
  guest_charge_paise: number;
  extra_paise: number;
  extra_note: string | null;
  discount_paise: number;
  cancel_charge_paise: number;
  total_paise: number;
  actual_check_in_at: Date | null;
  actual_check_out_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  created_by_name: string | null;
}

export interface PaymentRow {
  id: number;
  receipt_no: string;
  booking_id: number;
  kind: "advance" | "partial" | "final" | "refund";
  method: "cash" | "upi" | "bank" | "other";
  amount_paise: number;
  status: "received" | "pending" | "not_received";
  reference: string | null;
  note: string | null;
  received_at: Date;
  recorded_by_name: string | null;
  recorded_by_staff: string | null;
  recorded_by_role: "owner" | "staff" | null;
  verified_by_name: string | null;
  verified_by_staff: string | null;
  verified_by_role: "owner" | "staff" | null;
  verified_at: Date | null;
  voided: boolean;
  void_reason: string | null;
}

type Sql = postgres.Sql | Tx;

export const BOOKING_COLUMNS = (sql: Sql) => sql`
  b.id, b.code, b.source, b.room_id, r.number as room_number, r.floor as room_floor, r.status as room_status,
  r.cleaning_status as room_cleaning, b.ac, b.guest_name, b.guest_phone, b.guest_address, b.adults, b.children,
  b.extra_beds, b.id_proof, b.notes, b.company_name, b.company_address, b.company_contact, b.company_gstin,
  b.check_in, b.check_out, to_char(b.arrival_time, 'HH24:MI') as arrival_time,
  to_char(b.check_in_time, 'HH24:MI') as check_in_time, to_char(b.check_out_time, 'HH24:MI') as check_out_time,
  b.status, b.cancel_type, b.billing_mode, b.grace_minutes, b.base_occupancy, b.rate_paise, b.bed_rate_paise,
  b.guest_rate_paise, b.units, b.room_charge_paise, b.bed_charge_paise, b.guest_charge_paise, b.extra_paise,
  b.extra_note, b.discount_paise, b.cancel_charge_paise, b.total_paise, b.actual_check_in_at, b.actual_check_out_at,
  b.cancelled_at, b.cancel_reason, b.created_at, b.updated_at, b.version, cu.name as created_by_name,
  b.id_type, b.id_skip_reason, b.foreign_guest`;

const BOOKING_FROM = (sql: Sql) => sql`from bookings b join rooms r on r.id = b.room_id left join users cu on cu.id = b.created_by`;

function checkStayLength(checkIn: string, checkOut: string) {
  const n = daysBetween(checkIn, checkOut);
  if (n < 1) throw new HttpError(400, "Check-out must be after check-in", "invalid");
  if (n > MAX_NIGHTS) throw new HttpError(400, `A single booking can be at most ${MAX_NIGHTS} nights`, "invalid");
}

interface Snapshot {
  billing_mode: BillingMode;
  grace_minutes: number;
  base_occupancy: number;
  rate_paise: number;
  bed_rate_paise: number;
  guest_rate_paise: number;
  check_in_time: string;
  check_out_time: string;
}

/** Recomputes a booking's charges from its own price snapshot (never from today's prices). */
export function priceBooking(
  s: Snapshot,
  b: { checkIn: string; checkOut: string; adults: number; extraBeds: number; extraPaise: number; discountPaise: number; actualIn?: Date | null; actualOut?: Date | null },
) {
  const units = billableUnits({
    mode: s.billing_mode,
    graceMinutes: s.grace_minutes,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    checkInTime: s.check_in_time,
    checkOutTime: s.check_out_time,
    actualIn: b.actualIn,
    actualOut: b.actualOut,
  });
  const c = charges({
    ratePaise: s.rate_paise,
    units,
    extraBeds: b.extraBeds,
    bedRatePaise: s.bed_rate_paise,
    extraGuests: extraGuestCount(b.adults, s.base_occupancy, b.extraBeds),
    guestRatePaise: s.guest_rate_paise,
    extraPaise: b.extraPaise,
    discountPaise: b.discountPaise,
  });
  return { units, ...c };
}

async function lockRoom(sql: Tx, roomId: number) {
  const [room] = await sql<{ id: number; number: string; rate_ac_paise: number; rate_nonac_paise: number; status: string; archived: boolean; cleaning_status: string }[]>`
    select id, number, rate_ac_paise, rate_nonac_paise, status, archived, cleaning_status from rooms where id = ${roomId} for update`;
  if (!room) throw new HttpError(400, "That room does not exist", "invalid");
  return room;
}

type LockedBooking = Snapshot & {
  id: number; code: string; guest_name: string; status: string; version: number; room_id: number; check_in: string; check_out: string;
  adults: number; children: number; extra_beds: number; extra_paise: number; discount_paise: number; total_paise: number;
  cancel_charge_paise: number; actual_check_in_at: Date | null; ac: boolean;
};

async function lockBooking(sql: Tx, id: number, version?: number): Promise<LockedBooking> {
  const [b] = await sql<LockedBooking[]>`
    select id, code, guest_name, status, version, room_id, check_in, check_out, adults, children, extra_beds,
           extra_paise, discount_paise, total_paise, cancel_charge_paise, actual_check_in_at, ac, billing_mode,
           grace_minutes, base_occupancy, rate_paise, bed_rate_paise, guest_rate_paise,
           to_char(check_in_time, 'HH24:MI') as check_in_time, to_char(check_out_time, 'HH24:MI') as check_out_time
    from bookings where id = ${id} for update`;
  if (!b) throw new HttpError(404, "Booking not found");
  if (version !== undefined && b.version !== version) {
    throw new HttpError(409, "Someone else changed this booking. Reload to see the latest version.", "stale");
  }
  return b;
}

async function paymentsOf(sql: Sql, bookingId: number) {
  return sql<(PaymentLike & { status: "received" | "pending" | "not_received" })[]>`
    select kind, amount_paise, voided, status from payments where booking_id = ${bookingId}`;
}

async function setCleaning(sql: Tx, user: SessionUser | null, roomId: number, to: string, reason: string) {
  const [r] = await sql<{ number: string; cleaning_status: string }[]>`select number, cleaning_status from rooms where id = ${roomId} for update`;
  if (!r || r.cleaning_status === to) return;
  await sql`update rooms set cleaning_status = ${to}, cleaning_at = now(), cleaning_by = ${user?.id ?? null}, updated_at = now(), version = version + 1 where id = ${roomId}`;
  await sql`insert into cleaning_log (room_id, from_status, to_status, reason, by_user) values (${roomId}, ${r.cleaning_status}, ${to}, ${reason}, ${user?.id ?? null})`;
}

function assertCheckInAllowed(b: { check_in: string; check_out: string }, room: { number: string; status: string; cleaning_status: string }) {
  const today = todayIST();
  if (today < b.check_in) throw new HttpError(400, `This booking starts on ${formatDate(b.check_in)}. Change the dates to check in today.`, "early");
  if (today >= b.check_out) throw new HttpError(400, `This booking ended on ${formatDate(b.check_out)}. Change the dates first.`, "late");
  if (room.status === "maintenance") throw new HttpError(409, `Room ${room.number} is under maintenance. Move the guest to another room first.`, "maintenance");
  if (room.cleaning_status !== "ready") throw new HttpError(409, `Room ${room.number} is not marked Ready yet. Finish cleaning and mark it Ready, or move the guest.`, "not_ready");
}

async function doCheckIn(tx: Tx, user: SessionUser, b: { id: number; code: string; guest_name: string; room_id: number; check_in: string; check_out: string }) {
  const [room] = await tx<{ number: string; status: string; cleaning_status: string }[]>`select number, status, cleaning_status from rooms where id = ${b.room_id} for update`;
  assertCheckInAllowed(b, room);
  const [{ busy }] = await tx<{ busy: boolean }[]>`
    select exists(select 1 from bookings where room_id = ${b.room_id} and status = 'checked_in' and id <> ${b.id}) as busy`;
  if (busy) throw new HttpError(409, "Another guest is still checked in to this room. Check them out first.", "occupied");
  // Guest ID: asked for at every check-in. Staff may skip it with a short reason, which is logged.
  const [idState] = await tx<{ ids: number; skip: string | null; foreign: boolean }[]>`
    select (select count(*) from files f where f.kind = 'guest_id' and f.ref_id = ${b.id} and f.deleted_at is null)::int as ids,
           id_skip_reason as skip, foreign_guest as foreign
    from bookings where id = ${b.id}`;
  if (!idState.skip) {
    if (idState.ids === 0) throw new HttpError(409, "Add a photo of the guest's ID, or give a reason to skip it", "id_required");
    if (idState.foreign && idState.ids < 2) throw new HttpError(409, "For a foreign guest, add photos of the passport and the visa, or give a reason to skip", "id_required");
  }
  await tx`update bookings set status = 'checked_in', actual_check_in_at = now(), updated_by = ${user.id}, updated_at = now(), version = version + 1 where id = ${b.id}`;
  const idNote = idState.skip ? ` · without ID (${idState.skip})` : ` · ID added (${idState.ids} file${idState.ids === 1 ? "" : "s"})`;
  await audit(tx, user, { action: "booking.checked_in", entity: "booking", entityId: b.id, bookingId: b.id, detail: `${b.code} · ${b.guest_name} checked in to room ${room.number}${idNote}`, after: { status: "checked_in", idSkipped: !!idState.skip } });
}

export async function createBooking(user: SessionUser, input: NewBooking) {
  const sql = db();
  const today = todayIST();
  checkStayLength(input.checkIn, input.checkOut);
  if (input.checkIn < addDays(today, -1) && user.role !== "owner") {
    throw new HttpError(400, "Check-in date is in the past. Only the owner can enter past bookings.", "invalid");
  }
  if (input.advance) requirePerm(user, "payments", "create");
  if (input.checkInNow) requirePerm(user, "checkin", "edit");
  return sql.begin(async (tx) => {
    if (input.clientRef) {
      await lockClientRef(tx, input.clientRef);
      const [existing] = await tx<{ id: number; code: string }[]>`select id, code from bookings where client_ref = ${input.clientRef}`;
      if (existing) return { id: existing.id, code: existing.code, duplicate: true };
    }
    const room = await lockRoom(tx, input.roomId);
    if (room.archived) throw new HttpError(409, `Room ${room.number} is archived`, "archived");
    if (room.status !== "active") throw new HttpError(409, `Room ${room.number} is under maintenance`, "maintenance");
    const { stay, pricing } = await getSettings(tx);
    const roomRate = input.ac ? room.rate_ac_paise : room.rate_nonac_paise;
    const rate = input.ratePaise ?? roomRate;
    if (rate !== roomRate && user.role !== "owner" && !(user.permissions?.pricing ?? []).includes("edit")) {
      throw new HttpError(403, `Only someone allowed to change prices can use a price other than ${formatINR(roomRate)}`, "forbidden");
    }
    const snap: Snapshot = {
      billing_mode: stay.billingMode,
      grace_minutes: stay.graceMinutes,
      base_occupancy: pricing.baseOccupancy,
      rate_paise: rate,
      bed_rate_paise: pricing.extraBedPaise,
      guest_rate_paise: pricing.extraGuestPaise,
      check_in_time: stay.checkInTime,
      check_out_time: stay.checkOutTime,
    };
    const c = priceBooking(snap, { checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults, extraBeds: input.extraBeds, extraPaise: input.extraPaise, discountPaise: input.discountPaise });
    if (input.advance && input.advance.amountPaise > c.total) throw new HttpError(400, "Advance is more than the booking total", "invalid");
    const [b] = await tx<{ id: number; code: string }[]>`
      insert into bookings (client_ref, source, room_id, ac, guest_name, guest_phone, guest_address, adults, children, extra_beds,
        id_proof, notes, company_name, company_address, company_contact, company_gstin, check_in, check_out, arrival_time,
        check_in_time, check_out_time, billing_mode, grace_minutes, base_occupancy, rate_paise, bed_rate_paise, guest_rate_paise,
        units, room_charge_paise, bed_charge_paise, guest_charge_paise, extra_paise, extra_note, discount_paise, total_paise,
        created_by, updated_by)
      values (${input.clientRef ?? null}, ${input.source}, ${room.id}, ${input.ac}, ${input.guestName}, ${input.guestPhone},
        ${input.guestAddress}, ${input.adults}, ${input.children}, ${input.extraBeds}, ${input.idProof}, ${input.notes},
        ${input.companyName}, ${input.companyAddress}, ${input.companyContact}, ${input.companyGstin}, ${input.checkIn},
        ${input.checkOut}, ${input.arrivalTime}, ${snap.check_in_time}, ${snap.check_out_time}, ${snap.billing_mode},
        ${snap.grace_minutes}, ${snap.base_occupancy}, ${rate}, ${snap.bed_rate_paise}, ${snap.guest_rate_paise},
        ${c.units}, ${c.roomCharge}, ${c.bedCharge}, ${c.guestCharge}, ${c.extra}, ${input.extraNote}, ${c.discount},
        ${c.total}, ${user.id}, ${user.id})
      returning id, code`;
    await audit(tx, user, {
      action: "booking.created",
      entity: "booking",
      entityId: b.id,
      bookingId: b.id,
      detail: `${b.code} · Room ${room.number} ${input.ac ? "AC" : "Non-AC"} · ${input.guestName} · ${formatDate(input.checkIn)} to ${formatDate(input.checkOut)} · ${formatINR(c.total)}${rate !== roomRate ? ` · special price ${formatINR(rate)} (room price ${formatINR(roomRate)})` : ""}`,
      after: { room: room.number, ac: input.ac, checkIn: input.checkIn, checkOut: input.checkOut, total: c.total, rate },
    });
    if (input.advance) {
      const a = input.advance;
      if (a.method === "cash" && !a.verified) throw new HttpError(400, "Record cash only once it is in hand", "invalid");
      const status = a.verified ? "received" : "pending";
      const [p] = await tx<{ id: number; receipt_no: string }[]>`
        insert into payments (booking_id, kind, method, amount_paise, status, reference, recorded_by, verified_by, verified_at)
        values (${b.id}, 'advance', ${a.method}, ${a.amountPaise}, ${status}, ${a.reference}, ${user.id},
                ${a.verified ? user.id : null}, ${a.verified ? new Date() : null})
        returning id, receipt_no`;
      await audit(tx, user, { action: "payment.recorded", entity: "payment", entityId: p.id, bookingId: b.id, detail: `${b.code} · Advance ${formatINR(a.amountPaise)} by ${METHOD_NAME[a.method] ?? a.method}${status === "pending" ? " (waiting for verification)" : ""} · ${p.receipt_no}`, after: { amount: a.amountPaise, method: a.method, status } });
    }
    if (input.checkInNow) {
      if (input.idSkipReason) await tx`update bookings set id_skip_reason = ${input.idSkipReason} where id = ${b.id}`;
      await doCheckIn(tx, user, { id: b.id, code: b.code, guest_name: input.guestName, room_id: room.id, check_in: input.checkIn, check_out: input.checkOut });
    }
    return { id: b.id, code: b.code, duplicate: false };
  });
}

export async function updateBooking(user: SessionUser, id: number, input: EditBooking) {
  checkStayLength(input.checkIn, input.checkOut);
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, input.version);
    if (b.status === "checked_out" || b.status === "cancelled") {
      throw new HttpError(409, "This booking is closed and can no longer be changed", "closed");
    }
    if (b.status === "checked_in" && input.checkIn !== b.check_in) {
      throw new HttpError(400, "The guest has already checked in, so the check-in date cannot change", "invalid");
    }
    let rate = input.ratePaise;
    const roomChanged = input.roomId !== b.room_id;
    const room = await lockRoom(tx, input.roomId);
    if (roomChanged) {
      if (room.archived) throw new HttpError(409, `Room ${room.number} is archived`, "archived");
      if (room.status !== "active") throw new HttpError(409, `Room ${room.number} is under maintenance`, "maintenance");
    }
    const priceChanged = rate !== b.rate_paise;
    if (priceChanged) {
      const roomRate = input.ac ? room.rate_ac_paise : room.rate_nonac_paise;
      if (rate !== roomRate && user.role !== "owner" && !(user.permissions?.pricing ?? []).includes("edit")) {
        throw new HttpError(403, "Only someone allowed to change prices can set a special price", "forbidden");
      }
    }
    if (b.status === "checked_in" && roomChanged) {
      const [{ busy }] = await tx<{ busy: boolean }[]>`select exists(select 1 from bookings where room_id = ${input.roomId} and status = 'checked_in') as busy`;
      if (busy) throw new HttpError(409, `Room ${room.number} has a guest checked in`, "occupied");
    }
    const snap: Snapshot = { ...b, rate_paise: rate };
    const c = priceBooking(snap, { checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults, extraBeds: input.extraBeds, extraPaise: input.extraPaise, discountPaise: input.discountPaise });
    const [before] = await tx<Record<string, unknown>[]>`
      select room_id, ac, guest_name, guest_phone, adults, children, extra_beds, check_in, check_out, rate_paise, extra_paise, discount_paise, total_paise,
             company_name, company_gstin from bookings where id = ${id}`;
    await tx`
      update bookings set room_id = ${input.roomId}, ac = ${input.ac}, guest_name = ${input.guestName}, guest_phone = ${input.guestPhone},
        guest_address = ${input.guestAddress}, adults = ${input.adults}, children = ${input.children}, extra_beds = ${input.extraBeds},
        id_proof = ${input.idProof}, notes = ${input.notes}, company_name = ${input.companyName}, company_address = ${input.companyAddress},
        company_contact = ${input.companyContact}, company_gstin = ${input.companyGstin}, arrival_time = ${input.arrivalTime},
        check_in = ${input.checkIn}, check_out = ${input.checkOut}, rate_paise = ${rate}, units = ${c.units},
        room_charge_paise = ${c.roomCharge}, bed_charge_paise = ${c.bedCharge}, guest_charge_paise = ${c.guestCharge},
        extra_paise = ${c.extra}, extra_note = ${input.extraNote}, discount_paise = ${c.discount}, total_paise = ${c.total},
        updated_by = ${user.id}, updated_at = now(), version = version + 1
      where id = ${id}`;
    if (b.status === "checked_in" && roomChanged) {
      await setCleaning(tx, user, b.room_id, "needs_cleaning", `Guest moved to room ${room.number}`);
    }
    const [after] = await tx<Record<string, unknown>[]>`
      select room_id, ac, guest_name, guest_phone, adults, children, extra_beds, check_in, check_out, rate_paise, extra_paise, discount_paise, total_paise,
             company_name, company_gstin from bookings where id = ${id}`;
    const changedKeys = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
    const parts: string[] = [];
    if (changedKeys.includes("check_in") || changedKeys.includes("check_out")) parts.push(`dates ${formatDate(input.checkIn)} to ${formatDate(input.checkOut)}`);
    if (roomChanged) parts.push(`moved to room ${room.number}`);
    if (changedKeys.includes("ac")) parts.push(input.ac ? "now AC" : "now Non-AC");
    if (changedKeys.includes("total_paise")) parts.push(`total ${formatINR(b.total_paise)} → ${formatINR(c.total)}`);
    await audit(tx, user, {
      action: "booking.updated",
      entity: "booking",
      entityId: id,
      bookingId: id,
      detail: `${b.code} updated${parts.length ? ": " + parts.join(", ") : changedKeys.length ? ": guest details" : ""}`,
      before: Object.fromEntries(changedKeys.map((k) => [k, before[k]])),
      after: Object.fromEntries(changedKeys.map((k) => [k, after[k]])),
    });
    return { id };
  });
}

const ID_NAME: Record<string, string> = { aadhaar: "Aadhaar", passport: "Passport", driving_licence: "Driving licence", voter_id: "Voter ID", other: "ID" };

export interface CheckInOptions { idType?: string | null; idLast4?: string | null; idSkipReason?: string | null; foreignGuest?: boolean }

export async function checkIn(user: SessionUser, id: number, version: number, opts: CheckInOptions = {}) {
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, version);
    if (b.status !== "confirmed") throw new HttpError(409, "Only a confirmed booking can be checked in", "state");
    const idProof = opts.idType && opts.idLast4 ? `${ID_NAME[opts.idType] ?? "ID"} xx${opts.idLast4}` : null;
    await tx`
      update bookings set
        id_type = coalesce(${opts.idType ?? null}, id_type),
        id_proof = coalesce(${idProof}, id_proof),
        id_skip_reason = ${opts.idSkipReason ?? null},
        foreign_guest = coalesce(${opts.foreignGuest ?? null}, foreign_guest)
      where id = ${id}`;
    await doCheckIn(tx, user, b);
    return { id };
  });
}

/** Works out the final bill for a check-out happening now. Pure read. */
export async function checkoutQuote(sql: Sql, id: number, now = new Date()) {
  const [b] = await sql<LockedBooking[]>`
    select id, code, guest_name, status, version, room_id, check_in, check_out, adults, children, extra_beds,
           extra_paise, discount_paise, total_paise, cancel_charge_paise, actual_check_in_at, ac, billing_mode,
           grace_minutes, base_occupancy, rate_paise, bed_rate_paise, guest_rate_paise, units,
           to_char(check_in_time, 'HH24:MI') as check_in_time, to_char(check_out_time, 'HH24:MI') as check_out_time
    from bookings where id = ${id}`;
  if (!b) throw new HttpError(404, "Booking not found");
  const today = todayIST(now);
  // Early departure shortens the stay; late departure extends it to today.
  const newCheckOut = today > b.check_in ? today : addDays(b.check_in, 1);
  const c = priceBooking(b, { checkIn: b.check_in, checkOut: newCheckOut, adults: b.adults, extraBeds: b.extra_beds, extraPaise: b.extra_paise, discountPaise: b.discount_paise, actualIn: b.actual_check_in_at, actualOut: now });
  const summary = paymentSummary(c.total, await paymentsOf(sql, id));
  return {
    status: b.status,
    version: b.version,
    plannedCheckOut: b.check_out,
    checkOut: newCheckOut,
    plannedUnits: (b as unknown as { units: number }).units,
    units: c.units,
    billingMode: b.billing_mode,
    previousTotal: b.total_paise,
    total: c.total,
    charges: c,
    paid: summary.paid,
    pending: summary.pending,
    balance: summary.balance,
  };
}

export async function checkOut(user: SessionUser, id: number, version: number, allowBalance: boolean) {
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, version);
    if (b.status !== "checked_in") throw new HttpError(409, "Only a checked-in guest can be checked out", "state");
    const q = await checkoutQuote(tx, id);
    if (q.balance > 0 && !allowBalance) {
      throw new HttpError(409, `${formatINR(q.balance)} is still unpaid`, "balance_due");
    }
    await tx`update bookings set status = 'checked_out', actual_check_out_at = now(), check_out = ${q.checkOut},
             units = ${q.units}, room_charge_paise = ${q.charges.roomCharge}, bed_charge_paise = ${q.charges.bedCharge},
             guest_charge_paise = ${q.charges.guestCharge}, total_paise = ${q.total},
             updated_by = ${user.id}, updated_at = now(), version = version + 1 where id = ${id}`;
    await setCleaning(tx, user, b.room_id, "needs_cleaning", `${b.code} checked out`);
    const changed = q.units !== q.plannedUnits ? ` · billed ${q.units} ${q.billingMode === "nights" ? "night(s)" : "day(s)"} instead of ${q.plannedUnits}` : "";
    await audit(tx, user, {
      action: "booking.checked_out",
      entity: "booking",
      entityId: id,
      bookingId: id,
      detail: `${b.code} · ${b.guest_name} checked out${changed}${q.balance > 0 ? ` · ${formatINR(q.balance)} unpaid` : ""}`,
      before: { status: "checked_in", total: b.total_paise, check_out: b.check_out },
      after: { status: "checked_out", total: q.total, check_out: q.checkOut },
    });
    return { id, balance: q.balance };
  });
}

export async function cancelBooking(user: SessionUser, id: number, version: number, type: "cancelled" | "no_show", reason: string | null, chargePaise: number) {
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, version);
    if (b.status !== "confirmed") throw new HttpError(409, "Only a booking that has not checked in can be cancelled", "state");
    if (chargePaise > b.total_paise) throw new HttpError(400, "Cancellation charge cannot be more than the booking total", "invalid");
    if (type === "no_show" && todayIST() < b.check_in) throw new HttpError(400, "A guest can only be marked as a no-show on or after the arrival date", "invalid");
    await tx`update bookings set status = 'cancelled', cancel_type = ${type}, cancelled_at = now(), cancel_reason = ${reason},
             cancel_charge_paise = ${chargePaise}, updated_by = ${user.id}, updated_at = now(), version = version + 1
             where id = ${id}`;
    await audit(tx, user, {
      action: type === "no_show" ? "booking.no_show" : "booking.cancelled",
      entity: "booking",
      entityId: id,
      bookingId: id,
      detail: `${b.code} · ${b.guest_name} ${type === "no_show" ? "did not arrive (no-show)" : "cancelled"}${chargePaise ? ` · charge ${formatINR(chargePaise)}` : ""}${reason ? ` · ${reason}` : ""}`,
      before: { status: b.status },
      after: { status: "cancelled", type, charge: chargePaise },
    });
    return { id };
  });
}

export async function addPayment(user: SessionUser, bookingId: number, p: NewPayment) {
  if (p.kind === "refund") requirePerm(user, "refunds", "create");
  else requirePerm(user, "payments", "create");
  if (p.method === "cash" && !p.verified) throw new HttpError(400, "Record cash only once it is in hand", "invalid");
  if (p.kind === "refund" && !p.verified) throw new HttpError(400, "Record a refund only once it has been paid to the guest", "invalid");
  return db().begin(async (tx) => {
    if (p.clientRef) {
      await lockClientRef(tx, p.clientRef);
      const [dup] = await tx<{ id: number; receipt_no: string }[]>`select id, receipt_no from payments where client_ref = ${p.clientRef}`;
      if (dup) return { id: dup.id, receiptNo: dup.receipt_no, duplicate: true };
    }
    const b = await lockBooking(tx, bookingId);
    const s = paymentSummary(amountDue(b), await paymentsOf(tx, bookingId));
    if (p.kind === "refund" && p.amountPaise > s.paid) {
      throw new HttpError(400, `Refund cannot be more than the ${formatINR(s.paid)} received`, "invalid");
    }
    if (p.kind !== "refund" && b.status === "cancelled" && p.amountPaise > Math.max(0, s.balance)) {
      throw new HttpError(400, "This booking is cancelled. Only the cancellation charge can be collected.", "invalid");
    }
    if (p.kind !== "refund") {
      const open = Math.max(0, s.balance - s.pending);
      if (p.amountPaise > open) {
        const waiting = s.pending > 0 ? ` (${formatINR(s.pending)} is already waiting to be checked)` : "";
        throw new HttpError(
          400,
          open === 0
            ? `Nothing more is due on this booking${waiting}. Change the bill first if the guest owes more.`
            : `Only ${formatINR(open)} is still due${waiting}. Enter that amount, or change the bill first if the guest owes more.`,
          "overpayment",
        );
      }
    }
    const status = p.verified ? "received" : "pending";
    const [row] = await tx<{ id: number; receipt_no: string }[]>`
      insert into payments (client_ref, booking_id, kind, method, amount_paise, status, reference, note, recorded_by, verified_by, verified_at)
      values (${p.clientRef ?? null}, ${bookingId}, ${p.kind}, ${p.method}, ${p.amountPaise}, ${status}, ${p.reference}, ${p.note},
              ${user.id}, ${p.verified ? user.id : null}, ${p.verified ? new Date() : null})
      returning id, receipt_no`;
    await tx`update bookings set updated_at = now(), version = version + 1 where id = ${bookingId}`;
    const label = p.kind === "refund" ? "Refund paid" : `${p.kind[0].toUpperCase()}${p.kind.slice(1)} payment`;
    await audit(tx, user, {
      action: p.kind === "refund" ? "payment.refunded" : "payment.recorded",
      entity: "payment",
      entityId: row.id,
      bookingId,
      detail: `${b.code} · ${label} ${formatINR(p.amountPaise)} by ${METHOD_NAME[p.method] ?? p.method}${status === "pending" ? " (waiting for verification)" : ""} · ${row.receipt_no}`,
      after: { kind: p.kind, method: p.method, amount: p.amountPaise, status, reference: p.reference },
    });
    return { id: row.id, receiptNo: row.receipt_no, duplicate: false };
  });
}

/** Staff confirm a pending UPI/bank payment arrived, or that it never did. */
export async function verifyPayment(user: SessionUser, paymentId: number, received: boolean) {
  return db().begin(async (tx) => {
    const [p] = await tx<{ id: number; booking_id: number; status: string; voided: boolean; amount_paise: number; method: string; receipt_no: string }[]>`
      select id, booking_id, status, voided, amount_paise, method, receipt_no from payments where id = ${paymentId} for update`;
    if (!p) throw new HttpError(404, "Payment not found");
    if (p.voided) throw new HttpError(409, "This payment was voided");
    if (p.status !== "pending") throw new HttpError(409, "This payment has already been checked", "state");
    const to = received ? "received" : "not_received";
    await tx`update payments set status = ${to}, verified_by = ${user.id}, verified_at = now() where id = ${paymentId}`;
    await tx`update bookings set updated_at = now(), version = version + 1 where id = ${p.booking_id}`;
    await audit(tx, user, {
      action: received ? "payment.verified" : "payment.not_received",
      entity: "payment",
      entityId: paymentId,
      bookingId: p.booking_id,
      detail: `${p.receipt_no} · ${formatINR(p.amount_paise)} ${METHOD_NAME[p.method] ?? p.method} ${received ? "confirmed received" : "marked as not received"}`,
      before: { status: "pending" },
      after: { status: to },
    });
    return { id: paymentId, status: to };
  });
}

export async function voidPayment(user: SessionUser, paymentId: number, reason: string) {
  return db().begin(async (tx) => {
    const [p] = await tx<{ id: number; booking_id: number; voided: boolean; amount_paise: number; kind: string; receipt_no: string; method: string }[]>`
      select id, booking_id, voided, amount_paise, kind, receipt_no, method from payments where id = ${paymentId} for update`;
    if (!p) throw new HttpError(404, "Payment not found");
    if (p.voided) throw new HttpError(409, "This payment is already voided");
    await tx`update payments set voided = true, void_reason = ${reason}, voided_by = ${user.id}, voided_at = now() where id = ${paymentId}`;
    await tx`update bookings set updated_at = now(), version = version + 1 where id = ${p.booking_id}`;
    await audit(tx, user, {
      action: "payment.voided",
      entity: "payment",
      entityId: paymentId,
      bookingId: p.booking_id,
      detail: `${p.receipt_no} · Voided ${p.kind} ${formatINR(p.amount_paise)} ${METHOD_NAME[p.method] ?? p.method}: ${reason}`,
      before: { voided: false },
      after: { voided: true, reason },
    });
    return { id: paymentId };
  });
}

export async function getBooking(id: number) {
  const sql = db();
  const [b] = await sql<BookingRow[]>`select ${BOOKING_COLUMNS(sql)} ${BOOKING_FROM(sql)} where b.id = ${id}`;
  if (!b) throw new HttpError(404, "Booking not found");
  const payments = await sql<PaymentRow[]>`
    select p.id, p.receipt_no, p.booking_id, p.kind, p.method, p.amount_paise, p.status, p.reference, p.note, p.received_at,
           u.name as recorded_by_name, u.staff_id as recorded_by_staff, u.role as recorded_by_role,
           v.name as verified_by_name, v.staff_id as verified_by_staff, v.role as verified_by_role, p.verified_at,
           p.voided, p.void_reason
    from payments p left join users u on u.id = p.recorded_by left join users v on v.id = p.verified_by
    where p.booking_id = ${id} order by p.received_at, p.id`;
  const activity = await sql<{ id: number; at: Date; action: string; detail: string; user_name: string | null; staff_id: string | null }[]>`
    select id, at, action, detail, user_name, staff_id from activity where booking_id = ${id} order by at desc, id desc limit 50`;
  const bills = await sql<{ id: number; number: string; kind: string; issued_at: Date; superseded_at: Date | null }[]>`
    select id, number, kind, issued_at, superseded_at from bills where booking_id = ${id} order by issued_at desc`;
  const summary = paymentSummary(amountDue(b), payments);
  return { booking: b, payments, summary, activity, bills, due: amountDue(b) };
}

/** Bookings with their paid amounts, for lists. */
export async function listBookings(where: postgres.PendingQuery<postgres.Row[]>, order: postgres.PendingQuery<postgres.Row[]>, limit = 200) {
  const sql = db();
  return sql<(BookingRow & { paid_paise: number; pending_paise: number })[]>`
    select x.*, coalesce(p.paid, 0)::int as paid_paise, coalesce(p.pending, 0)::int as pending_paise from (select ${BOOKING_COLUMNS(sql)} ${BOOKING_FROM(sql)} where ${where}) x
    left join (
      select booking_id,
             sum(case when status <> 'received' then 0 when kind = 'refund' then -amount_paise else amount_paise end) as paid,
             sum(case when status = 'pending' and kind <> 'refund' then amount_paise else 0 end) as pending
      from payments where not voided group by booking_id
    ) p on p.booking_id = x.id
    ${order} limit ${limit}`;
}

export interface BalanceRow {
  id: number;
  code: string;
  guest_name: string;
  guest_phone: string | null;
  room_number: string;
  status: BookingRow["status"];
  check_in: string;
  check_out: string;
  due: number;
  paid: number;
  balance: number;
}

/**
 * Bookings whose money is not settled. `stage` picks guests who have arrived or left
 * (money owed now), upcoming confirmed stays, or refunds owed back to guests.
 */
export async function balances(stage: "owed" | "upcoming" | "refunds") {
  const sql = db();
  const cond =
    stage === "owed" ? sql`x.status in ('checked_in', 'checked_out', 'cancelled') and x.balance > 0`
    : stage === "upcoming" ? sql`x.status = 'confirmed' and x.balance > 0`
    : sql`x.balance < 0`;
  return sql<BalanceRow[]>`
    select * from (
      select b.id, b.code, b.guest_name, b.guest_phone, r.number as room_number, b.status, b.check_in, b.check_out,
             (case when b.status = 'cancelled' then b.cancel_charge_paise else b.total_paise end) as due,
             coalesce(p.paid, 0)::int as paid,
             ((case when b.status = 'cancelled' then b.cancel_charge_paise else b.total_paise end) - coalesce(p.paid, 0))::int as balance
      from bookings b join rooms r on r.id = b.room_id
      left join (
        select booking_id, sum(case when kind = 'refund' then -amount_paise else amount_paise end) as paid
        from payments where not voided and status = 'received' group by booking_id
      ) p on p.booking_id = b.id
    ) x where ${cond} order by x.check_in`;
}

export { setCleaning };
