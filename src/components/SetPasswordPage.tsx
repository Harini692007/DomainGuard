import { useEffect, useState } from 'react';
import { ArrowRight, KeyRound, Lock } from 'lucide-react';
import { api } from '../lib/api';
import type { ThemeMode } from '../types/domainguard';
import {
  BrandLogo,
  FieldLabel,
  GlassCard,
  GlassLoadingSkeleton,
  INPUT_CLASS,
  PrimaryButton,
  StatusMessage,
} from './DesignPrimitives';

interface SetPasswordPageProps {
  token: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onComplete: (email: string) => void;
  onBackHome: () => void;
}

export function SetPasswordPage({
  token,
  onComplete,
  onBackHome,
}: SetPasswordPageProps) {
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<{
    fullName: string;
    email: string;
    companyName: string;
  } | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getInviteInfo(token)
      .then((res) => {
        if (!active) return;
        setInfo({
          fullName: res.fullName,
          email: res.email,
          companyName: res.companyName,
        });
      })
      .catch((err) => {
        if (!active) return;
        setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.acceptInvite(token, password);
      setSuccess(res.message);
      window.setTimeout(() => onComplete(res.email), 1200);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative z-10 flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1360px] items-center justify-between px-6 md:px-12">
          <button
            type="button"
            onClick={onBackHome}
            className="cursor-pointer text-left"
          >
            <BrandLogo />
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[540px] flex-1 items-center justify-center px-6 py-12 animate-panel-enter">
        {loading ? (
          <GlassLoadingSkeleton rows={1} />
        ) : !info ? (
          <GlassCard className="w-full text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-soft text-status-red">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="text-[24px] font-bold text-ink">
              Invite link unavailable
            </h1>
            <p className="mt-2 text-[16px] text-ink-muted">
              {error || 'This developer invite link is invalid or has expired.'}
            </p>
            <div className="mt-6">
              <PrimaryButton onClick={onBackHome}>Back to home</PrimaryButton>
            </div>
          </GlassCard>
        ) : (
          <GlassCard className="w-full">
            <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
              <KeyRound className="h-5 w-5" />
            </div>
            <p className="text-[14px] font-semibold text-brand-blue">
              Developer Invite · {info.companyName}
            </p>
            <h1 className="mt-1 text-[28px] font-bold tracking-[-0.025em] text-ink">
              Set your password
            </h1>
            <p className="mt-2 text-[16px] text-ink-muted">
              Welcome, <strong className="font-semibold text-ink">{info.fullName}</strong>. Choose a password for{' '}
              <strong className="font-semibold text-ink">{info.email}</strong>.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div>
                <FieldLabel htmlFor="invite-password" required>
                  New password
                </FieldLabel>
                <input
                  id="invite-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <FieldLabel htmlFor="invite-confirm" required>
                  Confirm password
                </FieldLabel>
                <input
                  id="invite-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter your password"
                  className={INPUT_CLASS}
                />
              </div>

              {error && <StatusMessage type="error">{error}</StatusMessage>}
              {success && <StatusMessage type="success">{success}</StatusMessage>}

              <PrimaryButton type="submit" disabled={submitting} className="w-full py-3 text-[16px]">
                {submitting ? 'Activating account...' : 'Set password & continue'}
                <ArrowRight className="h-4 w-4" />
              </PrimaryButton>
            </form>
          </GlassCard>
        )}
      </main>
    </div>
  );
}
