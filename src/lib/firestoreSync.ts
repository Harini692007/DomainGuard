import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type {
  DomainRecord,
  NotificationItem,
  NotificationSettings,
  SafeUser,
} from '../types/domainguard';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

// Blueprint-synchronized constants (verbatim from firebase-blueprint.json)
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const DOMAIN_REGEX = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const MAX_ID_LEN = 128;
const MAX_COMPANY_LEN = 120;
const MAX_EMAIL_LEN = 254;
const MAX_DOMAIN_LEN = 253;
const MAX_NOTES_LEN = 500;
const MAX_TITLE_LEN = 160;
const MAX_MESSAGE_LEN = 1000;

const READ_PAGE_SIZE = 250;
const WRITE_BATCH_SIZE = 400;

type BatchOp =
  | { type: 'set'; docId: string; digest: string; data: Record<string, unknown> }
  | { type: 'update'; docId: string; digest: string; data: Record<string, unknown> }
  | { type: 'delete'; docId: string };

interface UserSyncCache {
  profileEnsured: boolean;
  profileDigest: string | null;
  settingsDigest: string | null;
  domainsHydrated: boolean;
  domains: Map<string, { digest: string; status: string }>;
  notificationsHydrated: boolean;
  notifications: Map<string, { digest: string }>;
}

const sessionSyncCache = new Map<string, UserSyncCache>();

function getOrCreateCache(uid: string): UserSyncCache {
  let cache = sessionSyncCache.get(uid);
  if (!cache) {
    cache = {
      profileEnsured: false,
      profileDigest: null,
      settingsDigest: null,
      domainsHydrated: false,
      domains: new Map(),
      notificationsHydrated: false,
      notifications: new Map(),
    };
    sessionSyncCache.set(uid, cache);
  }
  return cache;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, MAX_ID_LEN);
  return cleaned && ID_REGEX.test(cleaned) ? cleaned : 'item';
}

function clampString(raw: string, maxLen: number): string {
  return raw.trim().slice(0, maxLen);
}

function getVerifiedUid(): string | null {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) return null;
  if (!ID_REGEX.test(current.uid) || current.uid.length > MAX_ID_LEN) return null;
  return current.uid;
}

function domainDigest(data: {
  domainName: string;
  purchaseDate: string;
  amountPaid: number;
  planYears: number;
  expiryDate: string;
  autoRenew: boolean;
  status: string;
  notes: string;
}): string {
  return JSON.stringify([
    data.domainName,
    data.purchaseDate,
    data.amountPaid,
    data.planYears,
    data.expiryDate,
    data.autoRenew,
    data.status,
    data.notes,
  ]);
}

function notificationDigest(isRead: boolean): string {
  return isRead ? '1' : '0';
}

async function fetchAllOwnedDocs(
  uid: string,
  subcollection: 'domains' | 'notifications',
): Promise<Map<string, Record<string, unknown>>> {
  const collectionPath = `users/${uid}/${subcollection}`;
  const result = new Map<string, Record<string, unknown>>();
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  const colRef = collection(db, 'users', uid, subcollection);

  while (true) {
    let snap: QuerySnapshot<DocumentData>;
    try {
      const q = cursor
        ? query(
            colRef,
            where('userId', '==', uid),
            orderBy(documentId()),
            startAfter(cursor),
            limit(READ_PAGE_SIZE),
          )
        : query(
            colRef,
            where('userId', '==', uid),
            orderBy(documentId()),
            limit(READ_PAGE_SIZE),
          );
      snap = await getDocs(q);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, collectionPath);
    }

    for (const d of snap.docs) {
      result.set(d.id, d.data());
    }

    if (snap.docs.length < READ_PAGE_SIZE) {
      break;
    }
    cursor = snap.docs[snap.docs.length - 1];
  }

  return result;
}

async function commitBatchedOps(
  uid: string,
  subcollection: 'domains' | 'notifications',
  ops: BatchOp[],
  onBatchCommitted: (chunk: BatchOp[]) => void,
): Promise<void> {
  if (ops.length === 0) return;
  const collectionPath = `users/${uid}/${subcollection}`;

  for (let i = 0; i < ops.length; i += WRITE_BATCH_SIZE) {
    const chunk = ops.slice(i, i + WRITE_BATCH_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const docRef = doc(db, 'users', uid, subcollection, op.docId);
      if (op.type === 'set') {
        batch.set(docRef, op.data);
      } else if (op.type === 'update') {
        batch.update(docRef, op.data);
      } else {
        batch.delete(docRef);
      }
    }

    try {
      await batch.commit();
      onBatchCommitted(chunk);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, collectionPath);
    }
  }
}

