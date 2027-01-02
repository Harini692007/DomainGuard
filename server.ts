import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import nodemailer, { type Transporter } from 'nodemailer';
import { createServer as createViteServer } from 'vite';

type AccountType = 'developer' | 'company';
type UserRole = 'admin' | 'developer';
type DomainStatus = 'active' | 'expiring_soon' | 'critical' | 'expired' | 'cancelled';
type PlanYears = 1 | 2 | 3 | 5;
type NotificationType =
  | 'registration'
  | 'deadline_reminder'
  | 'expiry'
  | 'new_device'
  | 'security';

interface UserRecord {
  id: string;
  accountType: AccountType;
  companyName: string;
  companyLocation: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

interface PendingSignup {
  id: string;
  accountType: AccountType;
  companyName: string;
  companyLocation: string;
  fullName: string;
  email: string;
  passwordHash: string;
  expiresAt: string;
  createdAt: string;
}

interface OtpChallenge {
  id: string;
  userId: string | null;
  pendingSignupId: string | null;
  otpSalt: string;
  otpHash: string;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsCount: number;
  isLocked: boolean;
  usedAt: string | null;
  deviceFingerprint: string;
  deviceLabel: string;
  isNewDevice: boolean;
  ipAddress: string;
  createdAt: string;
}

interface DomainEntity {
  id: string;
  userId: string;
  domainName: string;
  purchaseDate: string;
  amountPaid: number;
  planYears: PlanYears;
  expiryDate: string;
  autoRenew: boolean;
  status: DomainStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

interface NotificationEntity {
  id: string;
  userId: string;
  domainId: string | null;
  domainName: string | null;
  type: NotificationType;
  title: string;
  message: string;
  reminderDays: number | null;
  channel: 'in_app' | 'email' | 'both';
  isRead: boolean;
  createdAt: string;
}

interface EmailLogEntity {
  id: string;
  userId: string;
  toEmail: string;
  toName: string;
  subject: string;
  body: string;
  category: NotificationType | 'otp';
  sentAt: string;
}

interface ActivityLogEntity {
  id: string;
  userId: string;
  actorName: string;
  action: string;
  details: string;
  deviceLabel: string;
  ipAddress: string;
  createdAt: string;
}

interface UserSettingsEntity {
  userId: string;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  updatedAt: string;
}

interface AuthedRequest extends Request {
  user?: UserRecord;
  tokenHash?: string;
}

function resolveCliArg(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1] || null;
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : null;
}

const PORT = Number(resolveCliArg('--port') || process.env.PORT || 3000);
const HOST = resolveCliArg('--host') || process.env.HOST || '0.0.0.0';
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ALLOWED_PLAN_YEARS: readonly PlanYears[] = [1, 2, 3, 5];
// Notify 30, 7, and 1 days before expiry, and on the expiry date (0).
const REMINDER_THRESHOLDS = [30, 7, 1, 0] as const;

const DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'domainguard.db');
const LEGACY_JSON_PATH = path.join(DATA_DIR, 'domainguard_store.json');

