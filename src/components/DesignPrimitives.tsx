import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Info } from 'lucide-react';
import type { ThemeMode } from '../types/domainguard';

/**
 * Shared DomainGuard design primitives.
 * Palette: Green #2E7D32, Blue #0277BD, Sand #F5E6C8, White #FFFFFF, Dark Text #1F2933.
 * Cards use 95% opaque white with a soft shadow. High-contrast Inter 16px+ typography.
 */

export function safeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const BRAND_LOGO_SRC = `${import.meta.env.BASE_URL}assets/aistudio/Screenshot_2026-12-31_102030_5df08d5d.png`;

export function BrandLogo({
  size = 'md',
  showText = true,
}: {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}) {
  const dim =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap">
      <img
        src={BRAND_LOGO_SRC}
        alt="DomainGuard logo"
        className={`${dim} shrink-0 rounded-lg bg-surface object-contain p-0.5`}
      />
      {showText && (
        <span className="text-[20px] font-bold tracking-tight text-ink">
          DomainGuard
        </span>
      )}
    </span>
  );
}

export function GlassCard({
  children,
  className = '',
  padding = 'p-6 sm:p-8',
}: {
  children: ReactNode;
  className?: string;
  padding?: string;
}) {
  return (
    <div className={`dg-card rounded-2xl ${padding} ${className}`}>
      {children}
    </div>
  );
}

/** Primary action button: Green #2E7D32 with White #FFFFFF text */
export function PrimaryButton({
  children,
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-brand-green px-6 py-2.5 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-green-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/** Secondary action button: Blue #0277BD with White #FFFFFF text */
export function SecondaryButton({
  children,
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-brand-blue px-5 py-2.5 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/** Neutral white outline button for cancel/back actions inside cards and modals */
export function OutlineButton({
  children,
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-ink/25 bg-surface px-5 py-2.5 text-[16px] font-medium text-ink transition-all duration-150 ease-glide hover:bg-sand-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-55 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/** Kept as a no-op so existing props never break while enforcing the unified sand/white palette */
export function ThemeToggleButton(_props: {
  theme: ThemeMode;
  onToggle: () => void;
  floating?: boolean;
}) {
  return null;
}

export const INPUT_CLASS =
  'min-h-[46px] w-full rounded-lg border border-ink/25 bg-surface px-4 py-2.5 text-[16px] text-ink placeholder:text-ink-muted/85 transition-colors focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 disabled:bg-sand-light disabled:text-ink-muted';

export function FieldLabel({
  htmlFor,
  children,
  required = false,
}: {
  htmlFor?: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-2 block text-[15px] font-semibold text-ink"
    >
      {children}
      {required && <span className="ml-1 text-status-red">*</span>}
    </label>
  );
}

export function StatusMessage({
  type,
  children,
}: {
  type: 'error' | 'success' | 'info' | 'warning';
  children: ReactNode;
}) {
  if (type === 'error') {
    return (
      <div
        role="alert"
        className="animate-panel-enter flex items-start gap-3 rounded-xl border border-status-red/35 bg-red-soft px-4 py-3.5 text-[15px] font-medium text-status-red"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        <span>{children}</span>
      </div>
    );
  }
  if (type === 'warning') {
    return (
      <div
        role="alert"
        className="animate-panel-enter flex items-start gap-3 rounded-xl border border-status-amber/35 bg-amber-soft px-4 py-3.5 text-[15px] font-medium text-status-amber"
      >
        <Clock3 className="mt-0.5 h-5 w-5 shrink-0" />
        <span>{children}</span>
      </div>
    );
  }
  if (type === 'info') {
    return (
      <div
        role="status"
        className="animate-panel-enter flex items-start gap-3 rounded-xl border border-brand-blue/35 bg-blue-soft px-4 py-3.5 text-[15px] font-medium text-ink"
      >
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-blue" />
        <span>{children}</span>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="animate-panel-enter flex items-start gap-3 rounded-xl border border-brand-green/35 bg-green-soft px-4 py-3.5 text-[15px] font-medium text-brand-green"
    >
      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

export function GlassLoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-5">
      <div className="h-10 w-64 animate-pulse rounded-xl bg-sand-deep/75" />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="dg-card h-44 animate-pulse rounded-2xl p-6">
            <div className="h-10 w-10 rounded-xl bg-sand" />
            <div className="mt-5 h-5 w-2/3 rounded bg-sand" />
            <div className="mt-3 h-4 w-full rounded bg-sand-light" />
            <div className="mt-2 h-4 w-4/5 rounded bg-sand-light" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function GlassErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <GlassCard className="mx-auto max-w-[540px] text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-soft text-status-red">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h2 className="text-[22px] font-semibold text-ink">
        Something went wrong
      </h2>
      <p className="mt-2 text-[16px] leading-relaxed text-ink-muted">
        {message}
      </p>
      {onRetry && (
        <div className="mt-6">
          <PrimaryButton onClick={onRetry}>Try again</PrimaryButton>
        </div>
      )}
    </GlassCard>
  );
}
