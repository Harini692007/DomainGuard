import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock3,
  Globe,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { api, setAuthToken } from '../lib/api';
import { auth, FIRESTORE_UPGRADE_URL } from '../lib/firebase';
import { syncWorkspaceToFirestore } from '../lib/firestoreSync';
import { DomainsView } from './DomainsView';
import { NotificationsView } from './NotificationsView';
import { ActivityTeamView } from './ActivityTeamView';
import { BrandLogo, GlassErrorState, GlassLoadingSkeleton } from './DesignPrimitives';
import type {
  ActivityLogItem,
  DashboardSummary,
  DomainRecord,
  EmailOutboxItem,
  NotificationItem,
  NotificationSettings,
  SafeUser,
  ThemeMode,
} from '../types/domainguard';

type DashTab = 'overview' | 'domains' | 'notifications' | 'activity' | 'settings';

interface DashboardShellProps {
  user: SafeUser;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackToLanding: () => void;
  onOpenRolePortal: () => void;
  onSignedOut: () => void;
}

const NAV_ITEMS: Array<{ id: DashTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'domains', label: 'Domains', icon: Globe },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'activity', label: 'Activity Log', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function formatAccountType(user: SafeUser) {
  return user.accountType === 'developer' ? 'Developer' : 'Company';
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DashboardShell({
  user,
  onBackToLanding,
  onSignedOut,
}: DashboardShellProps) {
  const [tab, setTab] = useState<DashTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailOutboxItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [devices, setDevices] = useState<
    Array<{ id: string; deviceLabel: string; firstSeenAt: string; lastSeenAt: string }>
  >([]);
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [firestoreWarning, setFirestoreWarning] = useState<{
    message: string;
    isQuotaExceeded: boolean;
  } | null>(null);
  const [syncSeq, setSyncSeq] = useState(0);
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
    });
    return unsubscribe;
  }, []);

  const refreshAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [sumRes, domRes, notRes, actRes, setRes] = await Promise.all([
        api.getSummary(),
        api.getDomains(),
        api.getNotifications(),
        api.getActivity(),
        api.getSettings(),
      ]);
      setSummary(sumRes);
      setDomains(domRes.domains);
      setNotifications(notRes.notifications);
      setEmailLogs(notRes.emailLogs);
      setLogs(actRes.logs);
      setDevices(actRes.devices);
      setSettings(setRes.settings);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (loading || !firebaseUser?.emailVerified || syncInFlightRef.current) return;
    let cancelled = false;
    syncInFlightRef.current = true;
    void syncWorkspaceToFirestore({
      user,
      domains,
      notifications,
      settings,
    })
      .then(() => {
        if (!cancelled) {
          setFirestoreWarning(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const rawMsg = err instanceof Error ? err.message : String(err);
        let parsedMsg = rawMsg;
        try {
          const parsed = JSON.parse(rawMsg) as { error?: string };
          if (parsed && typeof parsed.error === 'string') {
            parsedMsg = parsed.error;
          }
        } catch {
          // Keep raw message
        }
        const isQuota =
          /quota exceeded|resource-exhausted|free daily/i.test(parsedMsg);
        setFirestoreWarning({
          message: isQuota
            ? 'Firestore daily free-tier quota was reached. Your domains remain safely stored in the DomainGuard database, and Firestore quota resets at midnight Pacific.'
            : `Cloud Firestore sync paused (${parsedMsg}). Your domains remain saved in the DomainGuard database.`,
          isQuotaExceeded: isQuota,
        });
      })
      .finally(() => {
        syncInFlightRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [loading, firebaseUser, user, domains, notifications, settings, syncSeq]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local memory token regardless
    }
    setAuthToken(null);
    onSignedOut();
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const upcomingUrgent = domains.filter((d) => d.status !== 'cancelled' && d.daysRemaining <= 30);

  const buckets = [
    { label: 'Expired', count: domains.filter((d) => d.daysRemaining < 0).length, color: 'bg-status-red' },
    { label: 'Today', count: domains.filter((d) => d.daysRemaining === 0).length, color: 'bg-status-red' },
    { label: '1d', count: domains.filter((d) => d.daysRemaining === 1).length, color: 'bg-status-red' },
    { label: '2–7d', count: domains.filter((d) => d.daysRemaining >= 2 && d.daysRemaining <= 7).length, color: 'bg-status-red' },
    { label: '8–30d', count: domains.filter((d) => d.daysRemaining > 7 && d.daysRemaining <= 30).length, color: 'bg-status-amber' },
    { label: '>30d', count: domains.filter((d) => d.daysRemaining > 30).length, color: 'bg-brand-green' },
  ];
  const maxBucket = Math.max(...buckets.map((b) => b.count), 1);

  return (
    <div className="relative z-10 flex min-h-screen text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[268px] shrink-0 flex-col border-r border-sand-deep bg-surface/95 backdrop-blur-md lg:flex">
        <div className="flex h-[74px] items-center justify-between border-b border-sand-deep bg-sand/65 px-6">
          <button
            type="button"
            onClick={onBackToLanding}
            className="cursor-pointer text-left"
          >
            <BrandLogo />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 p-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-[46px] w-full cursor-pointer items-center justify-between rounded-xl px-4 py-2.5 text-[16px] font-medium transition-all duration-150 ease-glide ${
                  active
                    ? 'bg-brand-green text-surface shadow-sm'
                    : 'text-ink hover:bg-sand hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-surface' : 'text-brand-blue'}`}
                    strokeWidth={2}
                  />
                  {item.label}
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span
                    className={`font-mono-tabular text-[13px] font-bold ${
                      active ? 'text-surface' : 'text-brand-blue'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-sand-deep bg-sand/45 p-4">
          <div className="px-2 pb-3">
            <div className="truncate text-[16px] font-semibold text-ink">{user.companyName}</div>
            <div className="mt-0.5 truncate text-[14px] font-medium text-ink-muted">
              {formatAccountType(user)} · {user.email}
            </div>
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={onBackToLanding}
              className="flex min-h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[15px] font-medium text-ink hover:bg-sand"
            >
              <ArrowLeft className="h-4 w-4 text-brand-blue" />
              Home Page
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex min-h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[15px] font-semibold text-status-red hover:bg-red-soft"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-ink/45" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-[280px] flex-col bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-sand-deep pb-4">
              <BrandLogo size="sm" />
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-ink hover:bg-sand"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 flex-1 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-[46px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-[16px] font-medium ${
                      active ? 'bg-brand-green text-surface' : 'text-ink hover:bg-sand'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`h-4 w-4 ${active ? 'text-surface' : 'text-brand-blue'}`} />
                      {item.label}
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono-tabular text-[13px] font-bold">{unreadCount}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-4 flex min-h-[46px] w-full cursor-pointer items-center gap-2 rounded-lg px-4 py-2.5 text-[16px] font-semibold text-status-red hover:bg-red-soft"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[74px] items-center justify-between gap-4 border-b border-sand-deep bg-surface/95 px-5 backdrop-blur-md md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-ink/20 bg-surface text-ink hover:bg-sand lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate text-[16px] text-ink-muted">
              {user.companyName} /{' '}
              <span className="font-semibold text-ink">
                {NAV_ITEMS.find((i) => i.id === tab)?.label}
              </span>
            </div>
          </div>

          <div className="relative flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setBellOpen((prev) => !prev)}
              className="relative flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand-blue px-4 text-[15px] font-semibold text-surface shadow-sm transition-colors hover:bg-brand-blue-hover"
            >
              <Bell className="h-4 w-4" />
              <span className="font-mono-tabular">{unreadCount}</span>
            </button>

            {bellOpen && (
              <div className="dg-card animate-panel-enter absolute right-0 top-12 z-40 w-[330px] rounded-2xl p-4">
                <div className="flex items-center justify-between border-b border-sand-deep px-1 pb-3">
                  <span className="text-[16px] font-semibold text-ink">Recent Notifications</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      setTab('notifications');
                    }}
                    className="cursor-pointer text-[14px] font-semibold text-brand-blue hover:underline"
                  >
                    View all
                  </button>
                </div>
                <div className="max-h-[300px] divide-y divide-sand-deep overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="py-6 text-center text-[15px] text-ink-muted">No notifications yet.</p>
                  ) : (
                    notifications.slice(0, 5).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={async () => {
                          await api.setNotificationRead(n.id, true);
                          await refreshAll();
                          setBellOpen(false);
                          setTab('notifications');
                        }}
                        className="w-full cursor-pointer px-2 py-3 text-left transition-colors hover:bg-sand-light"
                      >
                        <div className="text-[15px] font-semibold text-ink">{n.title}</div>
                        <div className="mt-0.5 line-clamp-2 text-[14px] text-ink-muted">
                          {n.message}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1220px] flex-1 px-5 py-8 md:px-8 animate-panel-enter">
          {firestoreWarning && (
            <div
              role="status"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-amber/40 bg-amber-50/90 px-4 py-3 text-[15px] text-ink"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-amber" />
                <div>
                  <span>{firestoreWarning.message}</span>
                  {firestoreWarning.isQuotaExceeded && (
                    <span className="ml-2">
                      <a
                        href={FIRESTORE_UPGRADE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-brand-blue underline"
                      >
                        View Firestore database quota
                      </a>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFirestoreWarning(null);
                    setSyncSeq((s) => s + 1);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink/20 bg-surface px-3 py-1.5 text-[14px] font-semibold text-ink hover:bg-sand"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry sync
                </button>
                <button
                  type="button"
                  onClick={() => setFirestoreWarning(null)}
                  aria-label="Dismiss sync notice"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <GlassLoadingSkeleton rows={3} />
          ) : loadError ? (
            <GlassErrorState message={loadError} onRetry={refreshAll} />
          ) : tab === 'overview' && summary ? (
            <div className="space-y-7">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h1 className="text-[clamp(1.95rem,3vw,2.55rem)] font-bold tracking-[-0.03em] text-ink">
                    Your Domain{' '}
                    <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
                      overview
                    </span>
                  </h1>
                  <p className="mt-1.5 text-[16px] text-ink-muted">
                    {user.companyName} ({formatAccountType(user)}
                    {user.companyLocation ? ` · ${user.companyLocation}` : ''}) · Daily expiry alerts active for 30, 7, 1, and 0 days.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('domains')}
                  className="min-h-[44px] shrink-0 cursor-pointer rounded-lg bg-brand-green px-6 py-2.5 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-green-hover"
                >
                  Manage Domains
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'My Domains',
                    value: summary.totalDomains,
                    sub: `${summary.activeHealthy} safe (>30d)`,
                    accent: 'text-brand-blue',
                    icon: Globe,
                  },
                  {
                    label: 'Expiring Soon (≤ 30d)',
                    value: summary.expiring30Days,
                    sub: `${summary.autoRenewOff} auto-renew off`,
                    accent: 'text-status-amber',
                    icon: Clock3,
                  },
                  {
                    label: 'Critical / Expired',
                    value: summary.expiring7Days + summary.expiredCount,
                    sub: `${summary.expiredCount} already expired`,
                    accent: 'text-status-red',
                    icon: AlertOctagon,
                  },
                  {
                    label: 'Total Paid',
                    value: formatInr(summary.totalSpendInr),
                    sub: `${summary.unreadNotifications} unread alerts`,
                    accent: 'text-brand-green',
                    icon: IndianRupee,
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div
                      key={kpi.label}
                      className="dg-card rounded-2xl px-6 py-5 transition-transform duration-150 ease-glide hover:-translate-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[15px] font-medium text-ink-muted">
                        <span>{kpi.label}</span>
                        <Icon className={`h-4 w-4 shrink-0 ${kpi.accent}`} />
                      </div>
                      <div className="font-mono-tabular mt-2 text-[32px] font-bold leading-none tracking-[-0.03em] text-ink">
                        {kpi.value}
                      </div>
                      <div className="mt-2.5 text-[14px] font-medium text-ink-muted">{kpi.sub}</div>
                    </div>
                  );
                })}
              </div>

              <div className="dg-card rounded-2xl p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[20px] font-bold text-ink">Expiry Reminder Horizon</h2>
                    <p className="mt-1 text-[16px] text-ink-muted">
                      Domains grouped by your automated 30-day, 7-day, 1-day, and expiry-day reminder schedule.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[14px] font-medium text-ink">
                    <span className="inline-flex items-center gap-1.5 text-status-red">
                      <AlertOctagon className="h-4 w-4" /> Expired / ≤7d
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-status-amber">
                      <Clock3 className="h-4 w-4" /> Expiring Soon (≤30d)
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-brand-green">
                      <CheckCircle2 className="h-4 w-4" /> Safe (&gt;30d)
                    </span>
                  </div>
                </div>
                <div className="mt-6 grid grid-cols-6 items-end gap-2 sm:gap-3">
                  {buckets.map((b) => (
                    <div key={b.label} className="flex flex-col items-center gap-2">
                      <span className="font-mono-tabular text-[15px] font-bold text-ink">
                        {b.count}
                      </span>
                      <div className="flex h-[120px] w-full items-end rounded-lg border border-sand-deep bg-sand-light p-1">
                        <div
                          className={`w-full rounded transition-all duration-300 ${b.color}`}
                          style={{
                            height: b.count > 0 ? `${Math.max((b.count / maxBucket) * 100, 14)}%` : '0%',
                          }}
                        />
                      </div>
                      <span className="font-mono-tabular text-[13px] font-semibold text-ink">
                        {b.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="dg-card overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between border-b border-sand-deep bg-sand/75 px-6 py-4">
                  <h2 className="text-[19px] font-bold text-ink">Upcoming Expiries (≤ 30 Days)</h2>
                  <button
                    type="button"
                    onClick={() => setTab('domains')}
                    className="cursor-pointer text-[15px] font-semibold text-brand-blue hover:underline"
                  >
                    Manage all domains
                  </button>
                </div>
                <div className="divide-y divide-sand-deep">
                  {domains.length === 0 ? (
                    <div className="px-6 py-10 text-center">
                      <p className="text-[16px] text-ink-muted">
                        You have not added any domains yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => setTab('domains')}
                        className="mt-3 cursor-pointer text-[15px] font-semibold text-brand-blue hover:underline"
                      >
                        Add your first domain
                      </button>
                    </div>
                  ) : upcomingUrgent.length === 0 ? (
                    <p className="flex items-center gap-2 px-6 py-10 text-[16px] font-medium text-brand-green">
                      <CheckCircle2 className="h-5 w-5" />
                      All of your domains are safe with no expiries in the next 30 days.
                    </p>
                  ) : (
                    upcomingUrgent.map((d) => {
                      const isCritical = d.daysRemaining <= 7;
                      return (
                        <div
                          key={d.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-[16px] transition-colors hover:bg-sand-light"
                        >
                          <div>
                            <div className="font-semibold text-ink">{d.domainName}</div>
                            <div className="text-[14px] text-ink-muted">
                              Purchased {d.purchaseDate} · {d.planYears} {d.planYears === 1 ? 'Year' : 'Years'} · {formatInr(d.amountPaid)}
                            </div>
                          </div>
                          <div className="font-mono-tabular text-right">
                            <div
                              className={`inline-flex items-center gap-1.5 font-semibold ${
                                isCritical ? 'text-status-red' : 'text-status-amber'
                              }`}
                            >
                              {isCritical ? (
                                <AlertOctagon className="h-4 w-4" />
                              ) : (
                                <Clock3 className="h-4 w-4" />
                              )}
                              {d.daysRemaining < 0
                                ? `Expired ${Math.abs(d.daysRemaining)}d ago`
                                : d.daysRemaining === 0
                                  ? 'Expires Today'
                                  : isCritical
                                    ? `Critical · ${d.daysRemaining}d left`
                                    : `Expiring Soon · ${d.daysRemaining}d left`}
                            </div>
                            <div className="text-[14px] text-ink-muted">{d.expiryDate}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ) : tab === 'domains' ? (
            <DomainsView domains={domains} onRefresh={refreshAll} />
          ) : tab === 'notifications' ? (
            <NotificationsView
              notifications={notifications}
              emailLogs={emailLogs}
              onRefresh={refreshAll}
            />
          ) : tab === 'activity' || tab === 'settings' ? (
            <ActivityTeamView
              user={user}
              logs={logs}
              devices={devices}
              settings={settings}
              section={tab}
              onRefresh={refreshAll}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
