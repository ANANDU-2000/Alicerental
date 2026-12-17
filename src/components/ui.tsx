"use client";

import * as React from "react";
import * as RD from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Loader2, X, CheckCircle2, AlertCircle, Info } from "lucide-react";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/* ---------- Button ---------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const variantCls: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(13,52,41,0.3)] hover:bg-brand-700 active:bg-brand-800",
  secondary: "bg-surface text-ink border border-line-2 shadow-[0_1px_2px_rgba(16,20,26,0.05)] hover:border-ink-3/40 hover:bg-canvas active:bg-sunken",
  subtle: "bg-brand-50 text-brand-700 hover:bg-brand-100 active:bg-brand-200/70",
  ghost: "text-ink-2 hover:bg-sunken hover:text-ink",
  danger: "bg-surface text-bad-700 border border-bad-600/30 hover:border-bad-600/50 hover:bg-bad-50",
};
const sizeCls: Record<ButtonSize, string> = {
  sm: "h-9 px-3 text-[13px] gap-1.5 rounded-[9px]",
  md: "h-11 px-4 text-sm gap-2 rounded-[var(--radius-md)]",
  lg: "h-12 px-5 text-[15px] gap-2 rounded-[var(--radius-md)]",
  icon: "h-10 w-10 justify-center rounded-[var(--radius-md)]",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, disabled, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.005em] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0",
        variantCls[variant],
        sizeCls[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});

/* ---------- Form fields ---------- */

const fieldBase =
  "block w-full rounded-[var(--radius-md)] border border-line-2 bg-surface px-3.5 text-base text-ink placeholder:text-ink-3/80 shadow-[0_1px_2px_rgba(16,20,26,0.04)] transition-[border-color,box-shadow] duration-150 hover:border-ink-3/45 focus:border-brand-500 focus:outline-none focus:ring-[3px] focus:ring-brand-500/15 disabled:bg-sunken disabled:text-ink-3 sm:text-[15px] aria-[invalid=true]:border-bad-600 aria-[invalid=true]:ring-bad-500/15";

/** Field classes, dropping the default full width when the caller sets its own width (e.g. w-44). */
function fieldClass(className: string | undefined) {
  return className && /(^|\s)w-/.test(className) ? fieldBase.replace("w-full", "") : fieldBase;
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(fieldClass(className), "h-11", className)} {...rest} />;
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(fieldClass(className), "min-h-20 py-2.5", className)} {...rest} />;
});

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cn(fieldClass(className), "h-11 appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9", className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237a808a' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} {...rest}>
      {children}
    </select>
  );
});

export function Field({ label, hint, error, required, children, className, htmlFor }: { label: string; hint?: React.ReactNode; error?: string | null; required?: boolean; children: React.ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-ink-2">
        {label}
        {required ? <span className="ml-0.5 text-bad-600">*</span> : null}
      </label>
      {children}
      {error ? <p className="flex items-center gap-1.5 text-[13px] text-bad-700" role="alert"><AlertCircle className="h-3.5 w-3.5 shrink-0" />{error}</p> : hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

export function MoneyInput({ value, onChange, id, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-medium text-ink-3">₹</span>
      <Input id={id} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))} className="pl-8 tabular" {...rest} />
    </div>
  );
}

export function Checkbox({ checked, onChange, label, id, description }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; id: string; description?: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-md)] py-1">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-line-2 accent-brand-600" />
      <span className="text-sm">
        <span className="font-medium text-ink">{label}</span>
        {description ? <span className="mt-0.5 block text-ink-3">{description}</span> : null}
      </span>
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className, ariaLabel }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("inline-flex rounded-[var(--radius-md)] bg-sunken p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-9 flex-1 whitespace-nowrap rounded-[8px] px-3 text-[13px] font-semibold transition-[background-color,color,box-shadow] duration-150",
            value === o.value ? "bg-surface text-brand-700 shadow-[0_1px_3px_rgba(16,20,26,0.12),0_0_0_1px_rgba(16,20,26,0.04)]" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Surfaces ---------- */

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, action, subtitle, icon }: { title: React.ReactNode; action?: React.ReactNode; subtitle?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        {icon ? <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-brand-50 text-brand-700 [&_svg]:h-4 [&_svg]:w-4">{icon}</span> : null}
        <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-ink-3">{subtitle}</p> : null}
        </div>
      </div>
      {action}
    </div>
  );
}

type Tone = "neutral" | "brand" | "ok" | "warn" | "bad" | "info";
const toneCls: Record<Tone, string> = {
  neutral: "bg-sunken text-ink-2",
  brand: "bg-brand-50 text-brand-700",
  ok: "bg-ok-50 text-ok-700",
  warn: "bg-warn-50 text-warn-700",
  bad: "bg-bad-50 text-bad-700",
  info: "bg-info-50 text-info-700",
};
const dotCls: Record<Tone, string> = {
  neutral: "bg-ink-3",
  brand: "bg-brand-500",
  ok: "bg-ok-500",
  warn: "bg-warn-500",
  bad: "bg-bad-500",
  info: "bg-info-500",
};

export function Badge({ tone = "neutral", children, className, dot = true }: { tone?: Tone; children: React.ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold", toneCls[tone], className)}>
      {dot ? <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotCls[tone])} aria-hidden /> : null}
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-ink-3", className)} aria-label="Loading" />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-[var(--radius-md)] bg-sunken", className)} />;
}

