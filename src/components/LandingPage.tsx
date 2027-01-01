import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChevronsDown,
  Clock3,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { IridescentHelix } from './IridescentHelix';
import { BrandLogo } from './DesignPrimitives';
import { api } from '../lib/api';
import type { ThemeMode } from '../types/domainguard';

interface LandingPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAuth: (initialMode: 'login' | 'register') => void;
  onOpenPortal: () => void;
}

const MARQUEE_WORDS = [
  'MONITOR',
  'PROTECT',
  'REMIND',
  'VERIFY',
  'ESCALATE',
  'AUDIT',
  'RENEW',
];

export function LandingPage({
  onOpenAuth,
  onOpenPortal,
}: LandingPageProps) {
  const scrollProgressRef = useRef(0);
  const [scrollUi, setScrollUi] = useState(0);
  const [question, setQuestion] = useState('');
  const [email, setEmail] = useState('');
  const [askExpanded, setAskExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [contactReply, setContactReply] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);

  useEffect(() => {
    let ticking = false;
    const updateScroll = () => {
      const maxScroll = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
      const progress = Math.min(Math.max(window.scrollY / maxScroll, 0), 1);
      scrollProgressRef.current = progress;
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          setScrollUi(progress);
          ticking = false;
        });
      }
    };
    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', updateScroll);
    return () => {
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', updateScroll);
    };
  }, []);

  const benefitsReveal = Math.min(Math.max((scrollUi - 0.14) / 0.34, 0), 1);
  const easedSpread = 1 - Math.pow(1 - benefitsReveal, 3);
  const sideOffset = (1 - easedSpread) * 44;
  const centerRise = (1 - easedSpread) * 32;

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    setContactReply(null);
    if (question.trim().length < 4) {
      setContactError('Please enter a short question first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.contact(question.trim(), email.trim());
      setContactReply(res.answer);
      setQuestion('');
    } catch (err) {
      setContactError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="relative min-h-screen bg-sand text-ink">
      {/* Slow animated light green & blue soft shapes over sand */}
      <IridescentHelix scrollProgressRef={scrollProgressRef} />

      <header className="fixed inset-x-0 top-0 z-30 border-b border-sand-deep bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1360px] items-center justify-between gap-6 px-5 md:px-10">
          <a
            href="#hero"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="whitespace-nowrap shrink-0"
          >
            <BrandLogo />
          </a>

          <nav className="hidden items-center gap-8 text-[16px] font-medium text-ink-muted md:flex">
            <button
              type="button"
              onClick={() => scrollToSection('hero')}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-brand-blue"
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('benefits')}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-brand-blue"
            >
              Monitoring
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-brand-blue"
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('questions')}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-brand-blue"
            >
              Questions
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="min-h-[42px] whitespace-nowrap shrink-0 cursor-pointer rounded-lg bg-brand-green px-5 py-2 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-green-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green"
          >
            Sign In
          </button>
        </div>
      </header>

      <main className="relative z-10">
        {/* Section 1: Hero */}
        <section
          id="hero"
          className="relative mx-auto flex min-h-[100svh] max-w-[1360px] flex-col justify-center px-5 pb-12 pt-28 md:px-10"
        >
          <div className="flex flex-col gap-8 pb-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-[760px]">
              <h1
                className="animate-hero-rise text-[clamp(2.85rem,5.8vw,5.25rem)] font-bold leading-[1.04] tracking-[-0.035em] text-ink"
                style={{ textWrap: 'balance' }}
              >
                Enhance the pace
                <span className="block">
                  of{' '}
                  <span className="font-editorial text-[1.12em] font-semibold italic tracking-[-0.015em] text-brand-green">
                    Protecting
                  </span>
                </span>
              </h1>
              <div
                className="mt-8 flex flex-wrap items-center gap-4 animate-hero-rise"
                style={{ animationDelay: '120ms' }}
              >
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg bg-brand-green px-6 py-3 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-green-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green"
                >
                  Sign In to Console
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-lg bg-brand-blue px-6 py-3 text-[16px] font-semibold text-surface shadow-sm transition-all duration-150 ease-glide hover:-translate-y-0.5 hover:bg-brand-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue"
                >
                  Sign Up
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => scrollToSection('benefits')}
              className="mx-auto flex cursor-pointer flex-col items-center gap-2 pb-1 text-[13px] font-semibold tracking-[0.14em] text-ink-muted uppercase transition-colors hover:text-brand-blue md:mx-0 md:mr-10"
            >
              <span>Scroll down</span>
              <ChevronsDown className="h-5 w-5 animate-scroll-cue text-brand-blue" />
            </button>
          </div>
        </section>

        {/* Section 2: Key benefits */}
        <section
          id="benefits"
          className="relative mx-auto flex min-h-[100svh] max-w-[1260px] flex-col items-center justify-center px-5 py-24 md:px-10"
        >
          <div className="mb-14 text-center">
            <h2
              className="text-[clamp(2.4rem,4.6vw,3.85rem)] font-bold leading-[1.08] tracking-[-0.03em] text-ink"
              style={{ textWrap: 'balance' }}
            >
              Key{' '}
              <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
                benefits
              </span>
              <span className="block">of our app</span>
            </h2>
            <p className="mx-auto mt-4 max-w-[600px] text-[17px] leading-relaxed text-ink">
              Built for Developers and Companies with server-side email OTP verification, purchase &amp; plan expiry tracking, and automated daily alerts.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 gap-6 md:grid-cols-3 md:gap-7">
            <article
              className="dg-card flex flex-col items-center rounded-2xl px-8 py-12 text-center transition-transform duration-300 ease-glide hover:-translate-y-1"
              style={{
                transform: `translate3d(${sideOffset}px, ${centerRise + 10}px, 0)`,
                opacity: 0.4 + easedSpread * 0.6,
              }}
            >
              <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
                <Clock3 className="h-7 w-7" strokeWidth={1.9} />
              </div>
              <h3 className="text-[21px] font-semibold tracking-[-0.02em] text-ink">
                Expiry Monitoring
              </h3>
              <p className="mt-3 text-[16px] leading-relaxed text-ink-muted">
                Track multiple domains with purchase date, amount paid (₹), and 1, 2, 3, or 5-year plans with live expiry and remaining-days calculations.
              </p>
            </article>

            <article
              className="dg-card flex flex-col items-center rounded-2xl px-8 py-12 text-center transition-transform duration-300 ease-glide hover:-translate-y-1 md:-mt-3"
              style={{
                transform: `translate3d(0px, ${centerRise}px, 0)`,
                opacity: 0.5 + easedSpread * 0.5,
              }}
            >
              <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-xl bg-green-soft text-brand-green">
                <ShieldCheck className="h-7 w-7" strokeWidth={1.9} />
              </div>
              <h3 className="text-[21px] font-semibold tracking-[-0.02em] text-ink">
                Server OTP &amp; Private Data
              </h3>
              <p className="mt-3 text-[16px] leading-relaxed text-ink-muted">
                Salted password hashes, 6-digit server-side OTPs expiring in 5 minutes, and strict per-user isolation so you see only your own data.
              </p>
            </article>

            <article
              className="dg-card flex flex-col items-center rounded-2xl px-8 py-12 text-center transition-transform duration-300 ease-glide hover:-translate-y-1"
              style={{
                transform: `translate3d(-${sideOffset}px, ${centerRise + 10}px, 0)`,
                opacity: 0.4 + easedSpread * 0.6,
              }}
            >
              <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-xl bg-blue-soft text-brand-blue">
                <BellRing className="h-7 w-7" strokeWidth={1.9} />
              </div>
              <h3 className="text-[21px] font-semibold tracking-[-0.02em] text-ink">
                Daily Automated Alerts
              </h3>
              <p className="mt-3 text-[16px] leading-relaxed text-ink-muted">
                Daily server checks send email and in-app notifications 30, 7, and 1 days before expiry, and on the expiry date, without duplicates.
              </p>
            </article>
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-center gap-5 text-[16px] font-medium text-ink">
            <span>Per-user private workspace</span>
            <span aria-hidden="true">·</span>
            <span>Developer &amp; Company sign-up</span>
            <span aria-hidden="true">·</span>
            <span>Read/unread in-app inbox</span>
          </div>
        </section>

        {/* Section 3: Still have unanswered questions? */}
        <section
          id="questions"
          className="relative mx-auto flex min-h-[82svh] max-w-[1360px] flex-col justify-between px-5 pb-10 pt-28 md:px-10"
        >
          <div className="my-auto py-10">
            <div className="flex items-end justify-between gap-6">
              <h2
                className="max-w-[680px] text-[clamp(2.5rem,5vw,4.35rem)] font-bold leading-[1.06] tracking-[-0.035em] text-ink"
                style={{ textWrap: 'balance' }}
              >
                Still have
                <span className="block">
                  <span className="font-editorial text-[1.12em] font-semibold italic text-brand-green">
                    unanswered
                  </span>{' '}
                  questions?
                </span>
              </h2>
              <button
                type="button"
                aria-label="Jump to contact form"
                onClick={() => setAskExpanded(true)}
                className="hidden h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-brand-blue/50 bg-surface/90 text-brand-blue transition-colors hover:bg-brand-blue hover:text-surface md:flex"
              >
                <ArrowDown className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleAskSubmit}
              className="dg-card mt-10 rounded-2xl p-6 transition-colors focus-within:border-brand-blue sm:p-7"
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <input
                  type="text"
                  value={question}
                  onFocus={() => setAskExpanded(true)}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask us a question about OTP login, roles, or expiry alerts"
                  className="w-full bg-transparent text-[18px] font-normal tracking-[-0.01em] text-ink placeholder:text-ink-muted focus:outline-none md:text-[22px]"
                />
                <div className="flex shrink-0 items-center gap-4">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg bg-brand-green px-5 py-2.5 text-[16px] font-semibold text-surface transition-colors hover:bg-brand-green-hover disabled:opacity-60"
                  >
                    {submitting ? 'Sending...' : 'Ask'}
                    <Send className="h-4 w-4" />
                  </button>
                  <a
                    href="mailto:support@domainguard.io"
                    className="hidden whitespace-nowrap text-[18px] font-semibold text-brand-blue hover:underline lg:inline"
                  >
                    support@domainguard.io
                  </a>
                </div>
              </div>

              {askExpanded && (
                <div className="mt-4 flex flex-col gap-2 border-t border-sand-deep pt-4 sm:flex-row sm:items-center">
                  <label
                    htmlFor="contact-email"
                    className="text-[15px] font-medium text-ink"
                  >
                    Optional reply email:
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="min-h-[44px] w-full max-w-[320px] rounded-lg border border-ink/25 bg-surface px-3.5 py-2 text-[16px] text-ink placeholder:text-ink-muted/85 focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/25"
                  />
                </div>
              )}
            </form>

            {contactError && (
              <p className="mt-3 text-[16px] font-semibold text-status-red">
                {contactError}
              </p>
            )}
            {contactReply && (
              <div className="dg-card mt-5 flex max-w-[780px] items-start gap-3 rounded-xl border border-brand-green/35 px-5 py-4 text-[16px] leading-relaxed text-ink animate-panel-enter">
                <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-brand-green" />
                <p>{contactReply}</p>
              </div>
            )}

            <div className="mt-14 overflow-hidden border-y border-sand-deep py-5">
              <div className="animate-marquee flex items-center gap-4">
                {[...MARQUEE_WORDS, ...MARQUEE_WORDS, ...MARQUEE_WORDS, ...MARQUEE_WORDS].map(
                  (word, idx) => (
                    <span
                      key={`${word}-${idx}`}
                      className="rounded-lg border border-sand-deep bg-surface/95 px-5 py-2 text-[14px] font-semibold tracking-[0.14em] text-ink shadow-sm"
                    >
                      {word}
                    </span>
                  ),
                )}
              </div>
            </div>
          </div>

          <footer className="flex flex-col items-start justify-between gap-4 pt-8 text-[15px] text-ink-muted sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <BrandLogo size="sm" showText={false} />
              <p>© 2026 DomainGuard. All rights reserved.</p>
            </div>
            <div className="flex flex-wrap items-center gap-6 font-medium">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="cursor-pointer transition-colors hover:text-brand-blue"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="cursor-pointer transition-colors hover:text-brand-blue"
              >
                Sign Up
              </button>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
