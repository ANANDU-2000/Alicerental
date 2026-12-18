/**
 * One icon per meaning, so the same action never gets two different icons.
 * Lucide only (1.75 stroke, set in globals.css). Sizes: 16 px in tables, 18 px in buttons, 20 px in navigation.
 * New screens import from here; older screens move over phase by phase.
 */
import {
  LayoutDashboard, BedDouble, CalendarDays, Wallet, Receipt, Landmark, History, Settings, Users,
  Plus, LogIn, LogOut, CircleCheck, SprayCan, Brush, ScanEye, Wrench, AlarmClock, Clock, Undo2,
  IndianRupee, QrCode, Building2, Printer, Phone, MessageCircle, Search, Pencil, X, Ban, Snowflake, Fan,
} from "lucide-react";

export const ICONS = {
  // Navigation
  today: LayoutDashboard,
  rooms: BedDouble,
  bookings: CalendarDays,
  payments: Wallet,
  expenses: Receipt,
  closing: Landmark,
  history: History,
  staff: Users,
  settings: Settings,
  // Actions
  newBooking: Plus,
  checkIn: LogIn,
  checkOut: LogOut,
  recordPayment: IndianRupee,
  print: Printer,
  call: Phone,
  whatsapp: MessageCircle,
  search: Search,
  edit: Pencil,
  close: X,
  cancel: Ban,
  refund: Undo2,
  // Room states (always shown with a word, never colour alone)
  ready: CircleCheck,
  arriving: LogIn,
  occupied: BedDouble,
  dueOut: LogOut,
  needsCleaning: SprayCan,
  cleaning: Brush,
  inspection: ScanEye,
  outOfService: Wrench,
  needsYouNow: AlarmClock,
  // Money states and methods
  waiting: Clock,
  cash: IndianRupee,
  upi: QrCode,
  bank: Building2,
  // Room type
  ac: Snowflake,
  nonAc: Fan,
} as const;

export type IconName = keyof typeof ICONS;
