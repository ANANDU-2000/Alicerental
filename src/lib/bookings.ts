import type postgres from "postgres";
import { db, type Tx } from "./db";
import { HttpError } from "./api";
import type { SessionUser } from "./auth";
import { billableUnits, charges, paymentSummary, amountDue, type BillingMode } from "./pricing";
import { getSettings, type StaySettings } from "./settings";
import { todayIST, addDays, daysBetween, formatDate } from "./time";
import { formatINR } from "./money";
import type { NewBooking, EditBooking, NewPayment } from "./schemas";

const MAX_NIGHTS = 60;

export interface BookingRow {
  id: number;
  code: string;
  room_id: number;
  room_number: string;
  room_floor: number;
  room_type: "AC" | "NON_AC";
  guest_name: string;
  guest_phone: string | null;
  guest_address: string | null;
  guest_count: number;
  id_proof: string | null;
  notes: string | null;
  check_in: string;
  check_out: string;
  check_in_time: string;
  check_out_time: string;
  status: "confirmed" | "checked_in" | "checked_out" | "cancelled";
  billing_mode: BillingMode;
  rate_paise: number;
  units: number;
  room_charge_paise: number;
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
  booking_id: number;
  kind: "advance" | "partial" | "final" | "refund";
  method: "cash" | "upi" | "bank";
  amount_paise: number;
  reference: string | null;
  note: string | null;
  received_at: Date;
  recorded_by_name: string | null;
  voided: boolean;
  void_reason: string | null;
}

type Sql = postgres.Sql | Tx;

const BOOKING_SELECT = (sql: Sql) => sql`
  select b.id, b.code, b.room_id, r.number as room_number, r.floor as room_floor, r.type as room_type,
         b.guest_name, b.guest_phone, b.guest_address, b.guest_count, b.id_proof, b.notes,
         b.check_in, b.check_out, to_char(b.check_in_time, 'HH24:MI') as check_in_time,
         to_char(b.check_out_time, 'HH24:MI') as check_out_time, b.status, b.billing_mode,
         b.rate_paise, b.units, b.room_charge_paise, b.extra_paise, b.extra_note, b.discount_paise,
         b.cancel_charge_paise, b.total_paise, b.actual_check_in_at, b.actual_check_out_at,
         b.cancelled_at, b.cancel_reason, b.created_at, b.updated_at, b.version,
         cu.name as created_by_name
  from bookings b
  join rooms r on r.id = b.room_id
  left join users cu on cu.id = b.created_by`;

async function log(sql: Sql, userId: number, action: string, bookingId: number | null, detail: string) {
  await sql`insert into activity (user_id, action, booking_id, detail) values (${userId}, ${action}, ${bookingId}, ${detail})`;
}

function checkStayLength(checkIn: string, checkOut: string) {
  const n = daysBetween(checkIn, checkOut);
  if (n < 1) throw new HttpError(400, "Check-out must be after check-in", "invalid");
  if (n > MAX_NIGHTS) throw new HttpError(400, `A single booking can be at most ${MAX_NIGHTS} nights`, "invalid");
}

function stayUnits(stay: StaySettings, mode: BillingMode, b: { checkIn: string; checkOut: string; checkInTime: string; checkOutTime: string; actualIn?: Date | null; actualOut?: Date | null }) {
  return billableUnits({ mode, graceMinutes: stay.graceMinutes, ...b });
}

async function lockRoom(sql: Tx, roomId: number) {
  const [room] = await sql<{ id: number; number: string; rate_paise: number; status: string }[]>`
    select id, number, rate_paise, status from rooms where id = ${roomId} for update`;
  if (!room) throw new HttpError(400, "That room does not exist", "invalid");
  return room;
}

async function lockBooking(sql: Tx, id: number, version?: number) {
  const [b] = await sql<{ id: number; status: string; version: number; room_id: number; check_in: string; check_out: string; billing_mode: BillingMode; rate_paise: number; extra_paise: number; discount_paise: number; check_in_time: string; check_out_time: string; actual_check_in_at: Date | null; total_paise: number; cancel_charge_paise: number; code: string; guest_name: string }[]>`
    select id, status, version, room_id, check_in, check_out, billing_mode, rate_paise, extra_paise,
           discount_paise, to_char(check_in_time, 'HH24:MI') as check_in_time,
           to_char(check_out_time, 'HH24:MI') as check_out_time, actual_check_in_at, total_paise,
           cancel_charge_paise, code, guest_name
    from bookings where id = ${id} for update`;
  if (!b) throw new HttpError(404, "Booking not found");
  if (version !== undefined && b.version !== version) {
    throw new HttpError(409, "Someone else changed this booking. Reload to see the latest version.", "stale");
  }
  return b;
}

