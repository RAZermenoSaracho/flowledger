import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import * as authClient from "../services/auth.client";
import * as usersClient from "../services/users.client";
import { deviceTimeZone, setProfileTimeZone } from "../utils/dateTime";
import { syncAppBadge } from "../utils/appBadge";
import { getCurrentPushEndpoint, unsubscribeThisDevice } from "../utils/pushDevice";
import type { User } from "../types/users.types";
import { setHistoryOwner } from "../utils/recordPager";

type AuthContextValue = {
  user: User | null;
  /** True until the boot-time silent `/auth/refresh` attempt has settled; protected routes should wait for this before deciding to redirect to login. */
  isInitializing: boolean;
  /** True while the session couldn't be checked because the API was unreachable or failing; restoring retries automatically until it gets an answer. */
  isSessionUnavailable: boolean;
  setUser: (user: User | null) => void;
  login: (email: string, password: string, keepLoggedIn: boolean) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  /** Rejects when sign-out fails, leaving the user and token intact so the caller can show the error and retry. */
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const SESSION_RETRY_MS = 5000;

/** React context provider holding the authenticated user and login/register/logout actions; restores a session from the httpOnly refresh cookie on mount. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // Set during render, so pages mounted by this same render already see whose history entries to trust.
  setHistoryOwner(user?.id);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isSessionUnavailable, setIsSessionUnavailable] = useState(false);
  const queryClient = useQueryClient();
  const initializedZoneFor = useRef<string | null>(null);

  // Layout effect so the zone is set before paint and children never format with the previous user's zone.
  useLayoutEffect(() => {
    setProfileTimeZone(user?.timeZone);
  }, [user?.timeZone]);

  useEffect(() => {
    if (!user || user.timeZone || initializedZoneFor.current === user.id) return;
    initializedZoneFor.current = user.id;
    usersClient
      .initDefaultTimeZone(deviceTimeZone())
      .then((response) => setUser((current) => (current?.id === user.id ? response.user : current)))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function restoreSession() {
      authClient
        .refreshSession()
        .then((session) => {
          if (cancelled) return;
          if (session) {
            authClient.setToken(session.token);
            setUser(session.user);
          }
          setIsSessionUnavailable(false);
        })
        .catch(() => {
          if (cancelled) return;
          setIsSessionUnavailable(true);
          retryTimer = setTimeout(restoreSession, SESSION_RETRY_MS);
        })
        .finally(() => {
          if (!cancelled) setIsInitializing(false);
        });
    }

    authClient.clearLegacyStoredToken();
    restoreSession();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    // Fires when a mid-session silent refresh is exhausted (not the
    // boot-time attempt above) — clear the cache and sign the user out so
    // `ProtectedRoute` redirects to login instead of leaving a stale-but-
    // truthy session on screen with no data behind it.
    authClient.onSessionExpired(() => {
      queryClient.clear();
      setUser(null);
    });
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isInitializing,
      isSessionUnavailable,
      setUser,
      login: async (email, password, keepLoggedIn) => {
        const response = await authClient.login(email, password, keepLoggedIn);
        authClient.setToken(response.token);
        queryClient.clear();
        setUser(response.user);
      },
      register: async (name, email, password) => {
        const response = await authClient.register(name, email, password);
        authClient.setToken(response.token);
        queryClient.clear();
        setUser(response.user);
      },
      logout: async () => {
        const pushEndpoint = await getCurrentPushEndpoint();
        await authClient.logout(pushEndpoint);
        void unsubscribeThisDevice().catch(() => {});
        void syncAppBadge(0);
        queryClient.clear();
        setUser(null);
      }
    }),
    [user, isInitializing, isSessionUnavailable, queryClient]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Reads the current `AuthProvider` context; throws if used outside it. */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
