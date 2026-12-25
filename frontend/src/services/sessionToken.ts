// Keep following changes from other tabs while storage works. After a denial the
// last known session belongs to this document only, including a signed-out guest.
let token: string | null = null;
let memoryOnly = false;

export function readSessionToken(): string | null {
  if (!memoryOnly) {
    try {
      token = window.localStorage.getItem('token') || null;
    } catch {
      memoryOnly = true;
    }
  }
  return token;
}

export function storeSessionToken(value: string): void {
  if (!memoryOnly) {
    try {
      window.localStorage.setItem('token', value);
    } catch {
      memoryOnly = true;
      // A full store can still allow removal of a superseded session.
      if (token) eraseStoredToken();
    }
  }
  token = value;
}

function eraseStoredToken(): boolean {
  try {
    const storage = window.localStorage;
    try {
      storage.removeItem('token');
    } catch {
      // Removal can fail independently of writes. Only empty the same key.
      storage.setItem('token', '');
    }
    return !storage.getItem('token');
  } catch {
    return false;
  }
}

export function clearSessionToken(): void {
  token = null;
  // Read-only storage can still expose the old value. Mask it for this document.
  memoryOnly = !eraseStoredToken();
}
