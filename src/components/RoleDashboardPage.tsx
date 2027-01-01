import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Code2,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  CompanyProfile,
  DeveloperProfile,
  PortalRole,
  ThemeMode,
} from '../types/domainguard';
import {
  BrandLogo,
  GlassCard,
  GlassErrorState,
  GlassLoadingSkeleton,
  INPUT_CLASS,
  SecondaryButton,
  StatusMessage,
  safeExternalUrl,
} from './DesignPrimitives';
import { RoleProfileForm } from './RoleProfileForm';

interface RoleDashboardPageProps {
  role: PortalRole;
  theme: ThemeMode;
  developerProfile: DeveloperProfile | null;
  companyProfile: CompanyProfile | null;
  onToggleTheme: () => void;
  onProfileUpdated: (
    saved:
      | { role: 'developer'; profile: DeveloperProfile }
      | { role: 'company'; profile: CompanyProfile },
  ) => void;
  onSwitchRole: () => void;
  onBackToStart: () => void;
  onOpenOtpConsole: () => void;
}

export function RoleDashboardPage({
  role,
  developerProfile,
  companyProfile,
  onProfileUpdated,
  onSwitchRole,
  onBackToStart,
  onOpenOtpConsole,
}: RoleDashboardPageProps) {
  const [developers, setDevelopers] = useState<DeveloperProfile[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [tab, setTab] = useState<'profile' | 'developers' | 'companies'>('profile');
  const [search, setSearch] = useState('');
  const [industryFilter, setIndustryFilter] = useState('all');

  const [selectedDev, setSelectedDev] = useState<DeveloperProfile | null>(null);
  const [selectedCompany, setSelectedCompany] = useState<CompanyProfile | null>(null);

  useEffect(() => {
    setTab('profile');
    setSearch('');
    setIndustryFilter('all');
  }, [role]);

  const loadDirectory = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.getPortalDirectory();
      setDevelopers(res.developers);
      setCompanies(res.companies);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const industries = useMemo(
    () => Array.from(new Set(companies.map((c) => c.industry))).sort(),
    [companies],
  );

  const filteredDevs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return developers;
    return developers.filter(
      (d) =>
        d.fullName.toLowerCase().includes(q) ||
        d.skills.toLowerCase().includes(q) ||
        d.experience.toLowerCase().includes(q) ||
        d.email.toLowerCase().includes(q),
    );
  }, [developers, search]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (industryFilter !== 'all' && c.industry !== industryFilter) return false;
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        c.industry.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    });
  }, [companies, search, industryFilter]);

  const activeName =
    role === 'developer'
      ? developerProfile?.fullName || 'Developer'
      : companyProfile?.companyName || 'Company';

  const navTabs: Array<{ id: 'profile' | 'developers' | 'companies'; label: string; icon: typeof Code2 }> =
    role === 'developer'
      ? [
          { id: 'profile', label: 'My Profile', icon: UserCircle2 },
          { id: 'companies', label: `Companies (${companies.length})`, icon: Building2 },
        ]
      : [
          { id: 'profile', label: 'Company Profile', icon: Building2 },
          { id: 'developers', label: `Developers (${developers.length})`, icon: Code2 },
        ];

  return (
    <div className="relative z-10 flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1360px] items-center justify-between gap-4 px-5 md:px-10">
          <button
            type="button"
            onClick={onBackToStart}
            className="cursor-pointer whitespace-nowrap shrink-0 text-left"
          >
            <BrandLogo />
          </button>

          <nav className="hidden items-center gap-6 text-[16px] font-medium text-ink-muted md:flex">
            {navTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setToast(null);
                }}
                className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  tab === t.id
                    ? 'font-semibold text-brand-green underline underline-offset-8'
                    : 'hover:text-brand-blue'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onOpenOtpConsole}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-brand-blue"
            >
              <ShieldCheck className="h-4 w-4 text-brand-blue" />
              Domain Console
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onSwitchRole}
              className="min-h-[40px] cursor-pointer whitespace-nowrap rounded-lg border border-ink/25 bg-surface px-4 py-2 text-[15px] font-medium text-ink transition-colors hover:bg-sand-light"
            >
              Switch Role
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1260px] flex-1 px-5 py-10 md:px-10">
        <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between animate-panel-enter">
          <div>
            <p className="text-[14px] font-semibold text-brand-blue">
              <span className="capitalize">{role}</span> Workspace · {activeName}
            </p>
            <h1 className="mt-1 text-[clamp(2rem,3.4vw,2.85rem)] font-bold leading-[1.08] tracking-[-0.03em] text-ink">
              {role === 'developer' ? (
                <>
                  Developer{' '}
                  <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
                    dashboard
                  </span>
                </>
              ) : (
                <>
                  Company{' '}
                  <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
                    dashboard
                  </span>
                </>
              )}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-sand-deep bg-surface/95 p-1 shadow-sm">
            {navTabs.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setToast(null);
                  }}
                  className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors ${
                    tab === t.id
                      ? 'bg-brand-green text-surface'
                      : 'text-ink hover:bg-sand'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3 animate-panel-enter">
          <GlassCard padding="px-6 py-5">
            <div className="text-[15px] font-medium text-ink-muted">
              Active Developers
            </div>
            <div className="font-mono-tabular mt-1.5 text-[32px] font-bold tracking-[-0.03em] text-ink">
              {developers.length}
            </div>
          </GlassCard>
          <GlassCard padding="px-6 py-5">
            <div className="text-[15px] font-medium text-ink-muted">
              Registered Companies
            </div>
            <div className="font-mono-tabular mt-1.5 text-[32px] font-bold tracking-[-0.03em] text-ink">
              {companies.length}
            </div>
          </GlassCard>
          <GlassCard padding="px-6 py-5">
            <div className="text-[15px] font-medium text-ink-muted">
              Current Role
            </div>
            <div className="font-editorial mt-1 text-[34px] font-semibold italic capitalize leading-none text-brand-green">
              {role}
            </div>
          </GlassCard>
        </div>

        {toast && (
          <div className="mb-6">
            <StatusMessage type="success">{toast}</StatusMessage>
          </div>
        )}

        {loading ? (
          <GlassLoadingSkeleton rows={3} />
        ) : error ? (
          <GlassErrorState message={error} onRetry={loadDirectory} />
        ) : tab === 'profile' ? (
          <div className="animate-panel-enter">
            <RoleProfileForm
              role={role}
              embedded
              initialDeveloper={developerProfile}
              initialCompany={companyProfile}
              onSaved={async (saved, msg) => {
                onProfileUpdated(saved);
                setToast(msg);
                await loadDirectory();
              }}
            />
          </div>
        ) : tab === 'developers' ? (
          <div className="space-y-6 animate-panel-enter">
            <div className="relative max-w-[420px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-blue" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search developers by name or skill"
                className={`${INPUT_CLASS} pl-10`}
              />
            </div>

            {filteredDevs.length === 0 ? (
              <GlassCard className="py-14 text-center">
                <p className="text-[16px] text-ink-muted">
                  No developers match your search.
                </p>
              </GlassCard>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {filteredDevs.map((dev) => {
                  const safeLink = safeExternalUrl(dev.portfolioUrl);
                  return (
                    <GlassCard
                      key={dev.id}
                      className="flex flex-col justify-between transition-transform duration-200 ease-glide hover:-translate-y-1"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
                            <Code2 className="h-5 w-5" strokeWidth={1.9} />
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedDev(dev)}
                            className="cursor-pointer text-[15px] font-semibold text-brand-blue hover:underline"
                          >
                            View profile
                          </button>
                        </div>

                        <h3 className="mt-4 text-[19px] font-bold tracking-[-0.02em] text-ink">
                          {dev.fullName}
                        </h3>
                        <p className="mt-1.5 text-[16px] text-ink">
                          {dev.experience}
                        </p>
                        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
                          {dev.skills}
                        </p>
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-3 border-t border-sand-deep pt-3.5 text-[15px] text-ink-muted">
                        <span className="truncate">{dev.email}</span>
                        {safeLink && (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-blue hover:underline"
                          >
                            Portfolio
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6 animate-panel-enter">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full max-w-[420px]">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-blue" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search companies by name, industry, or location"
                  className={`${INPUT_CLASS} pl-10`}
                />
              </div>
              <select
                value={industryFilter}
                onChange={(e) => setIndustryFilter(e.target.value)}
                className="min-h-[46px] rounded-lg border border-ink/25 bg-surface px-4 py-2.5 text-[16px] font-medium text-ink focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25"
              >
                <option value="all">All industries</option>
                {industries.map((ind) => (
                  <option key={ind} value={ind}>
                    {ind}
                  </option>
                ))}
              </select>
            </div>

            {filteredCompanies.length === 0 ? (
              <GlassCard className="py-14 text-center">
                <p className="text-[16px] text-ink-muted">
                  No companies match your search.
                </p>
              </GlassCard>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {filteredCompanies.map((cmp) => {
                  const safeLink = safeExternalUrl(cmp.website);
                  return (
                    <GlassCard
                      key={cmp.id}
                      className="flex flex-col justify-between transition-transform duration-200 ease-glide hover:-translate-y-1"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-soft text-brand-green">
                            <Building2 className="h-5 w-5" strokeWidth={1.9} />
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedCompany(cmp)}
                            className="cursor-pointer text-[15px] font-semibold text-brand-blue hover:underline"
                          >
                            View details
                          </button>
                        </div>

                        <h3 className="mt-4 text-[19px] font-bold tracking-[-0.02em] text-ink">
                          {cmp.companyName}
                        </h3>
                        <p className="mt-1 text-[14px] font-medium text-ink-muted">
                          {cmp.industry} · {cmp.companySize} · {cmp.location}
                        </p>
                        <p className="mt-3 text-[16px] leading-relaxed text-ink">
                          {cmp.description}
                        </p>
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-3 border-t border-sand-deep pt-3.5 text-[15px] text-ink-muted">
                        <span className="truncate">Contact: {cmp.contactName}</span>
                        {safeLink && (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-blue hover:underline"
                          >
                            Website
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-sand-deep pt-6 text-[15px] text-ink-muted">
          <button
            type="button"
            onClick={onBackToStart}
            className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink hover:text-brand-blue"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to starting screen
          </button>
          <SecondaryButton onClick={onOpenOtpConsole}>
            <ShieldCheck className="h-4 w-4" />
            Domain Monitoring Console
          </SecondaryButton>
        </div>
      </main>

      {selectedDev && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedDev(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[520px] animate-panel-enter">
            <GlassCard className="relative">
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSelectedDev(null)}
                className="absolute right-5 top-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
              <p className="text-[14px] font-semibold text-brand-blue">
                Developer Profile
              </p>
              <h2 className="mt-1 text-[26px] font-bold tracking-[-0.025em] text-ink">
                {selectedDev.fullName}
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-ink">
                {selectedDev.experience}
              </p>
              <div className="mt-5 space-y-3 border-t border-sand-deep pt-4 text-[16px] text-ink">
                <div className="flex items-center gap-3">
                  <Code2 className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>{selectedDev.skills}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>{selectedDev.email}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span className="font-mono-tabular">{selectedDev.phone}</span>
                </div>
              </div>
              {safeExternalUrl(selectedDev.portfolioUrl) && (
                <div className="mt-6">
                  <a
                    href={safeExternalUrl(selectedDev.portfolioUrl)!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-green px-5 py-2.5 text-[16px] font-semibold text-surface hover:bg-brand-green-hover"
                  >
                    Open portfolio / GitHub
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}

      {selectedCompany && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedCompany(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[540px] animate-panel-enter">
            <GlassCard className="relative">
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSelectedCompany(null)}
                className="absolute right-5 top-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
              <p className="text-[14px] font-semibold text-brand-blue">
                {selectedCompany.industry}
              </p>
              <h2 className="mt-1 text-[26px] font-bold tracking-[-0.025em] text-ink">
                {selectedCompany.companyName}
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-ink">
                {selectedCompany.description}
              </p>
              <div className="mt-5 space-y-3 border-t border-sand-deep pt-4 text-[16px] text-ink">
                <div className="flex items-center gap-3">
                  <Users className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>{selectedCompany.companySize} employees</span>
                </div>
                <div className="flex items-center gap-3">
                  <MapPin className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>{selectedCompany.location}</span>
                </div>
                <div className="flex items-center gap-3">
                  <UserCircle2 className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>Contact: {selectedCompany.contactName}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 shrink-0 text-brand-blue" />
                  <span>{selectedCompany.companyEmail}</span>
                </div>
              </div>
              {safeExternalUrl(selectedCompany.website) && (
                <div className="mt-6">
                  <a
                    href={safeExternalUrl(selectedCompany.website)!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-brand-green px-5 py-2.5 text-[16px] font-semibold text-surface hover:bg-brand-green-hover"
                  >
                    Visit company website
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}
    </div>
  );
}