export function EmptyState({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-9 text-center">
      <EmptyArt icon={icon} />
      <p className="mt-3 text-[15px] font-semibold text-ink">{title}</p>
      {children ? <p className="mt-1 max-w-sm text-[13px] text-ink-3">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Small open-source style empty-state mark: a soft card stack with the section icon on top. */
function EmptyArt({ icon }: { icon?: React.ReactNode }) {
  return (
    <div className="relative h-16 w-20" aria-hidden>
      <svg viewBox="0 0 80 64" className="absolute inset-0 h-full w-full">
        <rect x="14" y="10" width="52" height="40" rx="9" className="fill-sunken" />
        <rect x="8" y="16" width="64" height="40" rx="10" className="fill-surface stroke-line-2" strokeWidth="1" />
        <rect x="18" y="40" width="26" height="4" rx="2" className="fill-line" />
        <rect x="18" y="47" width="16" height="3" rx="1.5" className="fill-line" />
        <circle cx="62" cy="12" r="3" className="fill-gold-400" opacity="0.8" />
        <circle cx="70" cy="20" r="1.8" className="fill-brand-300" />
      </svg>
      <span className="absolute left-1/2 top-[22px] flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-[9px] bg-brand-50 text-brand-700 [&_svg]:h-4 [&_svg]:w-4">
        {icon ?? <Info />}
      </span>
    </div>
  );
}

export function ErrorNote({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-bad-600/20 bg-bad-50 px-4 py-3 text-sm text-bad-700">
      <span>{children}</span>
      {onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

const noticeBorder: Record<Tone, string> = {
  neutral: "border-line",
  brand: "border-brand-200/70",
  ok: "border-ok-200/70",
  warn: "border-warn-200/80",
  bad: "border-bad-200/80",
  info: "border-info-200/70",
};

export function Notice({ tone = "info", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-[var(--radius-md)] border px-4 py-3 text-[13px] leading-5", toneCls[tone], noticeBorder[tone], className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-[-0.02em] text-ink sm:text-2xl">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-ink-3">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ---------- Dialog / Sheet ---------- */

export function Dialog({ open, onOpenChange, title, description, children, footer, wide }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="animate-overlay-in fixed inset-0 z-50 bg-brand-950/40 backdrop-blur-[2px]" />
        <RD.Content
          className={cn(
            "animate-sheet-in fixed z-50 flex max-h-[92dvh] w-full flex-col bg-surface shadow-[var(--shadow-pop)] focus:outline-none",
            "inset-x-0 bottom-0 rounded-t-[20px] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-xl)]",
            wide ? "sm:max-w-2xl" : "sm:max-w-md",
          )}
        >
          <span className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line-2 sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 pt-3 pb-3 sm:pt-4">
            <div className="min-w-0">
              <RD.Title className="text-[17px] font-bold tracking-[-0.01em] text-ink">{title}</RD.Title>
              {description ? <RD.Description className="mt-0.5 text-sm text-ink-3">{description}</RD.Description> : <RD.Description className="sr-only">{title}</RD.Description>}
            </div>
            <RD.Close asChild>
              <button className="-mr-2 -mt-1 rounded-[9px] p-2 text-ink-3 transition-colors hover:bg-sunken hover:text-ink" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </RD.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-col-reverse gap-2 border-t border-line bg-canvas/60 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">{footer}</div> : null}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

/* ---------- Toasts ---------- */

type ToastItem = { id: number; tone: "ok" | "bad" | "info"; text: string };
const ToastCtx = React.createContext<(text: string, tone?: ToastItem["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const push = React.useCallback((text: string, tone: ToastItem["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { id, tone, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), tone === "bad" ? 6000 : 3500);
  }, []);
  const reduce = useReducedMotion();
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = t.tone === "ok" ? CheckCircle2 : t.tone === "bad" ? AlertCircle : Info;
            return (
              <motion.div
                key={t.id}
                layout={!reduce}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.14 } }}
                transition={{ type: "spring", stiffness: 520, damping: 36 }}
                className={cn(
                  "pointer-events-auto flex max-w-md items-center gap-2.5 rounded-[12px] py-2.5 pr-4 pl-3 text-sm font-medium shadow-[var(--shadow-pop)]",
                  t.tone === "ok" && "bg-brand-950 text-white",
                  t.tone === "bad" && "bg-bad-700 text-white",
                  t.tone === "info" && "border border-line bg-surface text-ink",
                )}
              >
                <Icon className={cn("h-[18px] w-[18px] shrink-0", t.tone === "ok" ? "text-brand-300" : t.tone === "bad" ? "text-white/90" : "text-info-500")} aria-hidden />
                {t.text}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return React.useContext(ToastCtx);
}

/* ---------- Small display helpers ---------- */

export function Stat({ label, value, sub, tone, icon }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "bad" | "ok"; icon?: React.ReactNode }) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-xs font-semibold text-ink-3">{label}</p>
        {icon ? <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] [&_svg]:h-3.5 [&_svg]:w-3.5", tone === "bad" ? "bg-bad-50 text-bad-700" : tone === "ok" ? "bg-ok-50 text-ok-700" : "bg-sunken text-ink-2")} aria-hidden>{icon}</span> : null}
      </div>
      <p className={cn("tabular mt-1.5 truncate text-[22px] leading-7 font-bold tracking-[-0.02em]", tone === "bad" ? "text-bad-700" : tone === "ok" ? "text-ok-700" : "text-ink")}>{value}</p>
      {sub ? <p className="mt-0.5 truncate text-xs text-ink-3">{sub}</p> : null}
    </div>
  );
}

export function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-ink-3">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}
