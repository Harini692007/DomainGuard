import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

// Minimal scope required to send DomainGuard OTP, alert, and invite emails via Gmail API.
export const SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

function createGmailProvider(): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    p.addScope(scope);
  }
  p.setCustomParameters({
    prompt: 'consent select_account',
  });
  return p;
}

// Strict in-memory token cache (never stored in localStorage or sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;
const listeners = new Set<(user: User | null, token: string | null) => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener(cachedUser, cachedAccessToken);
  }
}

export function subscribeGmailAuth(
  listener: (user: User | null, token: string | null) => void,
): () => void {
  listeners.add(listener);
  listener(cachedUser, cachedAccessToken);
  return () => {
    listeners.delete(listener);
  };
}

export const initGmailAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        cachedUser = user;
        notifyListeners();
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedUser = null;
        notifyListeners();
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      cachedUser = null;
      notifyListeners();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignInForGmail = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, createGmailProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail access permission. Please try again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    notifyListeners();
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const raw = err as { code?: string; message?: string };
    if (raw?.code === 'auth/popup-blocked') {
      throw new Error('Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
    }
    if (raw?.code === 'auth/popup-closed-by-user' || raw?.code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was closed before finishing. Please try again.');
    }
    if (raw?.code === 'auth/network-request-failed' || /failed to fetch/i.test(String(raw?.message || ''))) {
      throw new Error('Could not reach Google Sign-In. Please check your connection, allow pop-ups, and try again.');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
};

export const getGmailAccessToken = (): string | null => cachedAccessToken;

export const getGmailUser = (): User | null => cachedUser;

export const clearExpiredGmailToken = (): void => {
  cachedAccessToken = null;
  notifyListeners();
};

export const disconnectGmail = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
  cachedUser = null;
  notifyListeners();
};
