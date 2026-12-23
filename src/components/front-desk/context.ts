"use client";

import { createContext, useContext } from "react";
import type { BookingListItem } from "@/components/booking-bits";

export interface BookingInit { roomId?: number | null; from?: string | null }

/** Opens the front-desk sheets (new booking, check-in, a room) from anywhere in the app. */
export interface Sheets {
  openBooking: (init?: BookingInit) => void;
  openCheckIn: (bookingId: number) => void;
  openRoom: (roomId: number) => void;
  /** Take money for a booking, POS style. */
  openCollect: (bookingId: number) => void;
  /** "Who?" list behind the big Check in, Collect and Check out buttons. */
  openPick: (kind: "checkin" | "collect" | "checkout", list: BookingListItem[]) => void;
}

export const SheetsCtx = createContext<Sheets>({ openBooking: () => {}, openCheckIn: () => {}, openRoom: () => {}, openCollect: () => {}, openPick: () => {} });
export const useSheets = () => useContext(SheetsCtx);
