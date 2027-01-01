import { useState } from 'react';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  CircleDot,
  Info,
  Mail,
  MailOpen,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api';
import type { EmailOutboxItem, NotificationItem } from '../types/domainguard';
import { OutlineButton, PrimaryButton, SecondaryButton } from './DesignPrimitives';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  emailLogs: EmailOutboxItem[];
  onRefresh: () => Promise<void>;
}

const TYPE_LABELS: Record<string, string> = {
  registration: 'Domain Added',
  deadline_reminder: 'Expiry Reminder',
  expiry: 'Expiry Alert',
  new_device: 'New Device Login',
  security: 'Security Alert',
  otp: 'OTP Verification',
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationsView({
  notifications,
  emailLogs,
  onRefresh,
}: NotificationsViewProps) {
  const [tab, setTab] = useState<'in_app' | 'email'>('in_app');
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleRunScan = async () => {
    setScanning(true);
    setScanMsg(null);
    try {
      const res = await api.runExpiryScan();
      setScanMsg(
        `Checked ${res.domainsChecked} ${res.domainsChecked === 1 ? 'domain' : 'domains'} · ${res.remindersSent} new ${res.remindersSent === 1 ? 'reminder' : 'reminders'} sent (duplicate reminders skipped).`,
      );
      await onRefresh();
    } catch (err) {
      setScanMsg((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead();
    await onRefresh();
  };

  const handleMarkAllUnread = async () => {
    await api.markAllNotificationsUnread();
    await onRefresh();
  };

  const handleToggleRead = async (notification: NotificationItem) => {
    setBusyId(notification.id);
    try {
      await api.setNotificationRead(notification.id, !notification.isRead);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.9rem,3vw,2.45rem)] font-bold tracking-[-0.03em] text-ink">
            Notifications &{' '}
            <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
              email log
            </span>
          </h1>
          <p className="mt-1.5 text-[16px] text-ink-muted">
            Automated daily checks send both email and in-app reminders 30, 7, and 1 days before expiry, and on the expiry date, without duplicates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {unreadCount > 0 && (
            <SecondaryButton onClick={handleMarkAllRead}>
              <CheckCheck className="h-4 w-4" />
              Mark all read
            </SecondaryButton>
          )}
          {notifications.length > 0 && unreadCount < notifications.length && (
            <OutlineButton onClick={handleMarkAllUnread}>
              <Mail className="h-4 w-4" />
              Mark all unread
            </OutlineButton>
          )}
          <PrimaryButton disabled={scanning} onClick={handleRunScan}>
            <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Checking...' : 'Check Expiry Now'}
          </PrimaryButton>
        </div>
      </div>

      {scanMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-brand-blue/35 bg-blue-soft px-4 py-3.5 text-[15px] font-medium text-ink">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-blue" />
          <span>{scanMsg}</span>
        </div>
      )}

      <div className="flex w-fit items-center gap-1 rounded-xl border border-sand-deep bg-surface/95 p-1 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('in_app')}
          className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors ${
            tab === 'in_app' ? 'bg-brand-green text-surface' : 'text-ink hover:bg-sand'
          }`}
        >
          <Bell className="h-4 w-4" />
          In-App Notifications ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('email')}
          className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors ${
            tab === 'email' ? 'bg-brand-green text-surface' : 'text-ink hover:bg-sand'
          }`}
        >
          <Mail className="h-4 w-4" />
          Email Log ({emailLogs.length})
        </button>
      </div>

      {tab === 'in_app' ? (
        <div className="dg-card divide-y divide-sand-deep overflow-hidden rounded-2xl">
          {notifications.length === 0 ? (
            <p className="px-6 py-12 text-center text-[16px] text-ink-muted">
              No notifications yet.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`flex flex-col gap-3 px-6 py-5 transition-colors sm:flex-row sm:items-start sm:justify-between ${
                  !n.isRead ? 'bg-blue-soft/65' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-ink-muted">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        !n.isRead ? 'text-brand-blue' : 'text-brand-green'
                      }`}
                    >
                      {!n.isRead ? (
                        <>
                          <CircleDot className="h-3.5 w-3.5" />
                          Unread
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Read
                        </>
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-ink">
                      {TYPE_LABELS[n.type] || n.type}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(n.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{n.channel === 'both' ? 'Email + In-App' : n.channel}</span>
                  </div>
                  <h3 className="mt-1.5 text-[17px] font-semibold text-ink">{n.title}</h3>
                  <p className="mt-1 text-[16px] leading-relaxed text-ink-muted">{n.message}</p>
                </div>

                <OutlineButton
                  disabled={busyId === n.id}
                  onClick={() => void handleToggleRead(n)}
                  className="min-h-[40px] shrink-0 px-4 py-2 text-[15px]"
                >
                  {n.isRead ? (
                    <>
                      <Mail className="h-4 w-4 text-brand-blue" />
                      Mark as unread
                    </>
                  ) : (
                    <>
                      <MailOpen className="h-4 w-4 text-brand-green" />
                      Mark as read
                    </>
                  )}
                </OutlineButton>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="dg-card divide-y divide-sand-deep overflow-hidden rounded-2xl">
          {emailLogs.length === 0 ? (
            <p className="px-6 py-12 text-center text-[16px] text-ink-muted">
              No emails dispatched yet.
            </p>
          ) : (
            emailLogs.map((e) => (
              <div key={e.id} className="px-6 py-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-ink-muted">
                  <span>
                    To: <strong className="font-semibold text-ink">{e.toName}</strong> &lt;{e.toEmail}&gt;
                  </span>
                  <span className="font-mono-tabular">
                    {TYPE_LABELS[e.category] || e.category} · {formatDateTime(e.sentAt)}
                  </span>
                </div>
                <h3 className="mt-1.5 text-[17px] font-semibold text-ink">{e.subject}</h3>
                <pre className="mt-2.5 whitespace-pre-wrap rounded-xl border border-sand-deep bg-sand-light p-4 font-sans text-[15px] leading-relaxed text-ink">
                  {e.body}
                </pre>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
