// Keep following changes from other tabs while storage works. After a denial the
// last known session belongs to this document only, including a signed-out guest.
let token: string | null = null;
let memoryOnly = false;
// Document-local only. A local token rotation keeps the session. A new login
// (even as the same user), sign-out or observed external replacement ends it.
export let sessionGeneration = 0;

export function readSessionToken(): string | null {
  if (!memoryOnly) {
    try {
      const stored = window.localStorage.getItem('token') || null;
      if (stored !== token) sessionGeneration++;
      token = stored;
    } catch {
      memoryOnly = true;
    }
  }
  return token;
}

export function storeSessionToken(value: string, previous = token, newSession?: boolean): void {
  if (newSession) sessionGeneration++;
  if (!memoryOnly) {
    try {
      window.localStorage.setItem('token', value);
    } catch {
      memoryOnly = true;
      // A full store can still allow removal of a superseded session.
      if (previous) eraseStoredToken(previous);
    }
  }
  token = value;
}

function isAbsent(value: string | null): boolean {
  return value === null || value === '';
}

function eraseStoredToken(expected: string | null): boolean {
  try {
    const storage = window.localStorage;
    // Another tab may already have signed out. Keep persistence for the next login.
    const stored = storage.getItem('token');
    if (isAbsent(stored)) return true;
    // Web Storage has no atomic compare-and-remove. Check before each mutation.
    if (stored !== expected) return false;
    try {
      storage.removeItem('token');
    } catch {
      const remaining = storage.getItem('token');
      if (isAbsent(remaining)) return true;
      if (remaining !== expected) return false;
      storage.setItem('token', '');
    }
    return isAbsent(storage.getItem('token'));
  } catch {
    return false;
  }
}

export function clearSessionToken(expected: string | null): void {
  sessionGeneration++;
  token = null;
  // Neither a stale value nor another tab's session belongs in guest requests.
  memoryOnly = !eraseStoredToken(expected);
}
