import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, loadSession, saveSession } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const session = await loadSession();
      if (!session?.accessToken) {
        if (!cancelled) setReady(true);
        return;
      }
      try {
        // Revalidate rather than trusting the stored copy — wallet balance and
        // loyalty points change server-side between launches.
        const { user: fresh } = await api.get("/auth/me");
        if (!cancelled) setUser(fresh);
      } catch (err) {
        // The app opens on the login screen when signed out, so only a
        // rejected session signs the customer out. No signal or a server
        // hiccup keeps them in with the copy saved last time.
        if (err?.status === 401 || err?.status === 403) await saveSession(null);
        else if (!cancelled && session.user) setUser(session.user);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const requestOtp = useCallback(async (phone) => {
    const data = await api.post("/auth/otp/request", { phone });
    // devCode is only present outside production; the login screen shows it so
    // the app is testable without an SMS provider wired up.
    return data;
  }, []);

  const verifyOtp = useCallback(async (phone, code, name, referralCode, email) => {
    const data = await api.post("/auth/otp/verify", {
      phone,
      code,
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(referralCode ? { referralCode } : {}),
    });
    await saveSession({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    });
    setUser(data.user);
    return data;
  }, []);

  useEffect(() => {
    if (!user) return;
    loadSession().then((session) => {
      if (session?.accessToken) saveSession({ ...session, user });
    });
  }, [user]);

  const signOut = useCallback(async () => {
    await saveSession(null);
    setUser(null);
  }, []);

  // Called after anything that changes wallet, points or addresses.
  const refreshUser = useCallback(async () => {
    try {
      const { user: fresh } = await api.get("/auth/me");
      setUser(fresh);
      return fresh;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo(
    () => ({ user, ready, signedIn: Boolean(user), requestOtp, verifyOtp, signOut, refreshUser, setUser }),
    [user, ready, requestOtp, verifyOtp, signOut, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
  return context;
}
