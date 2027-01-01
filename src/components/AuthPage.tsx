import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import {
  clearExpiredGmailToken,
  disconnectGmail,
  googleSignInForGmail,
  subscribeGmailAuth,
} from '../lib/gmailAuth';
import type { OtpChallengeResponse, SafeUser } from '../types/domainguard';
import {
  BrandLogo,
  FieldLabel,
  INPUT_CLASS,
  OutlineButton,
  PrimaryButton,
  StatusMessage,
} from './DesignPrimitives';
import { GoogleSignInButton } from './GoogleSignInButton';

type AuthMode = 'login' | 'register';
type SignupAccountType = 'developer' | 'company';

interface FieldErrors {
  accountType?: string;
  companyName?: string;
  companyLocation?: string;
  email?: string;
  password?: string;
}

interface AuthPageProps {
  initialMode: AuthMode;
  prefillEmail?: string;
  onBackHome: () => void;
  onAuthenticated: (user: SafeUser, isNewDevice: boolean) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function AuthPage({
  initialMode,
  prefillEmail = '',
  onBackHome,
  onAuthenticated,
}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [accountType, setAccountType] = useState<SignupAccountType | null>(null);

  const [companyName, setCompanyName] = useState('');
  const [companyLocation, setCompanyLocation] = useState('');
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [showGmailOptions, setShowGmailOptions] = useState(false);

  const [challenge, setChallenge] = useState<OtpChallengeResponse | null>(null);
  const [challengeKind, setChallengeKind] = useState<AuthMode>(initialMode);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [resendLeft, setResendLeft] = useState(30);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [locked, setLocked] = useState(false);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loginFailedAuth, setLoginFailedAuth] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const unsubscribe = subscribeGmailAuth((user, token) => {
      setGmailConnected(Boolean(token));
      setGmailEmail(user?.email || null);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    setMode(initialMode);
    if (prefillEmail) setEmail(prefillEmail);
    setAccountType(null);
    setFieldErrors({});
    setError(null);
    setLoginFailedAuth(false);
    setStatusNote(null);
    setChallenge(null);
    setDigits(['', '', '', '', '', '']);
    setAttemptsUsed(0);
    setLocked(false);
  }, [initialMode, prefillEmail]);

