import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Mail,
  MonitorSmartphone,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  clearExpiredGmailToken,
  disconnectGmail,
  googleSignInForGmail,
  subscribeGmailAuth,
} from '../lib/gmailAuth';
import type {
  ActivityLogItem,
  NotificationSettings,
  SafeUser,
} from '../types/domainguard';
import {
  FieldLabel,
  INPUT_CLASS,
  OutlineButton,
  PrimaryButton,
  StatusMessage,
} from './DesignPrimitives';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ConfirmActionModal } from './ConfirmActionModal';

interface ActivityTeamViewProps {
  user: SafeUser;
  logs: ActivityLogItem[];
  devices: Array<{ id: string; deviceLabel: string; firstSeenAt: string; lastSeenAt: string }>;
  settings: NotificationSettings | null;
  section: 'activity' | 'settings';
  onRefresh: () => Promise<void>;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ActivityTeamView({
  user,
  logs,
  devices,
  settings,
  section,
  onRefresh,
}: ActivityTeamViewProps) {
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [testRecipient, setTestRecipient] = useState(user.email);
  const [confirmTestOpen, setConfirmTestOpen] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeGmailAuth((gmailUser, token) => {
      setGmailConnected(Boolean(token));
      setGmailEmail(gmailUser?.email || null);
    });
    return unsubscribe;
  }, []);

  const handleConnectGoogle = async () => {
    setNotice(null);
    setConnectingGoogle(true);
    try {
      const res = await googleSignInForGmail();
      setNotice({
        type: 'success',
        text: `Gmail API connected (${res.user.email || 'Google account'}).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text:
          (err as Error).message ||
          'Could not connect Google account. Please allow pop-ups and try again.',
      });
    } finally {
      setConnectingGoogle(false);
    }
  };

  const executeSendTestEmail = async () => {
    setConfirmTestOpen(false);
    setNotice(null);
    setSendingTest(true);
    try {
      const res = await api.sendGmailTest({
        to: testRecipient.trim(),
        subject: 'DomainGuard Gmail API Test',
        message: `Hello ${user.fullName}! Your Gmail API (OAuth) connection in DomainGuard is working.`,
      });
      setNotice({ type: 'success', text: res.message });
      await onRefresh();
    } catch (err) {
      const typed = err as Error & { status?: number; payload?: { gmailAuthError?: boolean } };
      if (typed.payload?.gmailAuthError) {
        clearExpiredGmailToken();
      }
      setNotice({ type: 'error', text: typed.message });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSettingToggle = async (
    key: 'emailEnabled' | 'inAppEnabled',
    value: boolean,
  ) => {
    setBusy(key);
    setNotice(null);
    try {
      await api.updateSettings({ [key]: value });
      setNotice({ type: 'success', text: 'Notification settings saved.' });
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  if (section === 'settings') {
    const items: Array<{
      key: 'emailEnabled' | 'inAppEnabled';
      title: string;
      desc: string;
    }> = [
      {
        key: 'emailEnabled',
        title: 'Email notifications',
        desc: 'Send domain expiry reminders (30, 7, 1, and 0 days) to your registered email address.',
      },
      {
        key: 'inAppEnabled',
        title: 'In-app notifications',
        desc: 'Show expiry alerts inside your personal DomainGuard notification inbox.',
      },
    ];

    return (
      <>
        <div className="space-y-6">
          <div>
            <h1 className="text-[clamp(1.9rem,3vw,2.4rem)] font-bold tracking-[-0.025em] text-ink">
              Notification Settings
            </h1>
            <p className="mt-1 text-[16px] text-ink-muted">
              Manage your personal email delivery and expiry alert preferences for {user.email}.
            </p>
          </div>

          {notice && <StatusMessage type={notice.type}>{notice.text}</StatusMessage>}

          <div className="dg-card rounded-2xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5 text-[19px] font-bold text-ink">
                  <Mail className="h-5 w-5 text-brand-blue" />
                  Google Account (Gmail API & Firestore Sync)
                </div>
                <p className="mt-1 text-[16px] text-ink-muted">
                  {gmailConnected
                    ? `Connected as ${gmailEmail || 'Google account'}. OTP emails, expiry reminders, and Firestore database sync are active.`
                    : 'Sign in with Google to send OTP/expiry emails via Gmail API and sync your domains to Cloud Firestore.'}
                </p>
              </div>
              {gmailConnected ? (
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-green">
                    <CheckCircle2 className="h-4 w-4" />
                    Connected
                  </span>
                  <OutlineButton onClick={() => void disconnectGmail()}>
                    Disconnect
                  </OutlineButton>
                </div>
              ) : (
                <GoogleSignInButton onClick={handleConnectGoogle} loading={connectingGoogle} />
              )}
            </div>

            {gmailConnected && (
              <div className="mt-5 flex flex-col gap-3 border-t border-sand-deep pt-5 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <FieldLabel htmlFor="gmail-test-recipient">Send a test email to</FieldLabel>
                  <input
                    id="gmail-test-recipient"
                    type="email"
                    value={testRecipient}
                    onChange={(e) => setTestRecipient(e.target.value)}
                    placeholder="you@company.com"
                    className={INPUT_CLASS}
                  />
                </div>
                <PrimaryButton
                  disabled={sendingTest || !testRecipient.trim()}
                  onClick={() => setConfirmTestOpen(true)}
                  className="min-h-[46px]"
                >
                  <Send className="h-4 w-4" />
                  {sendingTest ? 'Sending...' : 'Send Test Email'}
                </PrimaryButton>
              </div>
            )}
          </div>

          <div className="dg-card divide-y divide-sand-deep overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between gap-4 px-6 py-5">
              <div>
                <div className="flex items-center gap-2 text-[17px] font-semibold text-ink">
                  <Lock className="h-4 w-4 text-brand-blue" />
                  Security & OTP alerts
                </div>
                <p className="mt-1 text-[16px] text-ink-muted">
                  OTP verification and new device security alerts always remain enabled.
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] font-semibold text-brand-green">
                <CheckCircle2 className="h-4 w-4" />
                Always On
              </span>
            </div>

            {settings &&
              items.map((item) => {
                const checked = settings[item.key];
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 px-6 py-5"
                  >
                    <div>
                      <div className="text-[17px] font-semibold text-ink">{item.title}</div>
                      <p className="mt-1 text-[16px] text-ink-muted">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy === item.key}
                      onClick={() => void handleSettingToggle(item.key, !checked)}
                      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        checked ? 'bg-brand-green' : 'bg-ink/30'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full bg-surface transition-transform ${
                          checked ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
          </div>
        </div>

        <ConfirmActionModal
          open={confirmTestOpen}
          title="Send test email via Gmail?"
          description="Confirm sending a verification test message from your connected Gmail account."
          details={[
            { label: 'From (Gmail)', value: gmailEmail || 'Connected Google account' },
            { label: 'To', value: testRecipient.trim() },
            { label: 'Subject', value: 'DomainGuard Gmail API Test' },
          ]}
          confirmLabel="Confirm & Send"
          busy={sendingTest}
          onCancel={() => setConfirmTestOpen(false)}
          onConfirm={() => void executeSendTestEmail()}
        />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[clamp(1.9rem,3vw,2.4rem)] font-bold tracking-[-0.025em] text-ink">
          Security & Activity Log
        </h1>
        <p className="mt-1 text-[16px] text-ink-muted">
          Personal audit trail of your logins, OTP verifications, and domain updates.
        </p>
      </div>

      {devices.length > 0 && (
        <div className="dg-card rounded-2xl p-6">
          <div className="mb-3 flex items-center gap-2 text-[17px] font-bold text-ink">
            <MonitorSmartphone className="h-5 w-5 text-brand-blue" />
            Your Verified Devices
          </div>
          <div className="divide-y divide-sand-deep">
            {devices.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-[16px]"
              >
                <span className="font-semibold text-ink">{d.deviceLabel}</span>
                <span className="font-mono-tabular text-[14px] text-ink-muted">
                  First seen {formatTime(d.firstSeenAt)} · Last seen {formatTime(d.lastSeenAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="dg-card divide-y divide-sand-deep overflow-hidden rounded-2xl">
        {logs.length === 0 ? (
          <p className="px-6 py-10 text-center text-[16px] text-ink-muted">
            No activity recorded yet.
          </p>
        ) : (
          logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col gap-1 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex items-center gap-2 text-[16px] font-medium text-ink">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-brand-blue" />
                  {log.details}
                </div>
                <div className="mt-1 text-[14px] text-ink-muted">
                  {log.actorName} · {log.deviceLabel} · IP {log.ipAddress}
                </div>
              </div>
              <span className="font-mono-tabular shrink-0 text-[14px] text-ink-muted">
                {formatTime(log.createdAt)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
