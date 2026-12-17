import { Logo } from "./shell";

/** Sign-in and setup layout: a brand panel beside the form on wide screens, the form alone on phones. */
export function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-950 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="relative z-10 flex items-center gap-3">
          <Logo onDark />
          <div className="leading-tight">
            <p className="text-base font-bold tracking-[-0.01em]">Alico Haven</p>
            <p className="text-sm text-white/55">Guest house · Vadanappally</p>
          </div>
        </div>
        <div className="relative z-10 max-w-md">
          <p className="text-3xl font-bold tracking-[-0.025em] text-white">Rooms, guests and money, kept straight every day.</p>
          <p className="mt-4 text-[15px] leading-6 text-white/65">Bookings, cleaning, payments and the daily closing in one place for the owner and the front desk.</p>
        </div>
        <p className="relative z-10 text-xs text-white/40">Staff access only</p>
        <Backwaters />
      </aside>
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="animate-rise w-full max-w-[400px]">
          <div className="mb-7 flex flex-col items-center text-center lg:items-start lg:text-left">
            <span className="lg:hidden"><Logo large /></span>
            <h1 className="mt-5 text-2xl font-bold tracking-[-0.02em] lg:mt-0">{title}</h1>
            <p className="mt-1.5 text-sm text-ink-3">{subtitle}</p>
          </div>
          <div className="rounded-[var(--radius-xl)] border border-line bg-surface p-5 shadow-[var(--shadow-raise)] sm:p-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Decorative wave lines for the brand panel. */
function Backwaters() {
  return (
    <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 w-full" viewBox="0 0 600 400" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="ah-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#23866a" stopOpacity="0" />
          <stop offset="1" stopColor="#23866a" stopOpacity="0.35" />
        </linearGradient>
      </defs>
      <path d="M0 220 C 100 190 200 250 300 220 S 500 190 600 220 V400 H0Z" fill="url(#ah-fade)" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={`M0 ${250 + i * 26} C 100 ${226 + i * 26} 200 ${274 + i * 26} 300 ${250 + i * 26} S 500 ${226 + i * 26} 600 ${250 + i * 26}`} stroke={i === 0 ? "#e2b04a" : "#ffffff"} strokeOpacity={i === 0 ? 0.7 : 0.08 + i * 0.015} strokeWidth={i === 0 ? 2 : 1.2} fill="none" />
      ))}
    </svg>
  );
}
