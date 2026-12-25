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

export function storeSessionToken(value: string, previous = token): void {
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

function eraseStoredToken(expected: string | null): boolean {
  try {
    const storage = window.localStorage;
    // This document may be using memory while another tab has signed in.
    // Web Storage has no atomic compare-and-remove. Check before each mutation.
    if (storage.getItem('token') !== expected) return false;
    if (expected === null) return true;
    try {
      storage.removeItem('token');
    } catch {
      if (storage.getItem('token') !== expected) return false;
      storage.setItem('token', '');
    }
    return !storage.getItem('token');
  } catch {
    return false;
  }
}

export function clearSessionToken(expected: string | null): void {
  token = null;
  // Neither a stale value nor another tab's session belongs in guest requests.
  memoryOnly = !eraseStoredToken(expected);
}
