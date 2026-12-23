import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setUnauthorizedHandler, ApiError } from '@/modules/core/api';
import { readJson, removeKeys, writeJson } from '@/modules/core/storage';

import { fetchMe, login, logout } from './api';
import { clearToken, getToken, setToken } from './token';
import type { User } from './types';

type Status = 'loading' | 'signedOut' | 'signedIn';

type AuthValue = {
  status: Status;
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const USER_KEY = 'fe_user';
/** Everything the app keeps on the device for the signed-in pilot; cleared on sign-out. */
export const USER_DATA_KEYS = [USER_KEY, 'fe_logbook_cache', 'fe_logbook_synced_at', 'fe_logbook_queue', 'fe_aircraft_cache', 'fe_school_aircraft_cache', 'fe_endorsements_cache', 'fe_endorsements_synced_at', 'fe_endorsements_given_cache', 'fe_endorsements_given_synced_at', 'fe_endorsements_requests_cache', 'fe_endorsements_requests_synced_at', 'fe_endorsement_cert', 'fe_totals_cache'];

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);

  const saveUser = useCallback(async (u: User) => {
    setUser(u);
    await writeJson(USER_KEY, u);
  }, []);

  const forget = useCallback(async () => {
    await clearToken();
    await removeKeys(USER_DATA_KEYS);
    setUser(null);
    setStatus('signedOut');
  }, []);

  // On start: a saved token means signed in. Offline, the last known profile is used.
  useEffect(() => {
    (async () => {
      const token = await getToken();
      if (!token) {
        setStatus('signedOut');
        return;
      }
      const cached = await readJson<User | null>(USER_KEY, null);
      try {
        await saveUser(await fetchMe());
        setStatus('signedIn');
      } catch (e) {
        if (e instanceof ApiError && e.isOffline && cached) {
          setUser(cached);
          setStatus('signedIn');
        } else if (e instanceof ApiError && e.status === 401) {
          await forget();
        } else if (cached) {
          setUser(cached);
          setStatus('signedIn');
        } else {
          setStatus('signedOut');
        }
      }
    })();
  }, [forget, saveUser]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void forget();
    });
    return () => setUnauthorizedHandler(null);
  }, [forget]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await login(email, password);
      await setToken(res.token);
      // /auth/me carries the full profile (map access, plan); fall back to the login answer.
      try {
        await saveUser(await fetchMe());
      } catch {
        await saveUser(res.user);
      }
      setStatus('signedIn');
    },
    [saveUser],
  );

  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch {
      // signing out on the phone works even if the server can't be reached
    }
    await forget();
  }, [forget]);

  const refreshUser = useCallback(async () => {
    try {
      await saveUser(await fetchMe());
    } catch {
      // keep the last known profile
    }
  }, [saveUser]);

  const value = useMemo(() => ({ status, user, signIn, signOut, refreshUser }), [status, user, signIn, signOut, refreshUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
