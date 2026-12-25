import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, authSession as authApi, setUnauthorizedHandler } from '../services/http';
import { clearSessionToken, readSessionToken, storeSessionToken } from '../services/sessionToken';
import { toast } from '../components/ui/ToastStore';
import type { User } from '../types';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Applies a profile change: the new email, and the new token when the password changed. */
  updateSession: (user: User, token?: string) => void;
  isLoading: boolean;
  /** Why the stored token could not be checked (rate limit, server or network error); the token is kept. */
  sessionError: Error | null;
  /** Checks the stored token again after a `sessionError`. */
  retrySession: () => void;
}

function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState(readSessionToken);
  const [isLoading, setIsLoading] = useState(!!token);
  const [sessionError, setSessionError] = useState<Error | null>(null);

  const resetSession = useCallback(() => {
    setToken(null);
    setUser(null);
    setSessionError(null);
  }, []);

  const logout = useCallback(() => {
    clearSessionToken(token);
    resetSession();
  }, [resetSession, token]);

  // Any API call rejected with a 401 ends the session, so ProtectedRoute redirects to /login.
  useEffect(() => {
    setUnauthorizedHandler(resetSession);
    return () => setUnauthorizedHandler(null);
  }, [resetSession]);

  // Only the token found at mount needs validating: login() already returns the user.
  const validateStoredToken = useCallback(() => {
    authApi
      .me()
      .then(setUser)
      .catch((error: Error) => {
        // A 401 has already ended the session through the unauthorized handler. Any other
        // failure (rate limit, server down, no network) says nothing about the token: ending
        // the session would send the admin to a sign-in that the same failure refuses.
        if (!isUnauthorizedError(error)) setSessionError(error);
      })
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    if (readSessionToken()) validateStoredToken();
  }, [validateStoredToken]);

  const retrySession = useCallback(() => {
    // Another tab may have signed out in the meantime: there is nothing left to check.
    if (!readSessionToken()) {
      logout();
      return;
    }
    setSessionError(null);
    setIsLoading(true);
    validateStoredToken();
  }, [logout, validateStoredToken]);

  const storeToken = useCallback(
    (newToken: string) => {
      storeSessionToken(newToken, token);
      setToken(newToken);
    },
    [token],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await authApi.login(email, password);
      // Drop pre-login alerts (such as an expired-session toast shown on /login) before entering /admin.
      toast.clear();
      storeToken(data.token);
      setUser(data.user);
    },
    [storeToken],
  );

  // A password change revokes the previous token: keeping the new one keeps the admin logged in.
  const updateSession = useCallback(
    (updatedUser: User, newToken?: string) => {
      if (newToken) storeToken(newToken);
      setUser(updatedUser);
    },
    [storeToken],
  );

  const value = useMemo(
    () => ({ user, token, login, logout, updateSession, isLoading, sessionError, retrySession }),
    [user, token, login, logout, updateSession, isLoading, sessionError, retrySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
