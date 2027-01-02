import type {
  ActivityLogItem,
  CompanyProfile,
  DashboardSummary,
  DeveloperProfile,
  DomainRecord,
  EmailOutboxItem,
  NotificationItem,
  NotificationSettings,
  OtpChallengeResponse,
  PlanYears,
  PortalDirectoryResponse,
  SafeUser,
} from '../types/domainguard';
import { getGmailAccessToken } from './gmailAuth';

// Optional backend base URL for separate frontend hosting (e.g. Firebase Hosting).
// Leave empty for same-origin hosting (AI Studio preview / combined Express server).
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

// Auth token stays strictly in JS memory (never persisted to localStorage/sessionStorage).
let memoryToken: string | null = null;
let sessionDeviceId: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

function getDeviceId(): string {
  if (!sessionDeviceId) {
    const entropy = `${navigator.userAgent}|${screen.width}x${screen.height}|${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
    let hash = 0;
    for (let i = 0; i < entropy.length; i += 1) {
      hash = (hash * 31 + entropy.charCodeAt(i)) >>> 0;
    }
    sessionDeviceId = `dg-dev-${hash.toString(16)}`;
  }
  return sessionDeviceId;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('x-device-id', getDeviceId());
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const gmailToken = getGmailAccessToken();
  if (gmailToken) {
    headers.set('x-gmail-access-token', gmailToken);
  }

  const requestUrl = resolveApiUrl(path);
  const credentials: RequestCredentials = API_BASE_URL ? 'include' : 'same-origin';

  let res: Response;
  const method = (init.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  try {
    res = await fetch(requestUrl, { ...init, headers, credentials, cache: 'no-store' });
  } catch {
    if (isIdempotent) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      try {
        res = await fetch(requestUrl, { ...init, headers, credentials, cache: 'no-store' });
      } catch {
        const err = new Error(
          'Could not reach the DomainGuard server. Please refresh the page and try again.',
        ) as Error & { status?: number };
        err.status = 0;
        throw err;
      }
    } else {
      const err = new Error(
        'Could not reach the DomainGuard server. The server may have just restarted — please refresh the page and try again.',
      ) as Error & { status?: number };
      err.status = 0;
      throw err;
    }
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(String(data.error || `Request failed (${res.status})`)) as Error & {
      status?: number;
      payload?: Record<string, unknown>;
    };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const api = {
  contact: (question: string, email: string) =>
    apiRequest<{ ok: boolean; answer: string }>('/api/contact', {
      method: 'POST',
      body: JSON.stringify({ question, email }),
    }),

  register: (payload: {
    accountType: 'developer' | 'company';
    companyName: string;
    companyLocation?: string;
    email: string;
    password: string;
  }) =>
    apiRequest<OtpChallengeResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<OtpChallengeResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyOtp: (challengeId: string, code: string) =>
    apiRequest<{ token: string; user: SafeUser; isNewDevice: boolean }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),

  resendOtp: (challengeId: string) =>
    apiRequest<OtpChallengeResponse>('/api/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeId }),
    }),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiRequest<{ user: SafeUser }>('/api/auth/me'),

  sendGmailTest: (payload: { to: string; subject: string; message: string }) =>
    apiRequest<{ ok: boolean; messageId: string; message: string }>('/api/gmail/send-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSummary: () => apiRequest<DashboardSummary>('/api/dashboard/summary'),

  getDomains: () => apiRequest<{ domains: DomainRecord[] }>('/api/domains'),

  createDomain: (payload: {
    domainName: string;
    purchaseDate: string;
    amountPaid: number;
    planYears: PlanYears;
    autoRenew?: boolean;
    notes?: string;
  }) =>
    apiRequest<{ domain: DomainRecord }>('/api/domains', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bulkCreateDomains: (
    domains: Array<{
      domainName: string;
      purchaseDate: string;
      amountPaid: number;
      planYears: PlanYears;
      autoRenew?: boolean;
      notes?: string;
    }>,
  ) =>
    apiRequest<{
      createdCount: number;
      skippedCount: number;
      errors: Array<{ index: number; domainName: string; error: string }>;
      domains: DomainRecord[];
      message?: string;
    }>('/api/domains/bulk', {
      method: 'POST',
      body: JSON.stringify({ domains }),
    }),

  updateDomain: (
    id: string,
    payload: {
      domainName: string;
      purchaseDate: string;
      amountPaid: number;
      planYears: PlanYears;
      autoRenew?: boolean;
      notes?: string;
    },
  ) =>
    apiRequest<{ domain: DomainRecord }>(`/api/domains/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  patchDomain: (
    id: string,
    payload: Partial<{
      autoRenew: boolean;
      status: 'cancelled' | 'active';
    }>,
  ) =>
    apiRequest<{ domain: DomainRecord }>(`/api/domains/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteDomain: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/domains/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getNotifications: () =>
    apiRequest<{ notifications: NotificationItem[]; emailLogs: EmailOutboxItem[] }>(
      '/api/notifications',
    ),

  setNotificationRead: (id: string, isRead: boolean) =>
    apiRequest<{ notification: NotificationItem }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH', body: JSON.stringify({ isRead }) },
    ),

  markAllNotificationsRead: () =>
    apiRequest<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  markAllNotificationsUnread: () =>
    apiRequest<{ ok: boolean }>('/api/notifications/unread-all', { method: 'POST' }),

  runExpiryScan: () =>
    apiRequest<{
      ok: boolean;
      remindersSent: number;
      domainsChecked: number;
      scanDate: string;
    }>('/api/jobs/run-expiry-scan', { method: 'POST' }),

  getActivity: () =>
    apiRequest<{
      logs: ActivityLogItem[];
      devices: Array<{ id: string; deviceLabel: string; firstSeenAt: string; lastSeenAt: string }>;
    }>('/api/activity'),

  getSettings: () => apiRequest<{ settings: NotificationSettings }>('/api/settings'),

  updateSettings: (
    payload: Partial<{
      emailEnabled: boolean;
      inAppEnabled: boolean;
    }>,
  ) =>
    apiRequest<{ settings: NotificationSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Legacy helpers retained only if needed for static portal components
  getInviteInfo: (token: string) =>
    apiRequest<{ fullName: string; email: string; companyName: string; expiresAt: string }>(
      `/api/auth/invite-info?token=${encodeURIComponent(token)}`,
    ),

  acceptInvite: (token: string, password: string) =>
    apiRequest<{ ok: boolean; email: string; message: string }>('/api/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),

  getPortalDirectory: () => apiRequest<PortalDirectoryResponse>('/api/portal/directory'),

  saveDeveloperProfile: (payload: {
    fullName: string;
    email: string;
    phone: string;
    skills: string;
    experience: string;
    portfolioUrl: string;
  }) =>
    apiRequest<{ profile: DeveloperProfile; updated: boolean }>('/api/portal/developers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateDeveloperProfile: (
    id: string,
    payload: {
      fullName: string;
      email: string;
      phone: string;
      skills: string;
      experience: string;
      portfolioUrl: string;
    },
  ) =>
    apiRequest<{ profile: DeveloperProfile }>(`/api/portal/developers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  saveCompanyProfile: (payload: {
    companyName: string;
    companyEmail: string;
    website: string;
    industry: string;
    companySize: string;
    location: string;
    description: string;
    contactName: string;
  }) =>
    apiRequest<{ profile: CompanyProfile; updated: boolean }>('/api/portal/companies', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCompanyProfile: (
    id: string,
    payload: {
      companyName: string;
      companyEmail: string;
      website: string;
      industry: string;
      companySize: string;
      location: string;
      description: string;
      contactName: string;
    },
  ) =>
    apiRequest<{ profile: CompanyProfile }>(`/api/portal/companies/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
