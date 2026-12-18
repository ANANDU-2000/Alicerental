/**
 * Alico Haven icon set: drawn for this app on a 24 px grid, 1.75 stroke, round ends,
 * in the spirit of Apple's SF Symbols. Use these for navigation and the front desk;
 * Lucide stays for the rarer icons elsewhere.
 */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { title?: string };

function Svg({ title, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? "img" : undefined} {...rest}>
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export const IToday = (p: P) => <Svg {...p}><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></Svg>;
export const IOverview = (p: P) => <Svg {...p}><path d="M4 20h16" /><rect x="5.5" y="11" width="3" height="6.5" rx="1" /><rect x="10.5" y="6.5" width="3" height="11" rx="1" /><rect x="15.5" y="9" width="3" height="8.5" rx="1" /></Svg>;
export const IRooms = (p: P) => <Svg {...p}><path d="M3.5 18.5v-8a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v8" /><path d="M3.5 15h17" /><path d="M7 8.5V6.5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 17 6.5v2" /><path d="M3.5 18.5v1.5M20.5 18.5v1.5" /></Svg>;
export const IBookings = (p: P) => <Svg {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="8.5" cy="14.5" r="0.6" fill="currentColor" /><circle cx="12" cy="14.5" r="0.6" fill="currentColor" /></Svg>;
export const IBill = (p: P) => <Svg {...p}><path d="M6 3.5h12v17l-2.4-1.5-2.4 1.5-2.4-1.5-2.4 1.5L6 20.5z" /><path d="M9.5 8h5M9.5 8.1c2.6 0 3.5 1.1 3.5 2.2s-1 2.2-3.5 2.2l3.5 3.5M9.5 10.3h5" /></Svg>;
export const IPayments = (p: P) => <Svg {...p}><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18" /><path d="M16 14.5h2" /><path d="M6 6l9.5-2.5a1.5 1.5 0 0 1 1.8 1.1L17.7 6" /></Svg>;
export const IClean = (p: P) => <Svg {...p}><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><path d="M12 8.5l1.1 2.4 2.4 1.1-2.4 1.1L12 15.5l-1.1-2.4L8.5 12l2.4-1.1z" /><path d="M18.5 4.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" /></Svg>;
export const IExpenses = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M9 8.5h6M9 8.6c2.4 0 3.3 1 3.3 2s-1 2-3.3 2l3.3 3.4M9 10.6h6" /></Svg>;
export const IReports = (p: P) => <Svg {...p}><path d="M7 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z" /><path d="M14 3.5V8h4.5" /><path d="M9 17v-3M12 17v-5M15 17v-2" /></Svg>;
export const IStaff = (p: P) => <Svg {...p}><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 19.5c.6-3.3 3.2-5.5 6.5-5.5s5.9 2.2 6.5 5.5" /><path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M17.5 14.4c2.2.6 3.6 2.5 4 5.1" /></Svg>;
export const IHistory = (p: P) => <Svg {...p}><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4.5v4h4" /><path d="M12 8v4.2l2.8 1.8" /></Svg>;
export const ISettings = (p: P) => <Svg {...p}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></Svg>;
export const IAccount = (p: P) => <Svg {...p}><circle cx="12" cy="9" r="4" /><path d="M4.5 20c.9-3.6 3.9-6 7.5-6s6.6 2.4 7.5 6" /></Svg>;
export const IPlus = (p: P) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const ISearch = (p: P) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" /></Svg>;
export const ICamera = (p: P) => <Svg {...p}><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.4-2h5.6l1.4 2h1.3A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.5" r="3.5" /></Svg>;
export const IIdCard = (p: P) => <Svg {...p}><rect x="2.5" y="5" width="19" height="14" rx="3" /><circle cx="8.5" cy="11" r="2.2" /><path d="M5.5 16c.5-1.6 1.6-2.5 3-2.5s2.5.9 3 2.5M14.5 10h4M14.5 13.5h3" /></Svg>;
export const ICheck = (p: P) => <Svg {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>;
export const IClose = (p: P) => <Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
export const IChevron = (p: P) => <Svg {...p}><path d="M9.5 6l6 6-6 6" /></Svg>;
export const IChevronDown = (p: P) => <Svg {...p}><path d="M6 9.5l6 6 6-6" /></Svg>;
export const ICheckIn = (p: P) => <Svg {...p}><path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14" /><path d="M4 12h10M10.5 8.5L14 12l-3.5 3.5" /></Svg>;
export const ICheckOut = (p: P) => <Svg {...p}><path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10" /><path d="M10 12h10M16.5 8.5L20 12l-3.5 3.5" /></Svg>;
export const IUpload = (p: P) => <Svg {...p}><path d="M12 15V4.5M7.5 9L12 4.5 16.5 9" /><path d="M4.5 15v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V15" /></Svg>;
export const IGlobe = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5S9.7 5.9 12 3.5z" /></Svg>;
export const IPhone = (p: P) => <Svg {...p}><path d="M6.5 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" /></Svg>;
export const IRupee = (p: P) => <Svg {...p}><path d="M7 5h10M7 5.2c3.5 0 5 1.6 5 3.5S10.5 12.2 7 12.2L13.5 19M7 8.7h10" /></Svg>;
export const IMore = (p: P) => <Svg {...p}><circle cx="6" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="18" cy="12" r="1.2" fill="currentColor" /></Svg>;
export const IDoc = (p: P) => <Svg {...p}><path d="M7 3.5h7l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z" /><path d="M14 3.5V8h4.5" /></Svg>;