async function ensureUserProfile(uid: string, user: SafeUser, cache: UserSyncCache): Promise<void> {
  const companyName = clampString(user.companyName || 'DomainGuard Workspace', MAX_COMPANY_LEN) || 'DomainGuard Workspace';
  const companyLocation = clampString(user.companyLocation || '', MAX_COMPANY_LEN);
  const fullName = clampString(user.fullName || companyName, MAX_COMPANY_LEN) || companyName;
  const accountType = user.accountType === 'company' ? 'company' : 'developer';
  const nextDigest = JSON.stringify([accountType, companyName, companyLocation, fullName]);

  if (cache.profileEnsured && cache.profileDigest === nextDigest) {
    return;
  }

  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const rawEmail = clampString(auth.currentUser?.email || user.email || '', MAX_EMAIL_LEN);
  const email = EMAIL_REGEX.test(rawEmail) ? rawEmail : 'user@domainguard.local';

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        id: uid,
        accountType,
        companyName,
        companyLocation,
        fullName,
        email,
        role: 'developer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.profileEnsured = true;
      cache.profileDigest = nextDigest;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const prev = existingSnap.data();
  if (
    prev.companyName !== companyName ||
    prev.companyLocation !== companyLocation ||
    prev.fullName !== fullName ||
    prev.accountType !== accountType
  ) {
    try {
      await updateDoc(ref, {
        accountType,
        companyName,
        companyLocation,
        fullName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  cache.profileEnsured = true;
  cache.profileDigest = nextDigest;
}

async function syncSettings(
  uid: string,
  settings: NotificationSettings | null,
  cache: UserSyncCache,
): Promise<void> {
  if (!settings) return;
  const emailEnabled = Boolean(settings.emailEnabled);
  const inAppEnabled = Boolean(settings.inAppEnabled);
  const nextDigest = `${emailEnabled ? 1 : 0}:${inAppEnabled ? 1 : 0}`;

  if (cache.settingsDigest === nextDigest) {
    return;
  }

  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        userId: uid,
        emailEnabled,
        inAppEnabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      cache.settingsDigest = nextDigest;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const prev = snap.data();
  if (prev.emailEnabled !== emailEnabled || prev.inAppEnabled !== inAppEnabled) {
    try {
      await updateDoc(ref, {
        emailEnabled,
        inAppEnabled,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  cache.settingsDigest = nextDigest;
}

async function syncDomains(
  uid: string,
  domains: DomainRecord[],
  cache: UserSyncCache,
): Promise<void> {
  if (!cache.domainsHydrated) {
    const existingById = await fetchAllOwnedDocs(uid, 'domains');
    cache.domains.clear();
    for (const [docId, prev] of existingById.entries()) {
      cache.domains.set(docId, {
        digest: domainDigest({
          domainName: String(prev.domainName || ''),
          purchaseDate: String(prev.purchaseDate || ''),
          amountPaid: Number(prev.amountPaid) || 0,
          planYears: Number(prev.planYears) || 1,
          expiryDate: String(prev.expiryDate || ''),
          autoRenew: Boolean(prev.autoRenew),
          status: String(prev.status || 'active'),
          notes: String(prev.notes || ''),
        }),
        status: String(prev.status || 'active'),
      });
    }
    cache.domainsHydrated = true;
  }

  const ops: BatchOp[] = [];
  const activeIds = new Set<string>();
  const statusById = new Map<string, string>();

  for (const domain of domains) {
    const domainId = sanitizeId(domain.id);
    const domainName = clampString(domain.domainName.toLowerCase(), MAX_DOMAIN_LEN);
    if (!DOMAIN_REGEX.test(domainName)) continue;
    if (!ISO_DATE_REGEX.test(domain.purchaseDate) || !ISO_DATE_REGEX.test(domain.expiryDate)) continue;
    if (![1, 2, 3, 5].includes(domain.planYears)) continue;

    activeIds.add(domainId);
    const amountPaid = Math.min(Math.max(Number(domain.amountPaid) || 0, 0), 100000000);
    const notes = clampString(domain.notes || '', MAX_NOTES_LEN);
    const autoRenew = Boolean(domain.autoRenew);
    const digest = domainDigest({
      domainName,
      purchaseDate: domain.purchaseDate,
      amountPaid,
      planYears: domain.planYears,
      expiryDate: domain.expiryDate,
      autoRenew,
      status: domain.status,
      notes,
    });
    statusById.set(domainId, domain.status);

    const prev = cache.domains.get(domainId);
    if (!prev) {
      ops.push({
        type: 'set',
        docId: domainId,
        digest,
        data: {
          id: domainId,
          userId: uid,
          domainName,
          purchaseDate: domain.purchaseDate,
          amountPaid,
          planYears: domain.planYears,
          expiryDate: domain.expiryDate,
          autoRenew,
          status: domain.status,
          notes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      continue;
    }

    if (prev.digest === digest) continue;

    if (prev.status === 'cancelled') {
      ops.push({
        type: 'update',
        docId: domainId,
        digest,
        data: {
          autoRenew,
          status: domain.status,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        type: 'update',
        docId: domainId,
        digest,
        data: {
          domainName,
          purchaseDate: domain.purchaseDate,
          amountPaid,
          planYears: domain.planYears,
          expiryDate: domain.expiryDate,
          autoRenew,
          status: domain.status,
          notes,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  for (const staleId of cache.domains.keys()) {
    if (!activeIds.has(staleId)) {
      ops.push({ type: 'delete', docId: staleId });
    }
  }

  await commitBatchedOps(uid, 'domains', ops, (chunk) => {
    for (const op of chunk) {
      if (op.type === 'delete') {
        cache.domains.delete(op.docId);
      } else {
        cache.domains.set(op.docId, {
          digest: op.digest,
          status: statusById.get(op.docId) || 'active',
        });
      }
    }
  });
}

async function syncNotifications(
  uid: string,
  notifications: NotificationItem[],
  cache: UserSyncCache,
): Promise<void> {
  if (!cache.notificationsHydrated) {
    const existingById = await fetchAllOwnedDocs(uid, 'notifications');
    cache.notifications.clear();
    for (const [docId, prev] of existingById.entries()) {
      cache.notifications.set(docId, {
        digest: notificationDigest(Boolean(prev.isRead)),
      });
    }
    cache.notificationsHydrated = true;
  }

  const ops: BatchOp[] = [];

  for (const item of notifications) {
    const notifId = sanitizeId(item.id);
    const title = clampString(item.title || 'Notification', MAX_TITLE_LEN) || 'Notification';
    const message = clampString(item.message || 'Update', MAX_MESSAGE_LEN) || 'Update';
    const domainId = item.domainId ? sanitizeId(item.domainId) : null;
    const domainName = item.domainName ? clampString(item.domainName, MAX_DOMAIN_LEN) : null;
    const reminderDays =
      item.reminderDays !== null && [30, 7, 1, 0].includes(item.reminderDays)
        ? item.reminderDays
        : null;
    const isRead = Boolean(item.isRead);
    const digest = notificationDigest(isRead);

    const prev = cache.notifications.get(notifId);
    if (!prev) {
      ops.push({
        type: 'set',
        docId: notifId,
        digest,
        data: {
          id: notifId,
          userId: uid,
          domainId,
          domainName,
          type: item.type,
          title,
          message,
          reminderDays,
          channel: item.channel,
          isRead,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      continue;
    }

    if (prev.digest !== digest) {
      ops.push({
        type: 'update',
        docId: notifId,
        digest,
        data: {
          isRead,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  await commitBatchedOps(uid, 'notifications', ops, (chunk) => {
    for (const op of chunk) {
      if (op.type !== 'delete') {
        cache.notifications.set(op.docId, { digest: op.digest });
      }
    }
  });
}

export async function syncWorkspaceToFirestore(payload: {
  user: SafeUser;
  domains: DomainRecord[];
  notifications: NotificationItem[];
  settings: NotificationSettings | null;
}): Promise<boolean> {
  const uid = getVerifiedUid();
  if (!uid) return false;

  const cache = getOrCreateCache(uid);
  await ensureUserProfile(uid, payload.user, cache);
  await Promise.all([
    syncSettings(uid, payload.settings, cache),
    syncDomains(uid, payload.domains, cache),
    syncNotifications(uid, payload.notifications, cache),
  ]);
  return true;
}
