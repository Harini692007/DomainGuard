import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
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

async function ensureUserProfile(uid: string, user: SafeUser): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const companyName = clampString(user.companyName || 'DomainGuard Workspace', MAX_COMPANY_LEN) || 'DomainGuard Workspace';
  const companyLocation = clampString(user.companyLocation || '', MAX_COMPANY_LEN);
  const fullName = clampString(user.fullName || companyName, MAX_COMPANY_LEN) || companyName;
  const accountType = user.accountType === 'company' ? 'company' : 'developer';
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
}

async function syncSettings(uid: string, settings: NotificationSettings | null): Promise<void> {
  if (!settings) return;
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const emailEnabled = Boolean(settings.emailEnabled);
  const inAppEnabled = Boolean(settings.inAppEnabled);

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        userId: uid,
        emailEnabled,
        inAppEnabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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
}

async function syncDomains(uid: string, domains: DomainRecord[]): Promise<void> {
  const collectionPath = `users/${uid}/domains`;
  let existingSnap;
  try {
    const q = query(
      collection(db, 'users', uid, 'domains'),
      where('userId', '==', uid),
      limit(100),
    );
    existingSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }

  const existingById = new Map<string, Record<string, unknown>>();
  for (const d of existingSnap.docs) {
    existingById.set(d.id, d.data());
  }

  const activeIds = new Set<string>();
  for (const domain of domains.slice(0, 100)) {
    const domainId = sanitizeId(domain.id);
    const domainName = clampString(domain.domainName.toLowerCase(), MAX_DOMAIN_LEN);
    if (!DOMAIN_REGEX.test(domainName)) continue;
    if (!ISO_DATE_REGEX.test(domain.purchaseDate) || !ISO_DATE_REGEX.test(domain.expiryDate)) continue;
    if (![1, 2, 3, 5].includes(domain.planYears)) continue;

    activeIds.add(domainId);
    const amountPaid = Math.min(Math.max(Number(domain.amountPaid) || 0, 0), 100000000);
    const notes = clampString(domain.notes || '', MAX_NOTES_LEN);
    const docPath = `${collectionPath}/${domainId}`;
    const docRef = doc(db, 'users', uid, 'domains', domainId);
    const prev = existingById.get(domainId);

    if (!prev) {
      try {
        await setDoc(docRef, {
          id: domainId,
          userId: uid,
          domainName,
          purchaseDate: domain.purchaseDate,
          amountPaid,
          planYears: domain.planYears,
          expiryDate: domain.expiryDate,
          autoRenew: Boolean(domain.autoRenew),
          status: domain.status,
          notes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
      continue;
    }

    const changed =
      prev.domainName !== domainName ||
      prev.purchaseDate !== domain.purchaseDate ||
      prev.amountPaid !== amountPaid ||
      prev.planYears !== domain.planYears ||
      prev.expiryDate !== domain.expiryDate ||
      prev.autoRenew !== Boolean(domain.autoRenew) ||
      prev.status !== domain.status ||
      prev.notes !== notes;

    if (!changed) continue;

    try {
      if (prev.status === 'cancelled') {
        if (prev.autoRenew !== Boolean(domain.autoRenew) || prev.status !== domain.status) {
          await updateDoc(docRef, {
            autoRenew: Boolean(domain.autoRenew),
            status: domain.status,
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await updateDoc(docRef, {
          domainName,
          purchaseDate: domain.purchaseDate,
          amountPaid,
          planYears: domain.planYears,
          expiryDate: domain.expiryDate,
          autoRenew: Boolean(domain.autoRenew),
          status: domain.status,
          notes,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  for (const staleId of existingById.keys()) {
    if (!activeIds.has(staleId)) {
      const docPath = `${collectionPath}/${staleId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'domains', staleId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, docPath);
      }
    }
  }
}

async function syncNotifications(uid: string, notifications: NotificationItem[]): Promise<void> {
  const collectionPath = `users/${uid}/notifications`;
  let existingSnap;
  try {
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      where('userId', '==', uid),
      limit(100),
    );
    existingSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }

  const existingById = new Map<string, Record<string, unknown>>();
  for (const n of existingSnap.docs) {
    existingById.set(n.id, n.data());
  }

  for (const item of notifications.slice(0, 100)) {
    const notifId = sanitizeId(item.id);
    const title = clampString(item.title || 'Notification', MAX_TITLE_LEN) || 'Notification';
    const message = clampString(item.message || 'Update', MAX_MESSAGE_LEN) || 'Update';
    const domainId = item.domainId ? sanitizeId(item.domainId) : null;
    const domainName = item.domainName ? clampString(item.domainName, MAX_DOMAIN_LEN) : null;
    const reminderDays =
      item.reminderDays !== null && [30, 7, 1, 0].includes(item.reminderDays)
        ? item.reminderDays
        : null;

    const docPath = `${collectionPath}/${notifId}`;
    const docRef = doc(db, 'users', uid, 'notifications', notifId);
    const prev = existingById.get(notifId);

    if (!prev) {
      try {
        await setDoc(docRef, {
          id: notifId,
          userId: uid,
          domainId,
          domainName,
          type: item.type,
          title,
          message,
          reminderDays,
          channel: item.channel,
          isRead: Boolean(item.isRead),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
      continue;
    }

    if (prev.isRead !== Boolean(item.isRead)) {
      try {
        await updateDoc(docRef, {
          isRead: Boolean(item.isRead),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, docPath);
      }
    }
  }
}

export async function syncWorkspaceToFirestore(payload: {
  user: SafeUser;
  domains: DomainRecord[];
  notifications: NotificationItem[];
  settings: NotificationSettings | null;
}): Promise<boolean> {
  const uid = getVerifiedUid();
  if (!uid) return false;

  await ensureUserProfile(uid, payload.user);
  await Promise.all([
    syncSettings(uid, payload.settings),
    syncDomains(uid, payload.domains),
    syncNotifications(uid, payload.notifications),
  ]);
  return true;
}
