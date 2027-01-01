import { ArrowLeft, ArrowRight, Building2, Code2, ShieldCheck } from 'lucide-react';
import type { PortalRole, ThemeMode } from '../types/domainguard';
import { BrandLogo, GlassCard, SecondaryButton } from './DesignPrimitives';

interface RoleSelectionPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSelectRole: (role: PortalRole) => void;
  onBackToStart: () => void;
  onOpenOtpConsole: () => void;
}

const ROLE_OPTIONS: Array<{
  id: PortalRole;
  title: string;
  accentWord: string;
  description: string;
  details: string;
  cta: string;
  icon: typeof Code2;
  iconBg: string;
  iconColor: string;
}> = [
  {
    id: 'developer',
    title: 'Enter as',
    accentWord: 'Developer',
    description:
      'Create and update your engineering profile, showcase skills, and discover partner companies.',
    details: 'Profile · Skills · GitHub / Portfolio',
    cta: 'Continue as Developer',
    icon: Code2,
    iconBg: 'bg-blue-soft',
    iconColor: 'text-brand-blue',
  },
  {
    id: 'company',
    title: 'Enter as',
    accentWord: 'Company',
    description:
      'Publish your organization profile, team details, and connect directly with developers.',
    details: 'Company · Website · Size · Contact',
    cta: 'Continue as Company',
    icon: Building2,
    iconBg: 'bg-green-soft',
    iconColor: 'text-brand-green',
  },
];

export function RoleSelectionPage({
  onSelectRole,
  onBackToStart,
  onOpenOtpConsole,
}: RoleSelectionPageProps) {
  return (
    <div className="relative z-10 flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1360px] items-center justify-between gap-6 px-5 md:px-10">
          <button
            type="button"
            onClick={onBackToStart}
            className="cursor-pointer whitespace-nowrap shrink-0 text-left"
          >
            <BrandLogo />
          </button>

          <nav className="hidden items-center gap-8 text-[16px] font-medium text-ink-muted md:flex">
            <button
              type="button"
              onClick={onBackToStart}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-brand-blue"
            >
              <ArrowLeft className="h-4 w-4" />
              Home
            </button>
            <button
              type="button"
              onClick={onOpenOtpConsole}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-brand-blue"
            >
              <ShieldCheck className="h-4 w-4 text-brand-blue" />
              Domain Monitoring Sign In
            </button>
          </nav>

          <button
            type="button"
            onClick={onBackToStart}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-ink/20 bg-surface px-4 py-1.5 text-[15px] font-medium text-ink transition-colors hover:bg-sand-light md:hidden"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col items-center justify-center px-5 py-14 md:px-10">
        <div className="mb-12 text-center animate-panel-enter">
          <p className="text-[14px] font-semibold tracking-[0.12em] text-brand-blue uppercase">
            Choose your workspace
          </p>
          <h1
            className="mt-3 text-[clamp(2.35rem,4.6vw,3.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-ink"
            style={{ textWrap: 'balance' }}
          >
            Select your{' '}
            <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
              role
            </span>{' '}
            to begin
          </h1>
          <p className="mx-auto mt-4 max-w-[580px] text-[16px] leading-relaxed text-ink-muted">
            Choose Developer or Company to manage your profile and explore the directory. All details are saved directly in the workspace database.
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          {ROLE_OPTIONS.map((role, index) => {
            const Icon = role.icon;
            return (
              <div
                key={role.id}
                className="animate-panel-enter"
                style={{ animationDelay: `${index * 70}ms` }}
              >
                <GlassCard className="flex h-full flex-col items-center justify-between px-8 py-11 text-center transition-all duration-200 ease-glide hover:-translate-y-1">
                  <div className="flex flex-col items-center">
                    <div
                      className={`${role.iconBg} ${role.iconColor} mb-6 flex h-14 w-14 items-center justify-center rounded-xl`}
                    >
                      <Icon className="h-7 w-7" strokeWidth={1.9} />
                    </div>
                    <h2 className="text-[24px] font-bold tracking-[-0.02em] text-ink">
                      {role.title}{' '}
                      <span className="font-editorial text-[1.16em] font-semibold italic text-brand-green">
                        {role.accentWord}
                      </span>
                    </h2>
                    <p className="mt-3 text-[16px] leading-relaxed text-ink-muted">
                      {role.description}
                    </p>
                    <p className="mt-4 text-[14px] font-medium text-ink-muted">
                      {role.details}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectRole(role.id)}
                    className="mt-8 inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-green px-6 py-3 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:bg-brand-green-hover"
                  >
                    {role.cta}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </GlassCard>
              </div>
            );
          })}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-4 animate-panel-enter">
          <SecondaryButton onClick={onOpenOtpConsole}>
            <ShieldCheck className="h-4 w-4" />
            Domain Monitoring Sign In
          </SecondaryButton>
        </div>
      </main>
    </div>
  );
}