  useEffect(() => {
    if (!challenge) return;
    const tick = () => {
      const now = Date.now();
      setSecondsLeft(Math.max(0, Math.floor((new Date(challenge.expiresAt).getTime() - now) / 1000)));
      setResendLeft(
        Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt).getTime() - now) / 1000)),
      );
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setChallenge(null);
    setFieldErrors({});
    setError(null);
    setLoginFailedAuth(false);
    setStatusNote(null);
    setPassword('');
    setShowPassword(false);
    setDigits(['', '', '', '', '', '']);
    setAttemptsUsed(0);
    setLocked(false);
    if (nextMode === 'register') {
      setAccountType(null);
    }
  };

  const selectAccountType = (type: SignupAccountType) => {
    setAccountType(type);
    setFieldErrors({});
    setError(null);
  };

  const clearFieldError = (key: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateCredentials = (): boolean => {
    const errors: FieldErrors = {};
    const cleanEmail = email.trim();
    const cleanCompany = companyName.trim();
    const cleanLocation = companyLocation.trim();

    if (mode === 'register') {
      if (!accountType) {
        errors.accountType = 'Please select whether you are a Developer or a Company.';
      }
      if (cleanCompany.length < 2) {
        errors.companyName = 'Company Name must be at least 2 characters.';
      }
      if (accountType === 'company' && cleanLocation.length < 2) {
        errors.companyLocation = 'Company Location must be at least 2 characters.';
      }
      if (!cleanEmail) {
        errors.email =
          accountType === 'company'
            ? 'Please enter your Company Email ID.'
            : 'Please enter your Email ID.';
      } else if (!EMAIL_PATTERN.test(cleanEmail)) {
        errors.email = 'Please enter a valid email address (example: name@company.com).';
      }
      if (!password) {
        errors.password = 'Please create a password.';
      } else if (password.length < 8) {
        errors.password = 'Password must be at least 8 characters long.';
      }
    } else {
      if (!cleanEmail) {
        errors.email = 'Please enter your Email ID.';
      } else if (!EMAIL_PATTERN.test(cleanEmail)) {
        errors.email = 'Please enter a valid email address (example: name@company.com).';
      }
      if (!password) {
        errors.password = 'Please enter your password.';
      } else if (password.length < 8) {
        errors.password = 'Password must be at least 8 characters long.';
      }
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError('Please review the highlighted fields and fix the errors below.');
      return false;
    }
    return true;
  };

  const applyChallenge = (res: OtpChallengeResponse, kind: AuthMode) => {
    setChallenge(res);
    setChallengeKind(kind);
    setDigits(['', '', '', '', '', '']);
    setAttemptsUsed(res.attemptsUsed);
    setLocked(false);
    setError(null);
    setStatusNote(res.message || `A 6-digit OTP was sent to ${res.email}.`);
    window.setTimeout(() => inputRefs.current[0]?.focus(), 80);
  };

  const handleConnectGoogle = async () => {
    setError(null);
    setConnectingGoogle(true);
    try {
      const res = await googleSignInForGmail();
      if (!email && res.user.email) {
        setEmail(res.user.email);
      }
      setStatusNote(`Gmail connected (${res.user.email || 'Google account'}).`);
    } catch (err) {
      setError(
        (err as Error).message ||
          'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.',
      );
    } finally {
      setConnectingGoogle(false);
    }
  };

  const executeCredentialsSubmit = async () => {
    setError(null);
    setLoginFailedAuth(false);
    setStatusNote(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        if (!accountType) {
          setError('Please choose whether you are a Developer or a Company.');
          return;
        }
        const res = await api.register({
          accountType,
          companyName: companyName.trim(),
          companyLocation: accountType === 'company' ? companyLocation.trim() : undefined,
          email: email.trim(),
          password,
        });
        applyChallenge(res, 'register');
      } else {
        const res = await api.login({
          email: email.trim(),
          password,
        });
        applyChallenge(res, res.pendingSignupVerification ? 'register' : 'login');
      }
    } catch (err) {
      const typed = err as Error & { status?: number; payload?: { gmailAuthError?: boolean } };
      if (typed.payload?.gmailAuthError) {
        clearExpiredGmailToken();
      }
      if (mode === 'login' && typed.status === 401) {
        setLoginFailedAuth(true);
      }
      setError(typed.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCredentialsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoginFailedAuth(false);
    setStatusNote(null);
    if (!validateCredentials()) {
      return;
    }
    void executeCredentialsSubmit();
  };

  const executeResendOtp = async () => {
    if (!challenge) return;
    setError(null);
    setResending(true);
    try {
      const res = await api.resendOtp(challenge.challengeId);
      applyChallenge(res, challengeKind);
    } catch (err) {
      const typed = err as Error & { status?: number; payload?: { gmailAuthError?: boolean } };
      if (typed.payload?.gmailAuthError) {
        clearExpiredGmailToken();
      }
      setError(typed.message);
    } finally {
      setResending(false);
    }
  };

  const handleResendOtp = () => {
    if (!challenge || resendLeft > 0) return;
    void executeResendOtp();
  };

  const applyOtpPaste = (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    if (!clean) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < clean.length; i += 1) {
      next[i] = clean[i];
    }
    setDigits(next);
    inputRefs.current[Math.min(clean.length, 5)]?.focus();
  };

  const handleDigitChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (clean.length > 1) {
      applyOtpPaste(clean);
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (clean && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const clean = pasted.replace(/\D/g, '');
    if (clean.length > 1) {
      e.preventDefault();
      applyOtpPaste(clean);
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    const code = digits.join('');
    if (!/^\d{6}$/.test(code)) {
      setError('Please enter all 6 digits of the verification OTP.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyOtp(challenge.challengeId, code);
      setAuthToken(res.token);
      onAuthenticated(res.user, res.isNewDevice);
    } catch (err) {
      const typed = err as Error & { payload?: { locked?: boolean; attemptsUsed?: number } };
      setError(typed.message);
      if (typeof typed.payload?.attemptsUsed === 'number') {
        setAttemptsUsed(typed.payload.attemptsUsed);
      }
      if (typed.payload?.locked) {
        setLocked(true);
      }
      setDigits(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative z-10 flex min-h-screen flex-col">
        <header className="sticky top-0 z-20 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
          <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 md:px-10">
            <button
              type="button"
              onClick={onBackHome}
              className="flex cursor-pointer items-center text-left"
            >
              <BrandLogo />
            </button>

            <OutlineButton onClick={onBackHome} className="px-4 py-2 text-[15px]">
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Home</span>
            </OutlineButton>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[600px] flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-12">
          <section className="dg-card animate-panel-enter rounded-2xl p-6 sm:p-9">
            {!challenge ? (
              <>
                <div className="text-center sm:text-left">
                  <p className="text-[14px] font-semibold tracking-wide text-brand-blue uppercase">
                    Account Access
                  </p>
                  <h1 className="mt-1 text-[28px] font-bold tracking-[-0.025em] text-ink sm:text-[32px]">
                    {mode === 'register' ? 'Create your account' : 'Log in to your account'}
                  </h1>
                  <p className="mt-1.5 text-[16px] leading-relaxed text-ink-muted">
                    {mode === 'register'
                      ? 'Verify your email with a 6-digit OTP before your account is created.'
                      : 'Enter your Email ID and password to receive a 6-digit verification OTP.'}
                  </p>
                </div>

                {/* Login / Sign Up Switcher */}
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="mt-6 grid grid-cols-2 gap-1.5 rounded-xl border border-sand-deep bg-sand p-1.5"
                >
                  {(
                    [
                      ['login', 'Login'],
                      ['register', 'Sign Up'],
                    ] as const
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={mode === tab}
                      onClick={() => switchMode(tab)}
                      className={`min-h-[44px] cursor-pointer rounded-lg px-4 py-2 text-[16px] font-semibold transition-all ${
                        mode === tab
                          ? 'bg-brand-green text-surface shadow-sm'
                          : 'text-ink hover:bg-surface/75'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Optional Gmail OAuth Delivery Bar (collapsed unless connected or toggled) */}
                {(gmailConnected || showGmailOptions) && (
                  <div className="mt-5 rounded-xl border border-sand-deep bg-sand-light p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-ink">
                          Optional Gmail API Delivery
                        </p>
                        <p className="mt-0.5 text-[14px] text-ink-muted">
                          {gmailConnected
                            ? `Connected as ${gmailEmail || 'Google account'} (SMTP fallback enabled).`
                            : 'Connect Google only if you want OTP emails sent from your own Gmail account.'}
                        </p>
                      </div>
                      {gmailConnected ? (
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="inline-flex items-center gap-1 text-[14px] font-semibold text-brand-green">
                            <CheckCircle2 className="h-4 w-4" />
                            Connected
                          </span>
                          <button
                            type="button"
                            onClick={() => void disconnectGmail()}
                            className="cursor-pointer text-[14px] font-semibold text-brand-blue underline-offset-2 hover:underline"
                          >
                            Disconnect
                          </button>
                        </div>
                      ) : (
                        <div className="shrink-0 sm:w-auto">
                          <GoogleSignInButton
                            onClick={handleConnectGoogle}
                            loading={connectingGoogle}
                            className="w-full sm:w-auto"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SIGN UP FLOW */}
                {mode === 'register' && (
                  <div className="mt-6">
                    <div className="rounded-xl border border-sand-deep bg-sand-light/70 p-4 sm:p-5">
                      <h2 className="text-[18px] font-semibold text-ink">
                        Are you a Developer or a Company?
                      </h2>
                      <p className="mt-1 text-[15px] text-ink-muted">
                        Choose one option below to continue with your sign-up details.
                      </p>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => selectAccountType('developer')}
                          aria-pressed={accountType === 'developer'}
                          className={`flex min-h-[76px] cursor-pointer items-center gap-3.5 rounded-xl border-2 px-4 py-3.5 text-left transition-all ${
                            accountType === 'developer'
                              ? 'border-brand-green bg-green-soft shadow-sm'
                              : 'border-ink/15 bg-surface hover:border-brand-blue'
                          }`}
                        >
                          <span
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${
                              accountType === 'developer'
                                ? 'bg-brand-green text-surface'
                                : 'bg-blue-soft text-brand-blue'
                            }`}
                          >
                            <Code2 className="h-5 w-5" />
                          </span>
                          <div>
                            <div className="text-[16px] font-semibold text-ink">Developer</div>
                            <div className="text-[14px] text-ink-muted">
                              Track assigned domains
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => selectAccountType('company')}
                          aria-pressed={accountType === 'company'}
                          className={`flex min-h-[76px] cursor-pointer items-center gap-3.5 rounded-xl border-2 px-4 py-3.5 text-left transition-all ${
                            accountType === 'company'
                              ? 'border-brand-green bg-green-soft shadow-sm'
                              : 'border-ink/15 bg-surface hover:border-brand-blue'
                          }`}
                        >
                          <span
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${
                              accountType === 'company'
                                ? 'bg-brand-green text-surface'
                                : 'bg-blue-soft text-brand-blue'
                            }`}
                          >
                            <Building2 className="h-5 w-5" />
                          </span>
                          <div>
                            <div className="text-[16px] font-semibold text-ink">Company</div>
                            <div className="text-[14px] text-ink-muted">
                              Manage company domains
                            </div>
                          </div>
                        </button>
                      </div>

                      {fieldErrors.accountType && (
                        <p className="mt-2.5 text-[14px] font-medium text-status-red">
                          {fieldErrors.accountType}
                        </p>
                      )}
                    </div>

                    {accountType && (
                      <form
                        onSubmit={handleCredentialsSubmit}
                        noValidate
                        className="animate-panel-enter mt-6 space-y-4"
                      >
                        <div className="flex items-center justify-between border-b border-sand-deep pb-2.5">
                          <span className="text-[15px] font-semibold text-brand-blue">
                            {accountType === 'developer'
                              ? 'Developer Sign-Up Details'
                              : 'Company Sign-Up Details'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAccountType(accountType === 'developer' ? 'company' : 'developer');
                              setFieldErrors({});
                              setError(null);
                            }}
                            className="cursor-pointer text-[14px] font-semibold text-brand-blue hover:underline"
                          >
                            Switch to {accountType === 'developer' ? 'Company' : 'Developer'}
                          </button>
                        </div>

                        <div>
                          <FieldLabel htmlFor="signup-company-name" required>
                            Company Name
                          </FieldLabel>
                          <input
                            id="signup-company-name"
                            type="text"
                            autoComplete="organization"
                            value={companyName}
                            onChange={(e) => {
                              setCompanyName(e.target.value);
                              clearFieldError('companyName');
                            }}
                            placeholder="Acme Digital"
                            className={INPUT_CLASS}
                          />
                          {fieldErrors.companyName && (
                            <p className="mt-1.5 text-[14px] font-medium text-status-red">
                              {fieldErrors.companyName}
                            </p>
                          )}
                        </div>

                        {accountType === 'company' && (
                          <div>
                            <FieldLabel htmlFor="signup-company-location" required>
                              Company Location
                            </FieldLabel>
                            <input
                              id="signup-company-location"
                              type="text"
                              value={companyLocation}
                              onChange={(e) => {
                                setCompanyLocation(e.target.value);
                                clearFieldError('companyLocation');
                              }}
                              placeholder="Austin, TX"
                              className={INPUT_CLASS}
                            />
                            {fieldErrors.companyLocation && (
                              <p className="mt-1.5 text-[14px] font-medium text-status-red">
                                {fieldErrors.companyLocation}
                              </p>
                            )}
                          </div>
                        )}

                        <div>
                          <FieldLabel htmlFor="signup-email" required>
                            {accountType === 'company' ? 'Company Email ID' : 'Email ID'}
                          </FieldLabel>
                          <input
                            id="signup-email"
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              clearFieldError('email');
                            }}
                            placeholder={
                              accountType === 'company'
                                ? 'admin@company.com'
                                : 'developer@company.com'
                            }
                            className={INPUT_CLASS}
                          />
                          {fieldErrors.email && (
                            <p className="mt-1.5 text-[14px] font-medium text-status-red">
                              {fieldErrors.email}
                            </p>
                          )}
                        </div>

                        <div>
                          <FieldLabel htmlFor="signup-password" required>
                            Password
                          </FieldLabel>
                          <div className="relative">
                            <input
                              id="signup-password"
                              type={showPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                clearFieldError('password');
                              }}
                              placeholder="Minimum 8 characters"
                              className={`${INPUT_CLASS} pr-12`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand-light hover:text-ink"
                            >
                              {showPassword ? (
                                <EyeOff className="h-5 w-5" />
                              ) : (
                                <Eye className="h-5 w-5" />
                              )}
                            </button>
                          </div>
                          <p className="mt-1.5 text-[14px] text-ink-muted">
                            Must be at least 8 characters. Stored only as a secure cryptographic hash.
                          </p>
                          {fieldErrors.password && (
                            <p className="mt-1 text-[14px] font-medium text-status-red">
                              {fieldErrors.password}
                            </p>
                          )}
                        </div>

                        {statusNote && !error && <StatusMessage type="success">{statusNote}</StatusMessage>}
                        {error && <StatusMessage type="error">{error}</StatusMessage>}

                        <PrimaryButton
                          type="submit"
                          disabled={loading}
                          className="mt-2 w-full py-3 text-[16px]"
                        >
                          <KeyRound className="h-4 w-4" />
                          {loading ? 'Sending OTP...' : 'Generate OTP'}
                        </PrimaryButton>
                      </form>
                    )}
                  </div>
                )}

                {/* LOGIN FLOW */}
                {mode === 'login' && (
                  <form
                    onSubmit={handleCredentialsSubmit}
                    noValidate
                    className="mt-6 space-y-4"
                  >
                    <div>
                      <FieldLabel htmlFor="login-email" required>
                        Email ID
                      </FieldLabel>
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearFieldError('email');
                        }}
                        placeholder="you@company.com"
                        className={INPUT_CLASS}
                      />
                      {fieldErrors.email && (
                        <p className="mt-1.5 text-[14px] font-medium text-status-red">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <div>
                      <FieldLabel htmlFor="login-password" required>
                        Password
                      </FieldLabel>
                      <div className="relative">
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            clearFieldError('password');
                          }}
                          placeholder="Enter your password"
                          className={`${INPUT_CLASS} pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-sand-light hover:text-ink"
                        >
                          {showPassword ? (
                            <EyeOff className="h-5 w-5" />
                          ) : (
                            <Eye className="h-5 w-5" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="mt-1.5 text-[14px] font-medium text-status-red">
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    {statusNote && !error && <StatusMessage type="success">{statusNote}</StatusMessage>}
                    {error && (
                      <div className="space-y-2">
                        <StatusMessage type="error">{error}</StatusMessage>
                        {loginFailedAuth && (
                          <p className="text-[14px] text-ink-muted">
                            First time here or haven&apos;t verified an account yet?{' '}
                            <button
                              type="button"
                              onClick={() => switchMode('register')}
                              className="cursor-pointer font-semibold text-brand-blue hover:underline"
                            >
                              Create your account
                            </button>
                          </p>
                        )}
                      </div>
                    )}

                    <PrimaryButton
                      type="submit"
                      disabled={loading}
                      className="mt-2 w-full py-3 text-[16px]"
                    >
                      <KeyRound className="h-4 w-4" />
                      {loading ? 'Checking credentials & sending OTP...' : 'Login & Send OTP'}
                    </PrimaryButton>
                  </form>
                )}

                <div className="mt-6 space-y-2 border-t border-sand-deep pt-5 text-center text-[15px] text-ink-muted">
                  <p>
                    {mode === 'login' ? (
                      <>
                        Don&apos;t have an account yet?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('register')}
                          className="cursor-pointer font-semibold text-brand-blue hover:underline"
                        >
                          Sign up here
                        </button>
                      </>
                    ) : (
                      <>
                        Already have an account?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="cursor-pointer font-semibold text-brand-blue hover:underline"
                        >
                          Log in here
                        </button>
                      </>
                    )}
                  </p>
                  {!gmailConnected && (
                    <p>
                      <button
                        type="button"
                        onClick={() => setShowGmailOptions((prev) => !prev)}
                        className="cursor-pointer text-[14px] font-medium text-ink-muted hover:text-brand-blue hover:underline"
                      >
                        {showGmailOptions
                          ? 'Hide Gmail delivery option'
                          : 'Use your own Gmail account for OTP emails'}
                      </button>
                    </p>
                  )}
                </div>
              </>
            ) : (
              /* SERVER-SIDE 6-DIGIT OTP VERIFICATION STEP */
              <div className="animate-panel-enter">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-soft text-brand-green">
                    <MailCheck className="h-6 w-6" />
                  </span>
                  <div>
                    <p className="text-[14px] font-semibold text-brand-blue uppercase">
                      Email Verification
                    </p>
                    <h1 className="text-[26px] font-bold tracking-[-0.025em] text-ink sm:text-[28px]">
                      Enter 6-digit OTP
                    </h1>
                  </div>
                </div>

                <p className="mt-3 text-[16px] leading-relaxed text-ink-muted">
                  We sent a 6-digit verification code to{' '}
                  <span className="font-semibold text-ink">{challenge.email}</span>.
                  {challengeKind === 'register'
                    ? ' Your account will be created as soon as this code is verified.'
                    : ' Enter the code below to access your account.'}
                </p>

                {statusNote && (
                  <div className="mt-4">
                    <StatusMessage type="success">{statusNote}</StatusMessage>
                  </div>
                )}

                {challenge.isNewDevice && challengeKind === 'login' && (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-status-amber/35 bg-amber-soft px-4 py-3 text-[15px] font-medium text-status-amber">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                    <span>
                      New device detected ({challenge.deviceLabel}). A security alert email will be sent.
                    </span>
                  </div>
                )}

                <form onSubmit={handleVerifyOtp} noValidate className="mt-6">
                  <label className="mb-2.5 block text-[15px] font-semibold text-ink">
                    6-Digit Verification Code
                  </label>
                  <div className="grid grid-cols-6 gap-2 sm:gap-3">
                    {digits.map((d, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        maxLength={6}
                        disabled={locked || secondsLeft === 0}
                        value={d}
                        onChange={(e) => handleDigitChange(idx, e.target.value)}
                        onPaste={handleDigitPaste}
                        onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                        aria-label={`OTP digit ${idx + 1}`}
                        className="font-mono-tabular h-14 w-full rounded-lg border border-ink/30 bg-surface text-center text-[22px] font-bold text-ink transition-colors focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25 disabled:bg-sand-light disabled:opacity-60"
                      />
                    ))}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[15px] font-medium text-ink-muted">
                    <span className="font-mono-tabular">
                      {secondsLeft > 0 ? (
                        <>Expires in {formatCountdown(secondsLeft)}</>
                      ) : (
                        <span className="font-semibold text-status-red">OTP expired (5-minute limit)</span>
                      )}
                    </span>
                    <span className="font-mono-tabular">
                      Attempts: {attemptsUsed} / {challenge.maxAttempts}
                    </span>
                  </div>

                  {error && (
                    <div className="mt-4">
                      <StatusMessage type="error">{error}</StatusMessage>
                    </div>
                  )}

                  <PrimaryButton
                    type="submit"
                    disabled={loading || locked || secondsLeft === 0}
                    className="mt-5 w-full py-3 text-[16px]"
                  >
                    {locked ? (
                      <>
                        <Lock className="h-4 w-4" />
                        Attempts limit reached — please resend OTP
                      </>
                    ) : loading ? (
                      'Verifying OTP...'
                    ) : challengeKind === 'register' ? (
                      'Verify OTP & Create Account'
                    ) : (
                      'Verify OTP & Login'
                    )}
                  </PrimaryButton>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-sand-deep pt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setChallenge(null);
                        setError(null);
                        setStatusNote(null);
                      }}
                      className="cursor-pointer py-2 text-[15px] font-medium text-ink-muted hover:text-ink"
                    >
                      Change email or details
                    </button>
                    <button
                      type="button"
                      disabled={resending || resendLeft > 0}
                      onClick={handleResendOtp}
                      className="inline-flex cursor-pointer items-center gap-1.5 py-2 text-[15px] font-semibold text-brand-blue hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className={`h-4 w-4 ${resending ? 'animate-spin' : ''}`} />
                      {resendLeft > 0
                        ? `Resend OTP in ${resendLeft}s`
                        : resending
                          ? 'Sending...'
                          : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        </main>
      </div>
  );
}