export async function createBooking(user: SessionUser, input: NewBooking) {
  const sql = db();
  const today = todayIST();
  checkStayLength(input.checkIn, input.checkOut);
  if (input.checkIn < addDays(today, -1) && user.role !== "owner") {
    throw new HttpError(400, "Check-in date is in the past. Only the owner can enter past bookings.", "invalid");
  }
  return sql.begin(async (tx) => {
    if (input.clientRef) {
      const [existing] = await tx<{ id: number }[]>`select id from bookings where client_ref = ${input.clientRef}`;
      if (existing) return { id: existing.id, duplicate: true };
    }
    const room = await lockRoom(tx, input.roomId);
    if (room.status !== "active") throw new HttpError(409, `Room ${room.number} is under maintenance`, "maintenance");
    const { stay } = await getSettings(tx);
    const rate = input.ratePaise ?? room.rate_paise;
    const units = stayUnits(stay, stay.billingMode, { checkIn: input.checkIn, checkOut: input.checkOut, checkInTime: stay.checkInTime, checkOutTime: stay.checkOutTime });
    const c = charges({ ratePaise: rate, units, extraPaise: input.extraPaise, discountPaise: input.discountPaise });
    const [b] = await tx<{ id: number; code: string }[]>`
      insert into bookings (client_ref, room_id, guest_name, guest_phone, guest_address, guest_count, id_proof, notes,
        check_in, check_out, check_in_time, check_out_time, billing_mode, rate_paise, units, room_charge_paise,
        extra_paise, extra_note, discount_paise, total_paise, created_by, updated_by)
      values (${input.clientRef ?? null}, ${room.id}, ${input.guestName}, ${input.guestPhone}, ${input.guestAddress},
        ${input.guestCount}, ${input.idProof}, ${input.notes}, ${input.checkIn}, ${input.checkOut},
        ${stay.checkInTime}, ${stay.checkOutTime}, ${stay.billingMode}, ${rate}, ${units}, ${c.roomCharge},
        ${c.extra}, ${input.extraNote}, ${c.discount}, ${c.total}, ${user.id}, ${user.id})
      returning id, code`;
    await log(tx, user.id, "booking.created", b.id, `${b.code} · Room ${room.number} · ${input.guestName} · ${formatDate(input.checkIn)} to ${formatDate(input.checkOut)}${rate !== room.rate_paise ? ` · rate ${formatINR(rate)} (room rate ${formatINR(room.rate_paise)})` : ""}`);
    if (input.advance) {
      await tx`insert into payments (booking_id, kind, method, amount_paise, reference, recorded_by)
               values (${b.id}, 'advance', ${input.advance.method}, ${input.advance.amountPaise}, ${input.advance.reference}, ${user.id})`;
      await log(tx, user.id, "payment.recorded", b.id, `Advance ${formatINR(input.advance.amountPaise)} by ${input.advance.method.toUpperCase()}`);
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
    if (input.roomId !== b.room_id) {
      const room = await lockRoom(tx, input.roomId);
      if (room.status !== "active") throw new HttpError(409, `Room ${room.number} is under maintenance`, "maintenance");
    }
    const { stay } = await getSettings(tx);
    const units = stayUnits(stay, b.billing_mode, { checkIn: input.checkIn, checkOut: input.checkOut, checkInTime: b.check_in_time, checkOutTime: b.check_out_time });
    const c = charges({ ratePaise: input.ratePaise, units, extraPaise: input.extraPaise, discountPaise: input.discountPaise });
    await tx`
      update bookings set room_id = ${input.roomId}, guest_name = ${input.guestName}, guest_phone = ${input.guestPhone},
        guest_address = ${input.guestAddress}, guest_count = ${input.guestCount}, id_proof = ${input.idProof},
        notes = ${input.notes}, check_in = ${input.checkIn}, check_out = ${input.checkOut}, rate_paise = ${input.ratePaise},
        units = ${units}, room_charge_paise = ${c.roomCharge}, extra_paise = ${c.extra}, extra_note = ${input.extraNote},
        discount_paise = ${c.discount}, total_paise = ${c.total}, updated_by = ${user.id}, updated_at = now(),
        version = version + 1
      where id = ${id}`;
    const changes: string[] = [];
    if (input.checkIn !== b.check_in || input.checkOut !== b.check_out) changes.push(`dates ${formatDate(input.checkIn)} to ${formatDate(input.checkOut)}`);
    if (input.roomId !== b.room_id) changes.push("room changed");
    if (c.total !== b.total_paise) changes.push(`total ${formatINR(b.total_paise)} → ${formatINR(c.total)}`);
    await log(tx, user.id, "booking.updated", id, `${b.code} updated${changes.length ? ": " + changes.join(", ") : ""}`);
    return { id };
  });
}

export async function checkIn(user: SessionUser, id: number, version: number) {
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, version);
    if (b.status !== "confirmed") throw new HttpError(409, "Only a confirmed booking can be checked in", "state");
    const today = todayIST();
    if (today < b.check_in) {
      throw new HttpError(400, `This booking starts on ${formatDate(b.check_in)}. Change the dates to check in today.`, "early");
    }
    if (today >= b.check_out) {
      throw new HttpError(400, `This booking ended on ${formatDate(b.check_out)}. Change the dates first.`, "late");
    }
    const [{ busy }] = await tx<{ busy: boolean }[]>`
      select exists(select 1 from bookings where room_id = ${b.room_id} and status = 'checked_in' and id <> ${id}) as busy`;
    if (busy) throw new HttpError(409, "Another guest is still checked in to this room. Check them out first.", "occupied");
    await tx`update bookings set status = 'checked_in', actual_check_in_at = now(), updated_by = ${user.id},
             updated_at = now(), version = version + 1 where id = ${id}`;
    await log(tx, user.id, "booking.checked_in", id, `${b.code} · ${b.guest_name} checked in`);
    return { id };
  });
}

