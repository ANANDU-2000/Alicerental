"use client";

import { createContext, useContext } from "react";

export interface BookingInit { roomId?: number | null; from?: string | null }

/** Opens the front-desk sheets (new booking, check-in, a room) from anywhere in the app. */
export interface Sheets {
  openBooking: (init?: BookingInit) => void;
  openCheckIn: (bookingId: number) => void;
  openRoom: (roomId: number) => void;
}

export const SheetsCtx = createContext<Sheets>({ openBooking: () => {}, openCheckIn: () => {}, openRoom: () => {} });
export const useSheets = () => useContext(SheetsCtx);
