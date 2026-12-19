import { Logo } from "./shell";

/** Sign-in and setup layout: a brand panel beside the form on wide screens, the form alone on phones. */
export function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-600 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="relative z-10 flex items-center gap-3">
          <Logo onDark />
          <div className="leading-tight">
            <p className="font-display text-[1.625rem] leading-none">Alico Haven</p>
            <p className="mt-1 text-sm text-white/90">Guest house · Vadanappally</p>
          </div>
        </div>
        <div className="relative z-10 max-w-md">
          <p className="font-display text-display-lg text-white">Rooms, guests and money, kept straight every day.</p>
          <p className="mt-5 text-[15px] leading-6 text-white/90">Bookings, cleaning, payments and the daily closing in one place for the owner and the front desk.</p>
        </div>
        <p className="relative z-10 text-xs text-white/90">Staff access only</p>
        <Arches />
      </aside>
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="animate-rise w-full max-w-[400px]">
          <div className="mb-7 flex flex-col items-center text-center lg:items-start lg:text-left">
            <span className="lg:hidden"><Logo large /></span>
            <h1 className="mt-5 font-display text-display text-ink lg:mt-0">{title}</h1>
            <p className="mt-1.5 text-sm text-ink-3">{subtitle}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-5 shadow-[var(--shadow-raise)] sm:p-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Decorative nested arches for the brand panel, echoing the doorway mark. */
function Arches() {
  return (
    <svg className="pointer-events-none absolute -right-24 -bottom-24 h-[70%] w-auto" viewBox="0 0 400 480" fill="none" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={`M${60 + i * 28} 480V${220 + i * 28}a${140 - i * 28} ${140 - i * 28} 0 0 1 ${280 - i * 56} 0V480`} stroke="#f7f4ef" strokeOpacity={0.06 + i * 0.03} strokeWidth="1.5" />
      ))}
      <circle cx="200" cy="300" r="6" fill="#b95d40" />
    </svg>
  );
}