// ---------- SQLite Database Initialization ----------

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    account_type TEXT NOT NULL CHECK (account_type IN ('developer', 'company')),
    company_name TEXT NOT NULL,
    company_location TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'developer')),
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_signups (
    id TEXT PRIMARY KEY,
    account_type TEXT NOT NULL CHECK (account_type IN ('developer', 'company')),
    company_name TEXT NOT NULL,
    company_location TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS otp_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    pending_signup_id TEXT REFERENCES pending_signups(id) ON DELETE CASCADE,
    otp_salt TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    resend_available_at TEXT NOT NULL,
    attempts_count INTEGER NOT NULL DEFAULT 0,
    is_locked INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    device_fingerprint TEXT NOT NULL,
    device_label TEXT NOT NULL,
    is_new_device INTEGER NOT NULL DEFAULT 0,
    ip_address TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_label TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS known_devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_fingerprint TEXT NOT NULL,
    device_label TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    UNIQUE(user_id, device_fingerprint)
  );

  CREATE TABLE IF NOT EXISTS domains (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    domain_name TEXT NOT NULL,
    purchase_date TEXT NOT NULL,
    amount_paid REAL NOT NULL DEFAULT 0,
    plan_years INTEGER NOT NULL CHECK (plan_years IN (1, 2, 3, 5)),
    expiry_date TEXT NOT NULL,
    auto_renew INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, domain_name)
  );

  CREATE INDEX IF NOT EXISTS idx_domains_user_id ON domains(user_id);

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    domain_id TEXT REFERENCES domains(id) ON DELETE SET NULL,
    domain_name TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    reminder_days INTEGER,
    channel TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS reminder_deliveries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    expiry_date TEXT NOT NULL,
    reminder_days INTEGER NOT NULL,
    sent_at TEXT NOT NULL,
    UNIQUE(user_id, domain_id, expiry_date, reminder_days)
  );

  CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_email TEXT NOT NULL,
    to_name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_email_logs_user_id ON email_logs(user_id, sent_at DESC);

  CREATE TABLE IF NOT EXISTS activity_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    device_label TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_activity_logs_user_id ON activity_logs(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email_enabled INTEGER NOT NULL DEFAULT 1,
    in_app_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scheduler_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contact_inquiries (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    email TEXT NOT NULL,
    answer TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Migrate any real (non-seeded) user accounts from legacy JSON file on first DB creation
function migrateLegacyJsonIfNeeded(): void {
  const userCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt > 0 || !fs.existsSync(LEGACY_JSON_PATH)) return;

  try {
    const raw = fs.readFileSync(LEGACY_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      companies?: Array<{ id: string; name: string; location?: string }>;
      users?: Array<{
        id: string;
        companyId: string;
        fullName: string;
        email: string;
        passwordHash: string;
        role: string;
        isActive: boolean;
        invitePending?: boolean;
        lastLoginAt?: string | null;
        createdAt?: string;
      }>;
    };
    if (!Array.isArray(parsed.users)) return;

    const companiesById = new Map((parsed.companies || []).map((c) => [c.id, c]));
    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (
        id, account_type, company_name, company_location, full_name,
        email, password_hash, role, is_active, last_login_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertSettings = db.prepare(`
      INSERT OR IGNORE INTO user_settings (user_id, email_enabled, in_app_enabled, updated_at)
      VALUES (?, 1, 1, ?)
    `);

    for (const u of parsed.users) {
      if (u.id === 'usr_admin_demo' || u.id === 'usr_dev_demo') continue;
      if (!u.isActive || u.invitePending) continue;
      const cmp = companiesById.get(u.companyId);
      const role: UserRole = u.role === 'admin' ? 'admin' : 'developer';
      const accountType: AccountType = role === 'admin' ? 'company' : 'developer';
      const created = u.createdAt || new Date().toISOString();
      insertUser.run(
        u.id,
        accountType,
        cmp?.name || 'Company',
        cmp?.location || '',
        u.fullName || u.email,
        u.email.toLowerCase(),
        u.passwordHash,
        role,
        1,
        u.lastLoginAt || null,
        created,
      );
      insertSettings.run(u.id, created);
    }
  } catch {
    // Ignore unreadable legacy file
  }
}

migrateLegacyJsonIfNeeded();

// ---------- SMTP & Gmail API Mailer ----------

const GMAIL_SMTP_HOST = 'smtp.gmail.com';
const HOSTNAME_REGEX = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

function cleanEnvValue(value: string | undefined): string {
  return (value || '')
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

function stripHostProtocol(raw: string): string {
  return raw
    .replace(/^(?:smtps?|https?):\/\//i, '')
    .split('/')[0]
    .trim();
}

function isEmailAddress(value: string): boolean {
  return EMAIL_REGEX.test(value);
}

function isGmailAddress(value: string): boolean {
  return /@(?:gmail|googlemail)\.com$/i.test(value);
}

interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

function resolveSmtpConfig(): ResolvedSmtpConfig {
  let host = stripHostProtocol(cleanEnvValue(process.env.SMTP_HOST));
  let user = cleanEnvValue(process.env.SMTP_USER);
  let pass = cleanEnvValue(process.env.SMTP_PASS);
  const fromRaw = cleanEnvValue(process.env.SMTP_FROM);

  if (!host || !user || !pass) {
    const err = new Error(
      'Email delivery is not configured yet. Please set SMTP_HOST (e.g. smtp.gmail.com), SMTP_USER (your email address), and SMTP_PASS (your app password) in your environment secrets.',
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  if (host.includes('@')) {
    if (isEmailAddress(host) && isGmailAddress(host)) {
      if (!user || user.toLowerCase() === GMAIL_SMTP_HOST || user.toLowerCase() === 'smtp.googlemail.com') {
        user = host;
      }
      host = GMAIL_SMTP_HOST;
    } else if (!user.includes('@') && HOSTNAME_REGEX.test(stripHostProtocol(user))) {
      const swappedHost = stripHostProtocol(user);
      user = host;
      host = swappedHost;
    } else {
      const err = new Error(
        `Invalid SMTP_HOST: "${host}" is an email address, not a mail server hostname. Set SMTP_HOST to your SMTP server (for Gmail, use smtp.gmail.com) and place your email address in SMTP_USER.`,
      ) as Error & { status?: number };
      err.status = 503;
      throw err;
    }
  }

  if (host.toLowerCase() === 'gmail.googleapis.com') {
    const err = new Error(
      'Invalid SMTP_HOST: "gmail.googleapis.com" is the Gmail REST API hostname, not an SMTP server. Set SMTP_HOST to smtp.gmail.com and use a 16-character Gmail App Password in SMTP_PASS.',
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  if (!HOSTNAME_REGEX.test(host) || !host.includes('.')) {
    const err = new Error(
      `Invalid SMTP_HOST "${host}". Set SMTP_HOST to your mail server hostname (for Gmail, use smtp.gmail.com).`,
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const isGmailHost =
    host.toLowerCase() === GMAIL_SMTP_HOST || host.toLowerCase() === 'smtp.googlemail.com';
  if (isGmailHost) {
    pass = pass.replace(/[\s\u00a0\u200b-\u200d\ufeff]+/g, '');
    if (!EMAIL_REGEX.test(user)) {
      const err = new Error(
        `Invalid SMTP_USER "${user}". For Gmail SMTP, set SMTP_USER to your full Gmail address (for example, name@gmail.com).`,
      ) as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    if (pass.length !== 16) {
      const err = new Error(
        `Invalid Gmail App Password in SMTP_PASS (found ${pass.length} characters; Gmail App Passwords are always 16 letters). Update SMTP_PASS in Secrets to a 16-letter App Password for ${user}, or click "Sign in with Google" to send via Gmail API (OAuth).`,
      ) as Error & { status?: number };
      err.status = 503;
      throw err;
    }
  }

  const parsedPort = Number(cleanEnvValue(process.env.SMTP_PORT) || 465);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 465;

  const secureEnv = cleanEnvValue(process.env.SMTP_SECURE).toLowerCase();
  const secure =
    port === 465
      ? true
      : port === 587
        ? false
        : secureEnv
          ? secureEnv === 'true'
          : false;

  const from = fromRaw || user;
  return { host, port, secure, user, pass, from };
}

function isSmtpConfigured(): boolean {
  return Boolean(
    cleanEnvValue(process.env.SMTP_HOST) &&
      cleanEnvValue(process.env.SMTP_USER) &&
      cleanEnvValue(process.env.SMTP_PASS),
  );
}

let cachedTransporter: Transporter | null = null;
let cachedTransporterKey = '';

function getTransporter(config: ResolvedSmtpConfig): Transporter {
  const passDigest = crypto.createHash('sha256').update(config.pass).digest('hex').slice(0, 16);
  const key = `${config.host}|${config.port}|${config.secure}|${config.user}|${passDigest}`;
  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

function formatSmtpError(err: unknown, config: ResolvedSmtpConfig): Error & { status?: number } {
  const raw = err as { code?: string; responseCode?: number; message?: string };
  const code = String(raw?.code || '');
  const message = String(raw?.message || '');

  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /ENOTFOUND/i.test(message)) {
    const out = new Error(
      `Could not reach SMTP server "${config.host}". Check SMTP_HOST in your environment secrets (for Gmail, set SMTP_HOST=smtp.gmail.com and SMTP_USER=your Gmail address).`,
    ) as Error & { status?: number };
    out.status = 503;
    return out;
  }
  if (
    code === 'EAUTH' ||
    raw?.responseCode === 535 ||
    /Invalid login|Username and Password not accepted/i.test(message)
  ) {
    const isGmailHost =
      config.host.toLowerCase() === GMAIL_SMTP_HOST ||
      config.host.toLowerCase() === 'smtp.googlemail.com';
    const hint = isGmailHost
      ? `For Gmail (${config.user}), turn on 2-Step Verification and generate a fresh 16-letter App Password in SMTP_PASS (currently ${config.pass.length} characters after stripping spaces; must match the exact account in SMTP_USER). Alternatively, click "Sign in with Google" to send via Gmail API (OAuth).`
      : 'Verify your SMTP_USER and SMTP_PASS values in your environment secrets.';
    const out = new Error(`SMTP authentication failed. ${hint}`) as Error & { status?: number };
    out.status = 502;
    return out;
  }
  if (code === 'ECONNECTION' || code === 'ETIMEDOUT' || code === 'ESOCKET') {
    const out = new Error(
      `Could not connect to ${config.host}:${config.port}. For Gmail, use SMTP_PORT=465 with SMTP_SECURE=true (or SMTP_PORT=587 with SMTP_SECURE=false).`,
    ) as Error & { status?: number };
    out.status = 502;
    return out;
  }

  const fallback = new Error(
    message || 'Could not send email. Please check your SMTP settings.',
  ) as Error & { status?: number };
  fallback.status = 502;
  return fallback;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeSubjectHeader(subject: string): string {
  const safe = sanitizeHeader(subject);
  return `=?UTF-8?B?${Buffer.from(safe, 'utf8').toString('base64')}?=`;
}

function buildMimeMessage(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): string {
  const boundary = `dg_${crypto.randomBytes(10).toString('hex')}`;
  const toHeader = sanitizeHeader(params.to);
  const subjectHeader = encodeSubjectHeader(params.subject);

  if (params.html) {
    const lines = [
      `To: ${toHeader}`,
      `Subject: ${subjectHeader}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(params.text, 'utf8').toString('base64'),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(params.html, 'utf8').toString('base64'),
      `--${boundary}--`,
    ];
    return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
  }

  const lines = [
    `To: ${toHeader}`,
    `Subject: ${subjectHeader}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.text, 'utf8').toString('base64'),
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

function extractGmailToken(req?: Request): string | null {
  if (!req) return null;
  const headerToken = req.headers['x-gmail-access-token'];
  if (typeof headerToken === 'string' && headerToken.trim().length > 10) {
    return headerToken.trim();
  }
  return null;
}

function hasMailTransport(req?: Request): boolean {
  return Boolean(extractGmailToken(req) || isSmtpConfigured());
}

async function sendGmailApiMail(params: {
  accessToken: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<{ messageId: string }> {
  const raw = buildMimeMessage({
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });

  let response: globalThis.Response;
  try {
    response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
  } catch {
    const err = new Error(
      'Could not reach Gmail API (gmail.googleapis.com) from the server. Please try again in a moment.',
    ) as Error & { status?: number };
    err.status = 502;
    throw err;
  }

  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    error?: {
      message?: string;
      status?: string;
      errors?: Array<{ reason?: string; message?: string }>;
      details?: Array<{ reason?: string }>;
    };
  };

  if (!response.ok) {
    const errorMessage = String(payload?.error?.message || '').trim();
    const errorStatus = String(payload?.error?.status || '').trim();
    const reasons = [
      ...(payload?.error?.errors || []).map((e) => String(e.reason || '')),
      ...(payload?.error?.details || []).map((d) => String(d.reason || '')),
    ].join(' ');

    if (response.status === 401) {
      const err = new Error(
        'Your Gmail session expired. Please click "Sign in with Google" to reconnect Gmail.',
      ) as Error & { status?: number; gmailAuthError?: boolean };
      err.status = 401;
      err.gmailAuthError = true;
      throw err;
    }

    if (response.status === 403) {
      const isApiDisabled =
        /SERVICE_DISABLED|accessNotConfigured/i.test(`${errorStatus} ${reasons}`) ||
        /has not been used in project|is disabled/i.test(errorMessage);
      if (isApiDisabled) {
        const err = new Error(
          `The Gmail API (gmail.googleapis.com) is not enabled for this Google Cloud project yet. Enable Gmail API in Google Cloud Console (APIs & Services -> Library -> Gmail API) and try again. ${errorMessage ? `(${errorMessage})` : ''}`.trim(),
        ) as Error & { status?: number; gmailAuthError?: boolean };
        err.status = 403;
        err.gmailAuthError = false;
        throw err;
      }

      const isMissingScope =
        /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|PERMISSION_DENIED/i.test(
          `${errorStatus} ${reasons}`,
        ) || /insufficient authentication scopes/i.test(errorMessage);
      if (isMissingScope) {
        const err = new Error(
          'Gmail send permission was not granted. Click "Sign in with Google" again and allow "Send email on your behalf".',
        ) as Error & { status?: number; gmailAuthError?: boolean };
        err.status = 403;
        err.gmailAuthError = true;
        throw err;
      }

      const err = new Error(
        errorMessage || 'Gmail API rejected the request (403). Please reconnect Google.',
      ) as Error & { status?: number; gmailAuthError?: boolean };
      err.status = 403;
      err.gmailAuthError = false;
      throw err;
    }

    const err = new Error(
      errorMessage || `Gmail API request failed (${response.status}).`,
    ) as Error & { status?: number };
    err.status = 502;
    throw err;
  }

  return { messageId: String(payload.id || '') };
}

async function sendSmtpMail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const config = resolveSmtpConfig();
  const transporter = getTransporter(config);
  try {
    await transporter.sendMail({
      from: config.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
  } catch (err) {
    throw formatSmtpError(err, config);
  }
}

async function sendEmailMessage(
  params: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  },
  req?: Request,
): Promise<{ provider: 'gmail_oauth' | 'smtp'; messageId?: string }> {
  const gmailToken = extractGmailToken(req);
  if (gmailToken) {
    try {
      const result = await sendGmailApiMail({ accessToken: gmailToken, ...params });
      return { provider: 'gmail_oauth', messageId: result.messageId };
    } catch (gmailErr) {
      if (!isSmtpConfigured()) {
        throw gmailErr;
      }
      console.warn(
        'Gmail API delivery failed; falling back to configured SMTP:',
        (gmailErr as Error).message,
      );
    }
  }
  await sendSmtpMail(params);
  return { provider: 'smtp' };
}

// ---------- Helpers ----------

function nowIso(): string {
  return new Date().toISOString();
}

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function addYearsToIsoDate(purchaseDate: string, planYears: PlanYears): string {
  const [y, m, d] = purchaseDate.split('-').map(Number);
  const targetYear = y + planYears;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  const expiry = new Date(Date.UTC(targetYear, m - 1, clampedDay));
  return expiry.toISOString().slice(0, 10);
}

function daysUntilDate(dateStr: string): number {
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / (24 * 60 * 60 * 1000));
}

function computeDomainStatus(expiryDate: string, currentStatus?: DomainStatus): DomainStatus {
  if (currentStatus === 'cancelled') return 'cancelled';
  const days = daysUntilDate(expiryDate);
  if (days < 0) return 'expired';
  if (days <= 7) return 'critical';
  if (days <= 30) return 'expiring_soon';
  return 'active';
}

function formatInrAmount(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  try {
    const [salt, hex] = storedHash.split(':');
    if (!salt || !hex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = userAgent || '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Desktop';
  return `${browser} on ${os}`;
}

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function deriveDisplayNameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'User';
  const parts = local
    .split(/[._-]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return 'User';
  return parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
    .slice(0, 60);
}

// ---------- SQLite Row Mappers ----------

function mapUserRow(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    accountType: (row.account_type === 'developer' ? 'developer' : 'company') as AccountType,
    companyName: String(row.company_name),
    companyLocation: String(row.company_location || ''),
    fullName: String(row.full_name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    role: (row.role === 'admin' ? 'admin' : 'developer') as UserRole,
    isActive: Boolean(row.is_active),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
  };
}

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    accountType: user.accountType,
    companyId: user.id,
    companyName: user.companyName,
    companyLocation: user.companyLocation,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function mapPendingRow(row: Record<string, unknown>): PendingSignup {
  return {
    id: String(row.id),
    accountType: (row.account_type === 'developer' ? 'developer' : 'company') as AccountType,
    companyName: String(row.company_name),
    companyLocation: String(row.company_location || ''),
    fullName: String(row.full_name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
  };
}

function mapOtpRow(row: Record<string, unknown>): OtpChallenge {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    pendingSignupId: row.pending_signup_id ? String(row.pending_signup_id) : null,
    otpSalt: String(row.otp_salt),
    otpHash: String(row.otp_hash),
    expiresAt: String(row.expires_at),
    resendAvailableAt: String(row.resend_available_at),
    attemptsCount: Number(row.attempts_count),
    isLocked: Boolean(row.is_locked),
    usedAt: row.used_at ? String(row.used_at) : null,
    deviceFingerprint: String(row.device_fingerprint),
    deviceLabel: String(row.device_label),
    isNewDevice: Boolean(row.is_new_device),
    ipAddress: String(row.ip_address),
    createdAt: String(row.created_at),
  };
}

function mapDomainRow(row: Record<string, unknown>): DomainEntity {
  const expiryDate = String(row.expiry_date);
  const rawStatus = String(row.status) as DomainStatus;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    domainName: String(row.domain_name),
    purchaseDate: String(row.purchase_date),
    amountPaid: Number(row.amount_paid),
    planYears: Number(row.plan_years) as PlanYears,
    expiryDate,
    autoRenew: Boolean(row.auto_renew),
    status: computeDomainStatus(expiryDate, rawStatus),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function serializeDomain(domain: DomainEntity) {
  return {
    ...domain,
    daysRemaining: daysUntilDate(domain.expiryDate),
  };
}

function mapNotificationRow(row: Record<string, unknown>): NotificationEntity {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    domainId: row.domain_id ? String(row.domain_id) : null,
    domainName: row.domain_name ? String(row.domain_name) : null,
    type: String(row.type) as NotificationType,
    title: String(row.title),
    message: String(row.message),
    reminderDays: row.reminder_days === null || row.reminder_days === undefined ? null : Number(row.reminder_days),
    channel: String(row.channel) as 'in_app' | 'email' | 'both',
    isRead: Boolean(row.is_read),
    createdAt: String(row.created_at),
  };
}

function mapEmailLogRow(row: Record<string, unknown>): EmailLogEntity {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    toEmail: String(row.to_email),
    toName: String(row.to_name),
    subject: String(row.subject),
    body: String(row.body),
    category: String(row.category) as EmailLogEntity['category'],
    sentAt: String(row.sent_at),
  };
}

function mapActivityRow(row: Record<string, unknown>): ActivityLogEntity {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    actorName: String(row.actor_name),
    action: String(row.action),
    details: String(row.details),
    deviceLabel: String(row.device_label),
    ipAddress: String(row.ip_address),
    createdAt: String(row.created_at),
  };
}

function getUserSettings(userId: string): UserSettingsEntity {
  const row = db
    .prepare('SELECT user_id, email_enabled, in_app_enabled, updated_at FROM user_settings WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  if (row) {
    return {
      userId: String(row.user_id),
      emailEnabled: Boolean(row.email_enabled),
      inAppEnabled: Boolean(row.in_app_enabled),
      updatedAt: String(row.updated_at),
    };
  }
  const ts = nowIso();
  db.prepare(
    'INSERT OR IGNORE INTO user_settings (user_id, email_enabled, in_app_enabled, updated_at) VALUES (?, 1, 1, ?)',
  ).run(userId, ts);
  return {
    userId,
    emailEnabled: true,
    inAppEnabled: true,
    updatedAt: ts,
  };
}

function pushActivity(
  userId: string,
  actorName: string,
  action: string,
  details: string,
  deviceLabel: string,
  ipAddress: string,
): void {
  db.prepare(`
    INSERT INTO activity_logs (id, user_id, actor_name, action, details, device_label, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(makeId('act'), userId, actorName, action, details, deviceLabel, ipAddress, nowIso());
}

function buildReminderHtml(params: {
  recipientName: string;
  title: string;
  message: string;
  badgeColor: string;
  badgeLabel: string;
}): string {
  return `<div style="font-family:Inter,Arial,sans-serif;background:#F5E6C8;padding:28px 16px;">
    <div style="max-width:520px;margin:0 auto;padding:28px;background:#FFFFFF;color:#1F2933;border-radius:14px;border:1px solid #E2CFA8;">
      <div style="font-size:13px;font-weight:700;color:${params.badgeColor};letter-spacing:0.06em;text-transform:uppercase;margin-bottom:8px;">
        ${escapeHtml(params.badgeLabel)}
      </div>
      <h2 style="margin:0 0 12px;color:#1F2933;font-size:22px;">${escapeHtml(params.title)}</h2>
      <p style="color:#1F2933;font-size:16px;line-height:1.6;margin:0 0 18px;">
        Hello ${escapeHtml(params.recipientName)},<br /><br />${escapeHtml(params.message)}
      </p>
      <p style="color:#42505D;font-size:14px;line-height:1.5;margin:18px 0 0;padding-top:14px;border-top:1px solid #E2CFA8;">
        DomainGuard Automated Expiry Alert
      </p>
    </div>
  </div>`;
}

async function dispatchUserNotification(params: {
  user: UserRecord;
  domainId?: string | null;
  domainName?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  reminderDays?: number | null;
  forceSecurity?: boolean;
  backgroundEmail?: boolean;
  req?: Request;
}): Promise<void> {
  const settings = getUserSettings(params.user.id);
  const isSecurity = params.forceSecurity || params.type === 'security' || params.type === 'new_device';
  const sendInApp = isSecurity || settings.inAppEnabled;
  const sendEmail = isSecurity || settings.emailEnabled;
  const channel: 'in_app' | 'email' | 'both' =
    sendInApp && sendEmail ? 'both' : sendEmail ? 'email' : 'in_app';

  const ts = nowIso();
  if (sendInApp) {
    db.prepare(`
      INSERT INTO notifications (
        id, user_id, domain_id, domain_name, type, title, message, reminder_days, channel, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      makeId('ntf'),
      params.user.id,
      params.domainId ?? null,
      params.domainName ?? null,
      params.type,
      params.title,
      params.message,
      params.reminderDays ?? null,
      channel,
      ts,
    );
  }

  if (sendEmail) {
    const emailSubject = `[DomainGuard] ${params.title}`;
    const emailText = `Hello ${params.user.fullName},\n\n${params.message}\n\n— DomainGuard Alerts`;

    db.prepare(`
      INSERT INTO email_logs (id, user_id, to_email, to_name, subject, body, category, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      makeId('eml'),
      params.user.id,
      params.user.email,
      params.user.fullName,
      emailSubject,
      emailText,
      params.type,
      ts,
    );

    const isUrgent = params.reminderDays !== undefined && params.reminderDays !== null && params.reminderDays <= 7;
    const badgeColor = isUrgent ? '#C62828' : '#0277BD';
    const badgeLabel = params.type === 'expiry' ? 'Domain Expiry Notice' : 'Domain Expiry Reminder';
    const html = buildReminderHtml({
      recipientName: params.user.fullName,
      title: params.title,
      message: params.message,
      badgeColor,
      badgeLabel,
    });

    if (hasMailTransport(params.req)) {
      const deliver = async () => {
        try {
          await sendEmailMessage(
            {
              to: params.user.email,
              subject: emailSubject,
              text: emailText,
              html,
            },
            params.req,
          );
        } catch {
          // Keep notification scan resilient if external mail credentials fail
        }
      };

      if (params.backgroundEmail) {
        void deliver();
      } else {
        await deliver();
      }
    }
  }
}

function getReminderBracket(days: number): number | null {
  if (days <= 0) return 0;
  if (days === 1) return 1;
  if (days <= 7) return 7;
  if (days <= 30) return 30;
  return null;
}

async function runDailyExpiryScan(options?: {
  userId?: string;
  domainId?: string;
  req?: Request;
}): Promise<{
  remindersSent: number;
  domainsChecked: number;
  scanDate: string;
}> {
  let remindersSent = 0;
  let domainsChecked = 0;
  const scanDate = todayUtcIso();

  const domainRows = options?.domainId && options?.userId
    ? (db
        .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
        .all(options.domainId, options.userId) as Array<Record<string, unknown>>)
    : options?.userId
      ? (db
          .prepare('SELECT * FROM domains WHERE user_id = ?')
          .all(options.userId) as Array<Record<string, unknown>>)
      : (db.prepare('SELECT * FROM domains').all() as Array<Record<string, unknown>>);

  const updateStatusStmt = db.prepare('UPDATE domains SET status = ?, updated_at = ? WHERE id = ?');
  const reserveReminderStmt = db.prepare(`
    INSERT OR IGNORE INTO reminder_deliveries (id, user_id, domain_id, expiry_date, reminder_days, sent_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const getUserStmt = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1');

  for (const row of domainRows) {
    const domain = mapDomainRow(row);
    domainsChecked += 1;

    const computedStatus = computeDomainStatus(domain.expiryDate, domain.status);
    if (computedStatus !== String(row.status)) {
      updateStatusStmt.run(computedStatus, nowIso(), domain.id);
      domain.status = computedStatus;
    }
    if (domain.status === 'cancelled') continue;

    const milestone = getReminderBracket(daysUntilDate(domain.expiryDate));
    if (milestone === null) continue;

    const userRow = getUserStmt.get(domain.userId) as Record<string, unknown> | undefined;
    if (!userRow) continue;
    const owner = mapUserRow(userRow);

    // Atomic database deduplication: UNIQUE(user_id, domain_id, expiry_date, reminder_days)
    const insertResult = reserveReminderStmt.run(
      makeId('rem'),
      owner.id,
      domain.id,
      domain.expiryDate,
      milestone,
      nowIso(),
    );

    if (Number(insertResult.changes) === 0) {
      // Already sent for this exact domain + expiry date + milestone -> never send twice
      continue;
    }

    const days = daysUntilDate(domain.expiryDate);
    let type: NotificationType = 'deadline_reminder';
    let title: string;
    let message: string;

    if (days < 0) {
      type = 'expiry';
      const overdue = Math.abs(days);
      title = `${domain.domainName} expired ${overdue} ${overdue === 1 ? 'day' : 'days'} ago`;
      message = `Your domain ${domain.domainName} (${domain.planYears}-year plan, ${formatInrAmount(domain.amountPaid)}) expired on ${domain.expiryDate}. Please renew it promptly.`;
    } else if (days === 0) {
      type = 'expiry';
      title = `${domain.domainName} expires today (${domain.expiryDate})`;
      message = `Today is the expiry date for ${domain.domainName} (${domain.planYears}-year plan, ${formatInrAmount(domain.amountPaid)}). Renew now to avoid downtime.`;
    } else if (days === 1) {
      title = `${domain.domainName} expires in 1 day`;
      message = `Final 1-day reminder: ${domain.domainName} expires tomorrow on ${domain.expiryDate} (${domain.planYears}-year plan, ${formatInrAmount(domain.amountPaid)}).`;
    } else if (days <= 7) {
      title = `${domain.domainName} expires in ${days} days`;
      message = `7-day expiry reminder: ${domain.domainName} expires on ${domain.expiryDate} (${days} days remaining).`;
    } else {
      title = `${domain.domainName} expires in ${days} days`;
      message = `30-day expiry reminder: ${domain.domainName} expires on ${domain.expiryDate} (${days} days remaining).`;
    }

    await dispatchUserNotification({
      user: owner,
      domainId: domain.id,
      domainName: domain.domainName,
      type,
      title,
      message,
      reminderDays: milestone,
      req: options?.req,
    });

    remindersSent += 1;
  }

  if (!options?.userId && !options?.domainId) {
    db.prepare(`
      INSERT INTO scheduler_state (key, value, updated_at)
      VALUES ('last_daily_scan_date', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(scanDate, nowIso());
  }

  return { remindersSent, domainsChecked, scanDate };
}

type OtpTarget =
  | { kind: 'login'; user: UserRecord }
  | { kind: 'signup'; pending: PendingSignup };

async function issueAndEmailOtp(target: OtpTarget, req: Request) {
  const rawFingerprint = String(req.headers['x-device-id'] || '').trim();
  const userAgent = String(req.headers['user-agent'] || '');
  const deviceFingerprint = crypto
    .createHash('sha256')
    .update(rawFingerprint || userAgent || 'default-device')
    .digest('hex')
    .slice(0, 32);
  const deviceLabel = parseDeviceLabel(userAgent);
  const ipAddress = clientIp(req);

  const targetEmail = target.kind === 'login' ? target.user.email : target.pending.email;
  const targetName = target.kind === 'login' ? target.user.fullName : target.pending.fullName;

  const isKnown =
    target.kind === 'login'
      ? Boolean(
          db
            .prepare('SELECT id FROM known_devices WHERE user_id = ? AND device_fingerprint = ?')
            .get(target.user.id, deviceFingerprint),
        )
      : false;
  const isNewDevice = !isKnown;

  const code = String(crypto.randomInt(100000, 1000000));
  const otpSalt = crypto.randomBytes(12).toString('hex');
  const otpHash = hashOtp(code, otpSalt);
  const now = Date.now();
  const expiresAt = new Date(now + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(now + OTP_RESEND_COOLDOWN_MS).toISOString();

  const subject =
    target.kind === 'signup'
      ? 'Your DomainGuard sign-up verification code'
      : 'Your DomainGuard login verification code';
  const actionLine =
    target.kind === 'signup'
      ? 'enter this 6-digit code to verify your email and create your account:'
      : 'enter this 6-digit code to finish signing in:';

  const safeName = escapeHtml(targetName);
  const safeDevice = escapeHtml(deviceLabel);

  await sendEmailMessage(
    {
      to: targetEmail,
      subject,
      text: `Hello ${targetName},\n\nYour 6-digit DomainGuard verification code is: ${code}\n\nThis code expires in 5 minutes and locks after 5 wrong attempts.\n\nDevice: ${deviceLabel}\n\nIf you did not request this code, please ignore this email.\n\n— DomainGuard Security`,
      html: `<div style="font-family:Inter,Arial,sans-serif;background:#F5E6C8;padding:28px 16px;"><div style="max-width:480px;margin:0 auto;padding:28px;background:#FFFFFF;color:#1F2933;border-radius:14px;border:1px solid #E2CFA8;"><div style="font-size:13px;font-weight:700;color:#0277BD;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:8px;">DomainGuard Security</div><h2 style="margin:0 0 12px;color:#1F2933;font-size:22px;">Verification Code</h2><p style="color:#1F2933;font-size:16px;line-height:1.6;margin:0 0 20px;">Hello ${safeName}, ${actionLine}</p><div style="margin:20px 0;padding:18px;background:#F5E6C8;border:1px solid #E2CFA8;border-radius:10px;text-align:center;font-size:34px;font-weight:700;letter-spacing:8px;color:#2E7D32;">${code}</div><p style="color:#42505D;font-size:14px;line-height:1.5;margin:16px 0 0;">This code expires in 5 minutes and is blocked after 5 wrong attempts. Device: ${safeDevice}.</p></div></div>`,
    },
    req,
  );

  // Invalidate previous unused OTP challenges for this user or pending signup
  const usedTs = nowIso();
  if (target.kind === 'login') {
    db.prepare('UPDATE otp_challenges SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(
      usedTs,
      target.user.id,
    );
  } else {
    db.prepare(
      'UPDATE otp_challenges SET used_at = ? WHERE pending_signup_id = ? AND used_at IS NULL',
    ).run(usedTs, target.pending.id);
  }

  const challengeId = makeId('otp');
  db.prepare(`
    INSERT INTO otp_challenges (
      id, user_id, pending_signup_id, otp_salt, otp_hash, expires_at, resend_available_at,
      attempts_count, is_locked, used_at, device_fingerprint, device_label, is_new_device, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, ?, ?, ?)
  `).run(
    challengeId,
    target.kind === 'login' ? target.user.id : null,
    target.kind === 'signup' ? target.pending.id : null,
    otpSalt,
    otpHash,
    expiresAt,
    resendAvailableAt,
    deviceFingerprint,
    deviceLabel,
    isNewDevice ? 1 : 0,
    ipAddress,
    usedTs,
  );

  // Store only masked OTP delivery metadata (never the code itself)
  if (target.kind === 'login') {
    db.prepare(`
      INSERT INTO email_logs (id, user_id, to_email, to_name, subject, body, category, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, 'otp', ?)
    `).run(
      makeId('eml'),
      target.user.id,
      targetEmail,
      targetName,
      subject,
      'A 6-digit verification code was sent to your email inbox.',
      usedTs,
    );
  }

  return {
    challengeId,
    email: targetEmail,
    expiresAt,
    resendAvailableAt,
    maxAttempts: OTP_MAX_ATTEMPTS,
    attemptsUsed: 0,
    isNewDevice,
    deviceLabel,
    message: 'OTP sent to your email',
  };
}

const SESSION_COOKIE_NAME = 'dg_session';

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || forwarded === 'https';
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    path: '/',
    maxAge: SESSION_TTL_MS,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
  });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const rawToken = bearerToken || readCookie(req, SESSION_COOKIE_NAME) || '';
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const sessionRow = db
    .prepare('SELECT token_hash, user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!sessionRow || new Date(String(sessionRow.expires_at)).getTime() <= Date.now()) {
    res.status(401).json({ error: 'Session expired. Please log in again.' });
    return;
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .get(String(sessionRow.user_id)) as Record<string, unknown> | undefined;
  if (!userRow) {
    res.status(401).json({ error: 'Account not found or inactive.' });
    return;
  }

  req.user = mapUserRow(userRow);
  req.tokenHash = tokenHash;
  next();
}

function parseDomainPayload(body: Record<string, unknown>): {
  error?: string;
  domainName?: string;
  purchaseDate?: string;
  amountPaid?: number;
  planYears?: PlanYears;
  expiryDate?: string;
  autoRenew?: boolean;
  notes?: string;
} {
  const domainName = String(body?.domainName || '').trim().toLowerCase();
  const purchaseDate = String(body?.purchaseDate || '').trim();
  const amountRaw = Number(body?.amountPaid);
  const planYearsRaw = Number(body?.planYears);
  const autoRenew = typeof body?.autoRenew === 'boolean' ? body.autoRenew : true;
  const notes = String(body?.notes || '').trim().slice(0, 500);

  if (!DOMAIN_REGEX.test(domainName)) {
    return { error: 'Please enter a valid domain name (for example, example.com).' };
  }
  if (!isValidIsoDate(purchaseDate)) {
    return { error: 'Please enter a valid purchase date (YYYY-MM-DD).' };
  }
  if (!Number.isFinite(amountRaw) || amountRaw < 0 || amountRaw > 100_000_000) {
    return { error: 'Please enter a valid Amount Paid in ₹ (0 or more).' };
  }
  if (!ALLOWED_PLAN_YEARS.includes(planYearsRaw as PlanYears)) {
    return { error: 'Plan must be 1, 2, 3, or 5 years.' };
  }

  const planYears = planYearsRaw as PlanYears;
  const amountPaid = Math.round(amountRaw * 100) / 100;
  const expiryDate = addYearsToIsoDate(purchaseDate, planYears);

  return {
    domainName,
    purchaseDate,
    amountPaid,
    planYears,
    expiryDate,
    autoRenew,
    notes,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  const allowedOrigins = new Set(
    [
      process.env.APP_URL || '',
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
      ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
    ]
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, x-device-id, x-gmail-access-token',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const schedulerRow = db
      .prepare("SELECT value FROM scheduler_state WHERE key = 'last_daily_scan_date'")
      .get() as { value?: string } | undefined;
    res.json({
      ok: true,
      service: 'domainguard',
      database: 'sqlite',
      smtpConfigured: isSmtpConfigured(),
      gmailOAuthEnabled: true,
      lastDailyScanDate: schedulerRow?.value || null,
      timestamp: nowIso(),
    });
  });

  app.post('/api/contact', (req, res) => {
    const question = String(req.body?.question || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (question.length < 4 || question.length > 600) {
      res.status(400).json({ error: 'Please enter a short question (4 to 600 characters).' });
      return;
    }
    if (email && !EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const answer =
      'DomainGuard supports Developer and Company sign-ups with 6-digit server-side OTP verification, calculates expiry dates for 1, 2, 3, or 5-year plans, and sends daily email + in-app alerts at 30, 7, 1, and 0 days before expiry.';
    db.prepare(
      'INSERT INTO contact_inquiries (id, question, email, answer, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(makeId('inq'), question, email || 'visitor@unspecified', answer, nowIso());
    res.json({ ok: true, answer });
  });

  // Send Gmail API test email (scoped strictly to current user's logs)
  app.post('/api/gmail/send-test', requireAuth, async (req: AuthedRequest, res) => {
    const token = extractGmailToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Gmail is not connected yet. Click "Sign in with Google" first.',
        gmailAuthError: true,
      });
      return;
    }
    const to = String(req.body?.to || '').trim().toLowerCase();
    const subject = String(req.body?.subject || 'DomainGuard Gmail API Test').trim();
    const message = String(
      req.body?.message || 'Your Gmail API (OAuth) email connection for DomainGuard is active.',
    ).trim();

    if (!EMAIL_REGEX.test(to)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }
    if (subject.length < 2 || subject.length > 160) {
      res.status(400).json({ error: 'Subject must be between 2 and 160 characters.' });
      return;
    }
    if (message.length < 2 || message.length > 2000) {
      res.status(400).json({ error: 'Message must be between 2 and 2000 characters.' });
      return;
    }

    try {
      const result = await sendGmailApiMail({
        accessToken: token,
        to,
        subject,
        text: message,
        html: `<div style="font-family:Inter,Arial,sans-serif;background:#F5E6C8;padding:28px 16px;"><div style="max-width:480px;margin:0 auto;padding:28px;background:#FFFFFF;color:#1F2933;border-radius:14px;border:1px solid #E2CFA8;"><div style="font-size:13px;font-weight:700;color:#0277BD;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:8px;">DomainGuard</div><h2 style="margin:0 0 12px;color:#1F2933;font-size:22px;">${escapeHtml(subject)}</h2><p style="color:#1F2933;font-size:16px;line-height:1.6;margin:0 0 18px;">${escapeHtml(message)}</p><p style="color:#2E7D32;font-size:14px;font-weight:600;margin:20px 0 0;padding-top:14px;border-top:1px solid #E2CFA8;">✓ Sent securely via DomainGuard Gmail API (OAuth).</p></div></div>`,
      });
      db.prepare(`
        INSERT INTO email_logs (id, user_id, to_email, to_name, subject, body, category, sent_at)
        VALUES (?, ?, ?, ?, ?, ?, 'security', ?)
      `).run(
        makeId('eml'),
        req.user!.id,
        to,
        to,
        subject,
        'Test email delivered via connected Gmail API (OAuth).',
        nowIso(),
      );
      pushActivity(
        req.user!.id,
        req.user!.fullName,
        'gmail.test_sent',
        `Sent Gmail API test email to ${to}.`,
        parseDeviceLabel(String(req.headers['user-agent'] || '')),
        clientIp(req),
      );
      res.json({
        ok: true,
        messageId: result.messageId,
        message: `Test email sent to ${to} via Gmail API.`,
      });
    } catch (err) {
      const typed = err as Error & { status?: number; gmailAuthError?: boolean };
      res.status(typed.status || 502).json({
        error: typed.message || 'Could not send test email via Gmail API.',
        gmailAuthError: Boolean(typed.gmailAuthError),
      });
    }
  });

  // Sign-Up: Developer (companyName, email, password) or Company (companyName, companyLocation, email, password)
  // Account is created in SQLite ONLY after OTP is verified.
  app.post('/api/auth/register', async (req, res) => {
    const rawType = String(req.body?.accountType || '').trim().toLowerCase();
    const accountType: AccountType | null =
      rawType === 'developer' ? 'developer' : rawType === 'company' ? 'company' : null;
    const companyName = String(req.body?.companyName || '').trim();
    const companyLocation = String(req.body?.companyLocation || '').trim();
    const fullNameInput = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!accountType) {
      res.status(400).json({ error: 'Please select whether you are signing up as a Developer or a Company.' });
      return;
    }
    if (companyName.length < 2) {
      res.status(400).json({ error: 'Please enter a valid company name (at least 2 characters).' });
      return;
    }
    if (accountType === 'company' && companyLocation.length < 2) {
      res.status(400).json({ error: 'Please enter the company location (at least 2 characters).' });
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({
        error:
          accountType === 'company'
            ? 'Please enter a valid company email ID.'
            : 'Please enter a valid email ID.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      res.status(409).json({ error: 'An account with this email ID already exists. Please log in instead.' });
      return;
    }
    if (!hasMailTransport(req)) {
      res.status(503).json({
        error:
          'Connect Gmail with "Sign in with Google" first (or configure SMTP secrets) to send verification codes.',
      });
      return;
    }

    const fullName =
      fullNameInput.length >= 2
        ? fullNameInput
        : accountType === 'company'
          ? companyName
          : deriveDisplayNameFromEmail(email);

    const nowMs = Date.now();
    // Remove expired or prior pending signup for this email
    db.prepare('DELETE FROM pending_signups WHERE email = ? OR expires_at <= ?').run(
      email,
      new Date(nowMs).toISOString(),
    );

    const pending: PendingSignup = {
      id: makeId('psg'),
      accountType,
      companyName,
      companyLocation: accountType === 'company' ? companyLocation : '',
      fullName,
      email,
      passwordHash: hashPassword(password),
      expiresAt: new Date(nowMs + 30 * 60 * 1000).toISOString(),
      createdAt: nowIso(),
    };

    try {
      db.prepare(`
        INSERT INTO pending_signups (
          id, account_type, company_name, company_location, full_name, email, password_hash, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        pending.id,
        pending.accountType,
        pending.companyName,
        pending.companyLocation,
        pending.fullName,
        pending.email,
        pending.passwordHash,
        pending.expiresAt,
        pending.createdAt,
      );

      const challenge = await issueAndEmailOtp({ kind: 'signup', pending }, req);
      res.status(201).json(challenge);
    } catch (err) {
      db.prepare('DELETE FROM pending_signups WHERE id = ?').run(pending.id);
      const typed = err as Error & { status?: number; gmailAuthError?: boolean };
      res.status(typed.status || 502).json({
        error: typed.message || 'Could not send verification email. Please check Gmail / SMTP settings.',
        gmailAuthError: Boolean(typed.gmailAuthError),
      });
    }
  });

  // Login: check email & password -> issue 6-digit OTP
  app.post('/api/auth/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email ID.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'Please enter your password.' });
      return;
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE email = ? AND is_active = 1')
      .get(email) as Record<string, unknown> | undefined;

    if (!userRow) {
      // Rescue incomplete signups whose password matches a valid pending_signup record
      const pendingRow = db
        .prepare('SELECT * FROM pending_signups WHERE email = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1')
        .get(email, nowIso()) as Record<string, unknown> | undefined;

      if (pendingRow) {
        const pending = mapPendingRow(pendingRow);
        if (verifyPassword(password, pending.passwordHash) && hasMailTransport(req)) {
          try {
            const challenge = await issueAndEmailOtp({ kind: 'signup', pending }, req);
            res.json({
              ...challenge,
              pendingSignupVerification: true,
              message:
                'Your sign-up email was not verified yet. We sent a fresh 6-digit OTP to finish creating your account.',
            });
            return;
          } catch (err) {
            const typed = err as Error & { status?: number; gmailAuthError?: boolean };
            res.status(typed.status || 502).json({
              error: typed.message || 'Could not send verification OTP email.',
              gmailAuthError: Boolean(typed.gmailAuthError),
            });
            return;
          }
        }
      }

      res.status(401).json({ error: 'Invalid email ID or password.' });
      return;
    }

    const user = mapUserRow(userRow);
    if (!verifyPassword(password, user.passwordHash)) {
      pushActivity(
        user.id,
        user.fullName,
        'auth.password_failed',
        `Failed password attempt for ${email}.`,
        parseDeviceLabel(String(req.headers['user-agent'] || '')),
        clientIp(req),
      );
      res.status(401).json({ error: 'Invalid email ID or password.' });
      return;
    }

    if (!hasMailTransport(req)) {
      res.status(503).json({
        error:
          'Connect Gmail with "Sign in with Google" first (or configure SMTP secrets) to send verification codes.',
      });
      return;
    }

    try {
      const challenge = await issueAndEmailOtp({ kind: 'login', user }, req);
      res.json(challenge);
    } catch (err) {
      const typed = err as Error & { status?: number; gmailAuthError?: boolean };
      res.status(typed.status || 502).json({
        error: typed.message || 'Could not send OTP email. Please check Gmail / SMTP settings.',
        gmailAuthError: Boolean(typed.gmailAuthError),
      });
    }
  });

  // Resend OTP after 30s cooldown
  app.post('/api/auth/resend-otp', async (req, res) => {
    const challengeId = String(req.body?.challengeId || '').trim();
    const row = db
      .prepare('SELECT * FROM otp_challenges WHERE id = ?')
      .get(challengeId) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Verification session not found. Please start again.' });
      return;
    }

    const previous = mapOtpRow(row);
    const waitMs = new Date(previous.resendAvailableAt).getTime() - Date.now();
    if (waitMs > 0) {
      res.status(429).json({
        error: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting a new code.`,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
      });
      return;
    }

    let target: OtpTarget | null = null;
    if (previous.pendingSignupId) {
      const pendingRow = db
        .prepare('SELECT * FROM pending_signups WHERE id = ?')
        .get(previous.pendingSignupId) as Record<string, unknown> | undefined;
      if (!pendingRow || new Date(String(pendingRow.expires_at)).getTime() <= Date.now()) {
        res.status(404).json({ error: 'Sign-up session expired. Please submit your details again.' });
        return;
      }
      const pending = mapPendingRow(pendingRow);
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email)) {
        res.status(409).json({ error: 'An account with this email ID already exists. Please log in.' });
        return;
      }
      target = { kind: 'signup', pending };
    } else if (previous.userId) {
      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
        .get(previous.userId) as Record<string, unknown> | undefined;
      if (!userRow) {
        res.status(404).json({ error: 'Account unavailable.' });
        return;
      }
      target = { kind: 'login', user: mapUserRow(userRow) };
    }

    if (!target) {
      res.status(404).json({ error: 'Verification session unavailable.' });
      return;
    }

    try {
      const next = await issueAndEmailOtp(target, req);
      res.json(next);
    } catch (err) {
      const typed = err as Error & { status?: number; gmailAuthError?: boolean };
      res.status(typed.status || 502).json({
        error: typed.message || 'Could not resend OTP email.',
        gmailAuthError: Boolean(typed.gmailAuthError),
      });
    }
  });

  // Verify 6-digit OTP -> creates user for pending signup OR creates session for login
  app.post('/api/auth/verify-otp', async (req, res) => {
    const challengeId = String(req.body?.challengeId || '').trim();
    const code = String(req.body?.code || '').trim();

    if (!challengeId || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM otp_challenges WHERE id = ?')
      .get(challengeId) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Verification session not found.' });
      return;
    }

    const challenge = mapOtpRow(row);
    const pendingRow = challenge.pendingSignupId
      ? (db
          .prepare('SELECT * FROM pending_signups WHERE id = ?')
          .get(challenge.pendingSignupId) as Record<string, unknown> | undefined)
      : undefined;
    const existingUserRow = challenge.userId
      ? (db
          .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
          .get(challenge.userId) as Record<string, unknown> | undefined)
      : undefined;

    if (challenge.pendingSignupId && !pendingRow) {
      res.status(404).json({ error: 'Sign-up verification expired. Please generate a new OTP.' });
      return;
    }
    if (!challenge.pendingSignupId && !existingUserRow) {
      res.status(404).json({ error: 'Account unavailable.' });
      return;
    }

    if (challenge.usedAt) {
      res.status(400).json({ error: 'This code was already used. Request a new code.' });
      return;
    }
    if (challenge.isLocked) {
      res.status(429).json({
        error: 'Too many wrong attempts. This code is blocked — please resend a new OTP.',
        locked: true,
        attemptsUsed: challenge.attemptsCount,
      });
      return;
    }
    if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
      res.status(400).json({
        error: 'This code has expired (5-minute limit). Click Resend OTP to get a new one.',
        expired: true,
      });
      return;
    }

    const providedHash = hashOtp(code, challenge.otpSalt);
    if (!safeEqualHex(providedHash, challenge.otpHash)) {
      const nextAttempts = challenge.attemptsCount + 1;
      const nowLocked = nextAttempts >= OTP_MAX_ATTEMPTS;

      db.prepare('UPDATE otp_challenges SET attempts_count = ?, is_locked = ? WHERE id = ?').run(
        nextAttempts,
        nowLocked ? 1 : 0,
        challenge.id,
      );

      if (existingUserRow) {
        const user = mapUserRow(existingUserRow);
        if (nowLocked) {
          pushActivity(
            user.id,
            user.fullName,
            'auth.otp_locked',
            `OTP verification blocked after ${OTP_MAX_ATTEMPTS} invalid attempts.`,
            challenge.deviceLabel,
            challenge.ipAddress,
          );
          await dispatchUserNotification({
            user,
            type: 'security',
            title: 'Security alert: OTP temporarily blocked',
            message: `5 wrong verification codes were entered for ${user.email} from ${challenge.deviceLabel}.`,
            forceSecurity: true,
          });
        } else {
          pushActivity(
            user.id,
            user.fullName,
            'auth.otp_failed',
            `Invalid OTP attempt (${nextAttempts}/${OTP_MAX_ATTEMPTS}).`,
            challenge.deviceLabel,
            challenge.ipAddress,
          );
        }
      }

      if (nowLocked) {
        res.status(429).json({
          error: 'OTP blocked after 5 wrong attempts. Click Resend OTP for a new code.',
          locked: true,
          attemptsUsed: nextAttempts,
        });
        return;
      }

      res.status(401).json({
        error: `Incorrect code. ${OTP_MAX_ATTEMPTS - nextAttempts} attempts remaining.`,
        attemptsUsed: nextAttempts,
      });
      return;
    }

    const verifiedTs = nowIso();
    let user: UserRecord;

    if (pendingRow) {
      const pending = mapPendingRow(pendingRow);
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email)) {
        res.status(409).json({ error: 'An account with this email ID already exists. Please log in.' });
        return;
      }

      const role: UserRole = pending.accountType === 'company' ? 'admin' : 'developer';
      const newUserId = makeId('usr');

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO users (
            id, account_type, company_name, company_location, full_name,
            email, password_hash, role, is_active, last_login_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          newUserId,
          pending.accountType,
          pending.companyName,
          pending.companyLocation,
          pending.fullName,
          pending.email,
          pending.passwordHash,
          role,
          verifiedTs,
          verifiedTs,
        );

        db.prepare(
          'INSERT INTO user_settings (user_id, email_enabled, in_app_enabled, updated_at) VALUES (?, 1, 1, ?)',
        ).run(newUserId, verifiedTs);

        db.prepare('UPDATE otp_challenges SET used_at = ?, user_id = ?, pending_signup_id = NULL WHERE id = ?').run(
          verifiedTs,
          newUserId,
          challenge.id,
        );

        db.prepare('DELETE FROM pending_signups WHERE id = ?').run(pending.id);

        db.prepare(`
          INSERT OR IGNORE INTO known_devices (id, user_id, device_fingerprint, device_label, first_seen_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          makeId('dev'),
          newUserId,
          challenge.deviceFingerprint,
          challenge.deviceLabel,
          verifiedTs,
          verifiedTs,
        );

        db.prepare(`
          INSERT INTO email_logs (id, user_id, to_email, to_name, subject, body, category, sent_at)
          VALUES (?, ?, ?, ?, ?, ?, 'otp', ?)
        `).run(
          makeId('eml'),
          newUserId,
          pending.email,
          pending.fullName,
          'Your DomainGuard sign-up verification code',
          'Account email verified with a 6-digit OTP code.',
          verifiedTs,
        );

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      user = mapUserRow(
        db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId) as Record<string, unknown>,
      );

      pushActivity(
        user.id,
        user.fullName,
        'account.registered',
        `Verified email via OTP and created ${pending.accountType === 'company' ? 'Company' : 'Developer'} account for "${pending.companyName}".`,
        challenge.deviceLabel,
        challenge.ipAddress,
      );
    } else {
      user = mapUserRow(existingUserRow!);
      db.prepare('UPDATE otp_challenges SET used_at = ? WHERE id = ?').run(verifiedTs, challenge.id);
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(verifiedTs, user.id);

      if (challenge.isNewDevice) {
        db.prepare(`
          INSERT OR IGNORE INTO known_devices (id, user_id, device_fingerprint, device_label, first_seen_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          makeId('dev'),
          user.id,
          challenge.deviceFingerprint,
          challenge.deviceLabel,
          verifiedTs,
          verifiedTs,
        );
        await dispatchUserNotification({
          user,
          type: 'new_device',
          title: `New device login: ${challenge.deviceLabel}`,
          message: `A new sign-in to ${user.email} was verified from ${challenge.deviceLabel}.`,
          forceSecurity: true,
        });
      } else {
        db.prepare(
          'UPDATE known_devices SET last_seen_at = ? WHERE user_id = ? AND device_fingerprint = ?',
        ).run(verifiedTs, user.id, challenge.deviceFingerprint);
      }

      pushActivity(
        user.id,
        user.fullName,
        'auth.login_verified',
        `Verified OTP sign-in.`,
        challenge.deviceLabel,
        challenge.ipAddress,
      );
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(rawToken);
    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, device_label, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      tokenHash,
      user.id,
      challenge.deviceLabel,
      new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      verifiedTs,
    );

    setSessionCookie(req, res, rawToken);
    res.json({
      token: rawToken,
      user: sanitizeUser(user),
      isNewDevice: challenge.isNewDevice,
    });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawToken = bearerToken || readCookie(req, SESSION_COOKIE_NAME) || '';
    if (rawToken) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  // Dashboard Summary (strictly scoped to req.user!.id)
  app.get('/api/dashboard/summary', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const domains = (
      db.prepare('SELECT * FROM domains WHERE user_id = ?').all(uid) as Array<Record<string, unknown>>
    ).map(mapDomainRow);
    const active = domains.filter((d) => d.status !== 'cancelled');
    const unreadRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(uid) as { cnt: number };

    const totalSpendInr = Math.round(domains.reduce((sum, d) => sum + d.amountPaid, 0) * 100) / 100;

    res.json({
      totalDomains: domains.length,
      activeHealthy: active.filter((d) => daysUntilDate(d.expiryDate) > 30).length,
      expiring30Days: active.filter((d) => {
        const days = daysUntilDate(d.expiryDate);
        return days >= 0 && days <= 30;
      }).length,
      expiring7Days: active.filter((d) => {
        const days = daysUntilDate(d.expiryDate);
        return days >= 0 && days <= 7;
      }).length,
      expiredCount: active.filter((d) => daysUntilDate(d.expiryDate) < 0).length,
      autoRenewOff: active.filter((d) => !d.autoRenew).length,
      unreadNotifications: Number(unreadRow.cnt || 0),
      totalSpendInr,
    });
  });

  // Domains CRUD (strictly scoped to req.user!.id)
  app.get('/api/domains', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const rows = (
      db.prepare('SELECT * FROM domains WHERE user_id = ?').all(uid) as Array<Record<string, unknown>>
    )
      .map(mapDomainRow)
      .map(serializeDomain)
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
    res.json({ domains: rows });
  });

  app.post('/api/domains', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const parsed = parseDomainPayload(req.body || {});
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const exists = db
      .prepare('SELECT id FROM domains WHERE user_id = ? AND domain_name = ?')
      .get(uid, parsed.domainName!);
    if (exists) {
      res.status(409).json({ error: `${parsed.domainName} is already in your domain list.` });
      return;
    }

    const ts = nowIso();
    const domainId = makeId('dom');
    const status = computeDomainStatus(parsed.expiryDate!);

    db.prepare(`
      INSERT INTO domains (
        id, user_id, domain_name, purchase_date, amount_paid, plan_years,
        expiry_date, auto_renew, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      domainId,
      uid,
      parsed.domainName!,
      parsed.purchaseDate!,
      parsed.amountPaid!,
      parsed.planYears!,
      parsed.expiryDate!,
      parsed.autoRenew ? 1 : 0,
      status,
      parsed.notes || '',
      ts,
      ts,
    );

    const createdRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(domainId, uid) as Record<string, unknown>;
    const entity = mapDomainRow(createdRow);

    await dispatchUserNotification({
      user: req.user!,
      domainId: entity.id,
      domainName: entity.domainName,
      type: 'registration',
      title: `Domain added: ${entity.domainName}`,
      message: `${entity.domainName} (${entity.planYears}-year plan, ${formatInrAmount(entity.amountPaid)}) expires on ${entity.expiryDate}. You will receive reminders at 30, 7, and 1 days before expiry, and on the expiry date.`,
      backgroundEmail: true,
      req,
    });

    pushActivity(
      uid,
      req.user!.fullName,
      'domain.created',
      `Added ${entity.domainName} (Purchased ${entity.purchaseDate}, ${entity.planYears}y plan, ${formatInrAmount(entity.amountPaid)}, Expires ${entity.expiryDate}).`,
      parseDeviceLabel(String(req.headers['user-agent'] || '')),
      clientIp(req),
    );

    void runDailyExpiryScan({ userId: uid, domainId: entity.id, req });
    res.status(201).json({ domain: serializeDomain(entity) });
  });

  app.post('/api/domains/bulk', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const rawItems: unknown[] | null = Array.isArray(req.body?.domains)
      ? (req.body.domains as unknown[])
      : null;
    if (!rawItems || rawItems.length === 0) {
      res.status(400).json({ error: 'Please provide at least one domain to import.' });
      return;
    }
    if (rawItems.length > 5000) {
      res.status(400).json({ error: 'Please import up to 5,000 domains per batch.' });
      return;
    }

    const existingRows = db
      .prepare('SELECT domain_name FROM domains WHERE user_id = ?')
      .all(uid) as Array<{ domain_name: string }>;
    const existingSet = new Set(existingRows.map((r) => String(r.domain_name).toLowerCase()));

    const validToInsert: Array<{
      id: string;
      domainName: string;
      purchaseDate: string;
      amountPaid: number;
      planYears: PlanYears;
      expiryDate: string;
      autoRenew: boolean;
      status: DomainStatus;
      notes: string;
    }> = [];
    const errors: Array<{ index: number; domainName: string; error: string }> = [];
    let skippedCount = 0;

    rawItems.forEach((raw: unknown, idx: number) => {
      const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const parsed = parseDomainPayload(record);
      if (parsed.error) {
        errors.push({
          index: idx,
          domainName: String(record.domainName || '').trim(),
          error: parsed.error,
        });
        return;
      }
      if (existingSet.has(parsed.domainName!)) {
        skippedCount += 1;
        return;
      }
      existingSet.add(parsed.domainName!);
      validToInsert.push({
        id: makeId('dom'),
        domainName: parsed.domainName!,
        purchaseDate: parsed.purchaseDate!,
        amountPaid: parsed.amountPaid!,
        planYears: parsed.planYears!,
        expiryDate: parsed.expiryDate!,
        autoRenew: parsed.autoRenew ?? true,
        status: computeDomainStatus(parsed.expiryDate!),
        notes: parsed.notes || '',
      });
    });

    if (validToInsert.length === 0) {
      res.status(errors.length > 0 ? 400 : 200).json({
        createdCount: 0,
        skippedCount,
        errors: errors.slice(0, 50),
        domains: [],
        message:
          errors.length > 0
            ? errors[0].error
            : 'All listed domains are already in your domain list.',
      });
      return;
    }

    const ts = nowIso();
    const insertStmt = db.prepare(`
      INSERT INTO domains (
        id, user_id, domain_name, purchase_date, amount_paid, plan_years,
        expiry_date, auto_renew, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const item of validToInsert) {
        insertStmt.run(
          item.id,
          uid,
          item.domainName,
          item.purchaseDate,
          item.amountPaid,
          item.planYears,
          item.expiryDate,
          item.autoRenew ? 1 : 0,
          item.status,
          item.notes,
          ts,
          ts,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const insertedDomains = validToInsert.map((item) =>
      serializeDomain({
        id: item.id,
        userId: uid,
        domainName: item.domainName,
        purchaseDate: item.purchaseDate,
        amountPaid: item.amountPaid,
        planYears: item.planYears,
        expiryDate: item.expiryDate,
        autoRenew: item.autoRenew,
        status: item.status,
        notes: item.notes,
        createdAt: ts,
        updatedAt: ts,
      }),
    );

    const previewNames = validToInsert
      .slice(0, 3)
      .map((d) => d.domainName)
      .join(', ');
    const moreLabel =
      validToInsert.length > 3 ? ` and ${validToInsert.length - 3} more` : '';

    await dispatchUserNotification({
      user: req.user!,
      domainId: validToInsert.length === 1 ? validToInsert[0].id : null,
      domainName: validToInsert.length === 1 ? validToInsert[0].domainName : null,
      type: 'registration',
      title: `Imported ${validToInsert.length} ${validToInsert.length === 1 ? 'domain' : 'domains'}`,
      message: `Added ${previewNames}${moreLabel} to DomainGuard. Daily expiry alerts are enabled at 30, 7, 1, and 0 days before expiry.`,
      backgroundEmail: true,
      req,
    });

    pushActivity(
      uid,
      req.user!.fullName,
      'domain.bulk_imported',
      `Imported ${validToInsert.length} ${validToInsert.length === 1 ? 'domain' : 'domains'}${skippedCount > 0 ? ` (${skippedCount} duplicate skipped)` : ''}.`,
      parseDeviceLabel(String(req.headers['user-agent'] || '')),
      clientIp(req),
    );

    void runDailyExpiryScan({ userId: uid, req });

    res.status(201).json({
      createdCount: insertedDomains.length,
      skippedCount,
      errors: errors.slice(0, 50),
      domains: insertedDomains,
    });
  });

  app.put('/api/domains/:id', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const existingRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown> | undefined;

    if (!existingRow) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }

    const existing = mapDomainRow(existingRow);
    const parsed = parseDomainPayload({
      domainName: req.body?.domainName ?? existing.domainName,
      purchaseDate: req.body?.purchaseDate ?? existing.purchaseDate,
      amountPaid: req.body?.amountPaid ?? existing.amountPaid,
      planYears: req.body?.planYears ?? existing.planYears,
      autoRenew: req.body?.autoRenew ?? existing.autoRenew,
      notes: req.body?.notes ?? existing.notes,
    });
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const duplicate = db
      .prepare('SELECT id FROM domains WHERE user_id = ? AND domain_name = ? AND id != ?')
      .get(uid, parsed.domainName!, existing.id);
    if (duplicate) {
      res.status(409).json({ error: `${parsed.domainName} already exists in your domain list.` });
      return;
    }

    const nextStatus =
      req.body?.status === 'cancelled'
        ? 'cancelled'
        : computeDomainStatus(parsed.expiryDate!);
    const ts = nowIso();

    db.prepare(`
      UPDATE domains
      SET domain_name = ?, purchase_date = ?, amount_paid = ?, plan_years = ?,
          expiry_date = ?, auto_renew = ?, status = ?, notes = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      parsed.domainName!,
      parsed.purchaseDate!,
      parsed.amountPaid!,
      parsed.planYears!,
      parsed.expiryDate!,
      parsed.autoRenew ? 1 : 0,
      nextStatus,
      parsed.notes || '',
      ts,
      existing.id,
      uid,
    );

    const updatedRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(existing.id, uid) as Record<string, unknown>;
    const updated = mapDomainRow(updatedRow);

    pushActivity(
      uid,
      req.user!.fullName,
      'domain.updated',
      `Updated ${updated.domainName} (${updated.planYears}y plan, ${formatInrAmount(updated.amountPaid)}, Expires ${updated.expiryDate}).`,
      parseDeviceLabel(String(req.headers['user-agent'] || '')),
      clientIp(req),
    );

    void runDailyExpiryScan({ userId: uid, domainId: updated.id, req });
    res.json({ domain: serializeDomain(updated) });
  });

  app.patch('/api/domains/:id', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const existingRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown> | undefined;

    if (!existingRow) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }

    const existing = mapDomainRow(existingRow);
    const autoRenew =
      typeof req.body?.autoRenew === 'boolean' ? req.body.autoRenew : existing.autoRenew;
    const status =
      req.body?.status === 'cancelled'
        ? 'cancelled'
        : computeDomainStatus(existing.expiryDate);

    db.prepare(`
      UPDATE domains SET auto_renew = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?
    `).run(autoRenew ? 1 : 0, status, nowIso(), existing.id, uid);

    const updatedRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(existing.id, uid) as Record<string, unknown>;
    res.json({ domain: serializeDomain(mapDomainRow(updatedRow)) });
  });

  app.delete('/api/domains/:id', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const existingRow = db
      .prepare('SELECT * FROM domains WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown> | undefined;
    if (!existingRow) {
      res.status(404).json({ error: 'Domain not found.' });
      return;
    }
    const existing = mapDomainRow(existingRow);
    db.prepare('DELETE FROM domains WHERE id = ? AND user_id = ?').run(existing.id, uid);
    pushActivity(
      uid,
      req.user!.fullName,
      'domain.deleted',
      `Deleted ${existing.domainName} from monitoring.`,
      parseDeviceLabel(String(req.headers['user-agent'] || '')),
      clientIp(req),
    );
    res.json({ ok: true });
  });

  // Notifications & Email Outbox (strictly scoped to req.user!.id)
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const notifications = (
      db
        .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC')
        .all(uid) as Array<Record<string, unknown>>
    ).map(mapNotificationRow);

    const emailLogs = (
      db
        .prepare('SELECT * FROM email_logs WHERE user_id = ? ORDER BY sent_at DESC')
        .all(uid) as Array<Record<string, unknown>>
    ).map(mapEmailLogRow);

    res.json({ notifications, emailLogs });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const row = db
      .prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const current = mapNotificationRow(row);
    const nextRead = typeof req.body?.isRead === 'boolean' ? req.body.isRead : !current.isRead;
    db.prepare('UPDATE notifications SET is_read = ? WHERE id = ? AND user_id = ?').run(
      nextRead ? 1 : 0,
      current.id,
      uid,
    );
    const updated = db
      .prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?')
      .get(current.id, uid) as Record<string, unknown>;
    res.json({ notification: mapNotificationRow(updated) });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const row = db
      .prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
      req.params.id,
      uid,
    );
    const updated = db
      .prepare('SELECT * FROM notifications WHERE id = ? AND user_id = ?')
      .get(req.params.id, uid) as Record<string, unknown>;
    res.json({ notification: mapNotificationRow(updated) });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/unread-all', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 0 WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/jobs/run-expiry-scan', requireAuth, async (req: AuthedRequest, res) => {
    const summary = await runDailyExpiryScan({ userId: req.user!.id, req });
    res.json({ ok: true, ...summary });
  });

  // Activity logs & verified devices (strictly scoped to req.user!.id)
  app.get('/api/activity', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const logs = (
      db
        .prepare('SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500')
        .all(uid) as Array<Record<string, unknown>>
    ).map(mapActivityRow);

    const devices = (
      db
        .prepare(
          'SELECT id, device_label, first_seen_at, last_seen_at FROM known_devices WHERE user_id = ? ORDER BY last_seen_at DESC',
        )
        .all(uid) as Array<Record<string, unknown>>
    ).map((d) => ({
      id: String(d.id),
      deviceLabel: String(d.device_label),
      firstSeenAt: String(d.first_seen_at),
      lastSeenAt: String(d.last_seen_at),
    }));

    res.json({ logs, devices });
  });

  // User notification settings (strictly scoped to req.user!.id)
  app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    res.json({ settings: getUserSettings(req.user!.id) });
  });

  app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const current = getUserSettings(uid);
    const emailEnabled =
      typeof req.body?.emailEnabled === 'boolean' ? req.body.emailEnabled : current.emailEnabled;
    const inAppEnabled =
      typeof req.body?.inAppEnabled === 'boolean' ? req.body.inAppEnabled : current.inAppEnabled;
    const updatedAt = nowIso();
    db.prepare(
      'UPDATE user_settings SET email_enabled = ?, in_app_enabled = ?, updated_at = ? WHERE user_id = ?',
    ).run(emailEnabled ? 1 : 0, inAppEnabled ? 1 : 0, updatedAt, uid);

    res.json({
      settings: {
        userId: uid,
        emailEnabled,
        inAppEnabled,
        updatedAt,
      },
    });
  });

  // Scheduled daily expiry job: runs immediately on boot, and checks once per day across midnight rollovers
  const checkAndRunDailyJob = async () => {
    try {
      const today = todayUtcIso();
      const row = db
        .prepare("SELECT value FROM scheduler_state WHERE key = 'last_daily_scan_date'")
        .get() as { value?: string } | undefined;
      if (row?.value !== today) {
        await runDailyExpiryScan();
      }
    } catch {
      // Keep daily scheduler resilient
    }
  };

  void checkAndRunDailyJob();
  setInterval(() => {
    void checkAndRunDailyJob();
  }, 60 * 60 * 1000).unref();

  const httpServer = http.createServer(app);
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`DomainGuard server listening on http://localhost:${PORT} (SQLite DB: ${DB_PATH})`);
  });

  const shutdown = async () => {
    try {
      if (viteServer) {
        await viteServer.close();
      }
    } catch {
      // Ignore vite close errors on exit
    }
    try {
      httpServer.close();
    } catch {
      // Ignore server close errors
    }
    try {
      db.close();
    } catch {
      // Ignore db close errors
    }
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
}

startServer().catch((err) => {
  console.error('Failed to start DomainGuard server:', err);
  process.exit(1);
});