/** Works out the final bill for a check-out happening now. Pure read. */
export async function checkoutQuote(sql: Sql, id: number, now = new Date()) {
  const [b] = await sql<{ status: string; check_in: string; check_out: string; billing_mode: BillingMode; rate_paise: number; extra_paise: number; discount_paise: number; check_in_time: string; check_out_time: string; actual_check_in_at: Date | null; units: number; total_paise: number; version: number }[]>`
    select status, check_in, check_out, billing_mode, rate_paise, extra_paise, discount_paise,
           to_char(check_in_time, 'HH24:MI') as check_in_time, to_char(check_out_time, 'HH24:MI') as check_out_time,
           actual_check_in_at, units, total_paise, version
    from bookings where id = ${id}`;
  if (!b) throw new HttpError(404, "Booking not found");
  const { stay } = await getSettings(sql);
  const today = todayIST(now);
  // The room is held until the later of today and the night after check-in.
  const newCheckOut = today > b.check_in ? today : addDays(b.check_in, 1);
  const units = stayUnits(stay, b.billing_mode, {
    checkIn: b.check_in,
    checkOut: newCheckOut,
    checkInTime: b.check_in_time,
    checkOutTime: b.check_out_time,
    actualIn: b.actual_check_in_at,
    actualOut: now,
  });
  const c = charges({ ratePaise: b.rate_paise, units, extraPaise: b.extra_paise, discountPaise: b.discount_paise });
  const payments = await sql<{ kind: "advance" | "partial" | "final" | "refund"; amount_paise: number; voided: boolean }[]>`
    select kind, amount_paise, voided from payments where booking_id = ${id}`;
  const summary = paymentSummary(c.total, payments);
  return {
    status: b.status,
    version: b.version,
    plannedCheckOut: b.check_out,
    checkOut: newCheckOut,
    plannedUnits: b.units,
    units,
    billingMode: b.billing_mode,
    previousTotal: b.total_paise,
    total: c.total,
    roomCharge: c.roomCharge,
    paid: summary.paid,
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
             units = ${q.units}, room_charge_paise = ${q.roomCharge}, total_paise = ${q.total},
             updated_by = ${user.id}, updated_at = now(), version = version + 1 where id = ${id}`;
    const changed = q.units !== q.plannedUnits ? ` · billed ${q.units} ${q.billingMode === "nights" ? "night(s)" : "day(s)"} instead of ${q.plannedUnits}` : "";
    await log(tx, user.id, "booking.checked_out", id, `${b.code} · ${b.guest_name} checked out${changed}${q.balance > 0 ? ` · ${formatINR(q.balance)} unpaid` : ""}`);
    return { id, balance: q.balance };
  });
}

export async function cancelBooking(user: SessionUser, id: number, version: number, reason: string | null, chargePaise: number) {
  return db().begin(async (tx) => {
    const b = await lockBooking(tx, id, version);
    if (b.status !== "confirmed") throw new HttpError(409, "Only a booking that has not checked in can be cancelled", "state");
    if (chargePaise > b.total_paise) throw new HttpError(400, "Cancellation charge cannot be more than the booking total", "invalid");
    await tx`update bookings set status = 'cancelled', cancelled_at = now(), cancel_reason = ${reason},
             cancel_charge_paise = ${chargePaise}, updated_by = ${user.id}, updated_at = now(), version = version + 1
             where id = ${id}`;
    await log(tx, user.id, "booking.cancelled", id, `${b.code} · ${b.guest_name} cancelled${chargePaise ? ` · charge ${formatINR(chargePaise)}` : ""}${reason ? ` · ${reason}` : ""}`);
    return { id };
  });
}

export async function addPayment(user: SessionUser, bookingId: number, p: NewPayment) {
  return db().begin(async (tx) => {
    if (p.clientRef) {
      const [dup] = await tx<{ id: number }[]>`select id from payments where client_ref = ${p.clientRef}`;
      if (dup) return { id: dup.id, duplicate: true };
    }
    const b = await lockBooking(tx, bookingId);
    const payments = await tx<{ kind: "advance" | "partial" | "final" | "refund"; amount_paise: number; voided: boolean }[]>`
      select kind, amount_paise, voided from payments where booking_id = ${bookingId}`;
    const s = paymentSummary(amountDue(b), payments);
    if (p.kind === "refund" && p.amountPaise > s.paid) {
      throw new HttpError(400, `Refund cannot be more than the ${formatINR(s.paid)} received`, "invalid");
    }
    if (p.kind !== "refund" && b.status === "cancelled" && p.amountPaise > Math.max(0, s.balance)) {
      throw new HttpError(400, "This booking is cancelled. Only the cancellation charge can be collected.", "invalid");
    }
    const [row] = await tx<{ id: number }[]>`
      insert into payments (client_ref, booking_id, kind, method, amount_paise, reference, note, recorded_by)
      values (${p.clientRef ?? null}, ${bookingId}, ${p.kind}, ${p.method}, ${p.amountPaise}, ${p.reference}, ${p.note}, ${user.id})
      returning id`;
    await tx`update bookings set updated_at = now(), version = version + 1 where id = ${bookingId}`;
    const label = p.kind === "refund" ? "Refund paid" : `${p.kind[0].toUpperCase()}${p.kind.slice(1)} payment`;
    await log(tx, user.id, p.kind === "refund" ? "payment.refunded" : "payment.recorded", bookingId, `${b.code} · ${label} ${formatINR(p.amountPaise)} by ${p.method.toUpperCase()}`);
    return { id: row.id, duplicate: false };
  });
}

export async function voidPayment(user: SessionUser, paymentId: number, reason: string) {
  return db().begin(async (tx) => {
    const [p] = await tx<{ id: number; booking_id: number; voided: boolean; amount_paise: number; kind: string }[]>`
      select id, booking_id, voided, amount_paise, kind from payments where id = ${paymentId} for update`;
    if (!p) throw new HttpError(404, "Payment not found");
    if (p.voided) throw new HttpError(409, "This payment is already voided");
    await tx`update payments set voided = true, void_reason = ${reason}, voided_by = ${user.id}, voided_at = now() where id = ${paymentId}`;
    await tx`update bookings set updated_at = now(), version = version + 1 where id = ${p.booking_id}`;
    await log(tx, user.id, "payment.voided", p.booking_id, `Voided ${p.kind} ${formatINR(p.amount_paise)}: ${reason}`);
    return { id: paymentId };
  });
}

export async function getBooking(id: number) {
  const sql = db();
  const [b] = await sql<BookingRow[]>`${BOOKING_SELECT(sql)} where b.id = ${id}`;
  if (!b) throw new HttpError(404, "Booking not found");
  const payments = await sql<PaymentRow[]>`
    select p.id, p.booking_id, p.kind, p.method, p.amount_paise, p.reference, p.note, p.received_at,
           u.name as recorded_by_name, p.voided, p.void_reason
    from payments p left join users u on u.id = p.recorded_by
    where p.booking_id = ${id} order by p.received_at, p.id`;
  const activity = await sql<{ id: number; at: Date; action: string; detail: string; user_name: string | null }[]>`
    select a.id, a.at, a.action, a.detail, u.name as user_name
    from activity a left join users u on u.id = a.user_id where a.booking_id = ${id} order by a.at desc, a.id desc limit 50`;
  const summary = paymentSummary(amountDue(b), payments);
  return { booking: b, payments, summary, activity, due: amountDue(b) };
}

/** Bookings with their paid amounts, for lists. */
export async function listBookings(where: postgres.PendingQuery<postgres.Row[]>, order: postgres.PendingQuery<postgres.Row[]>, limit = 200) {
  const sql = db();
  return sql<(BookingRow & { paid_paise: number })[]>`
    select x.*, coalesce(p.paid, 0)::int as paid_paise from (${BOOKING_SELECT(sql)} where ${where}) x
    left join (
      select booking_id, sum(case when kind = 'refund' then -amount_paise else amount_paise end) as paid
      from payments where not voided group by booking_id
    ) p on p.booking_id = x.id
    ${order} limit ${limit}`;
}

export function balanceOf(b: { status: string; total_paise: number; cancel_charge_paise: number; paid_paise: number }) {
  return amountDue(b) - b.paid_paise;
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
        from payments where not voided group by booking_id
      ) p on p.booking_id = b.id
    ) x where ${cond} order by x.check_in`;
}
