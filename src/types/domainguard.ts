export type AccountType = 'developer' | 'company';
export type UserRole = 'admin' | 'developer';
export type ThemeMode = 'light' | 'dark';
export type PlanYears = 1 | 2 | 3 | 5;

export interface SafeUser {
  id: string;
  accountType: AccountType;
  companyId: string;
  companyName: string;
  companyLocation: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export type DomainStatus = 'active' | 'expiring_soon' | 'critical' | 'expired' | 'cancelled';

export interface DomainRecord {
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
  daysRemaining: number;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType =
  | 'registration'
  | 'deadline_reminder'
  | 'expiry'
  | 'new_device'
  | 'security';

export type NotificationChannel = 'in_app' | 'email' | 'both';

export interface NotificationItem {
  id: string;
  userId: string;
  domainId: string | null;
  domainName: string | null;
  type: NotificationType;
  title: string;
  message: string;
  reminderDays: number | null;
  channel: NotificationChannel;
  isRead: boolean;
  createdAt: string;
}

export interface EmailOutboxItem {
  id: string;
  userId: string;
  toEmail: string;
  toName: string;
  subject: string;
  body: string;
  category: NotificationType | 'otp';
  sentAt: string;
}

export interface ActivityLogItem {
  id: string;
  userId: string;
  actorName: string;
  action: string;
  details: string;
  deviceLabel: string;
  ipAddress: string;
  createdAt: string;
}

export interface NotificationSettings {
  userId: string;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  updatedAt: string;
}

export interface DashboardSummary {
  totalDomains: number;
  activeHealthy: number;
  expiring30Days: number;
  expiring7Days: number;
  expiredCount: number;
  autoRenewOff: number;
  unreadNotifications: number;
  totalSpendInr: number;
}

// Never contains the OTP value — only safe challenge metadata.
export interface OtpChallengeResponse {
  challengeId: string;
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
  maxAttempts: number;
  attemptsUsed: number;
  isNewDevice: boolean;
  deviceLabel: string;
  message: string;
  pendingSignupVerification?: boolean;
}

export type PortalRole = 'developer' | 'company';

export interface DeveloperProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  skills: string;
  experience: string;
  portfolioUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyProfile {
  id: string;
  companyName: string;
  companyEmail: string;
  website: string;
  industry: string;
  companySize: string;
  location: string;
  description: string;
  contactName: string;
  createdAt: string;
  updatedAt: string;
}

export interface PortalDirectoryResponse {
  developers: DeveloperProfile[];
  companies: CompanyProfile[];
  counts: {
    developers: number;
    companies: number;
  };
}
