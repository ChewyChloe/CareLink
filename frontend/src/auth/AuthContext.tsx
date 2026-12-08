import { clearApiCache } from '../lib/useApi';
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { liffService, LiffInitResult } from '../lib/liff/liff';
import { rememberInvitationToken } from '../lib/invitation-token';

export interface UserGrant {
  id: string;
  role: string;
  scopes: string[];
  childId: string;
  childAlias?: string;
}

export interface UserProfile {
  id: string;
  status: string;
  /** True until this person has agreed to the terms and privacy notice now in force. */
  needsAgreement?: boolean;
  oaFriendshipStatus?: string | null;
  createdAt: string;
  grants: UserGrant[];
}

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  error: string | null;
  liffStatus: LiffInitResult | null;
  login: () => void;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Why a computer-browser login came back without signing in (?login_error=…), removed from the address. */
const LOGIN_ERRORS: Record<string, string> = {
  web_login_off: '電腦登入還沒設定好，請先用手機 LINE 打開 CareLink。',
  web_login_expired: '登入等太久了，請再按一次「以 LINE 登入」。',
  web_login_failed: 'LINE 登入沒有成功，請再試一次。',
};
function takeLoginError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('login_error');
  if (!code) return null;
  url.searchParams.delete('login_error');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  return LOGIN_ERRORS[code] || LOGIN_ERRORS.web_login_failed;
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [liffStatus, setLiffStatus] = useState<LiffInitResult | null>(null);

  const fetchMe = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/me', {
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data);
        return true;
      }
      setUser(null);
      if (res.status !== 401) setError(`登入資料載入失敗 (${res.status})`);
      return false;
    } catch {
      setUser(null); setError('登入資料載入失敗，請重試');
      return false;
    }
  };

  const exchangeIdTokenForSession = async (idToken: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/line-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ idToken }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Session creation failed: HTTP ${res.status}`);
      }

      // Session cookie is now set by server; fetch /api/me
      return await fetchMe();
    } catch (err: any) {
      setError(err.message || 'Failed to exchange token with backend');
      return false;
    }
  };

  useEffect(() => {
    let isMounted = true;

    const bootstrapAuth = async () => {
      // Preserve invite intent before LIFF consumes its callback parameters.
      rememberInvitationToken(window.location.search, sessionStorage);
      setLoading(true);
      setError(null);
      const loginError = takeLoginError();

      // Let LIFF consume its callback URL before mounting any router.
      const status = await liffService.init();
      if (!isMounted) return;
      setLiffStatus(status);

      const hasActiveSession = await fetchMe();
      if (!isMounted) return;

      if (status.isReady && status.isLoggedIn && !hasActiveSession) {
        // Retrieve ID token in-memory and establish CareLink session
        const idToken = liffService.getIDToken();
        if (idToken) {
          await exchangeIdTokenForSession(idToken);
        }
      }

      if (isMounted) {
        if (loginError && !hasActiveSession) setError(loginError);
        setLoading(false);
      }
    };

    bootstrapAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = () => {
    // Inside the LINE app: the mini app login. Anywhere else (a computer browser): LINE Login,
    // because LINE only lets the mini app log in inside its phone app.
    if (liffStatus?.isInClient) {
      liffService.login();
      return;
    }
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/api/auth/line-web/start?next=${encodeURIComponent(next)}`);
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      clearApiCache();
      liffService.logout();
      setUser(null);
    }
  };

  const refreshMe = async () => {
    await fetchMe();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        liffStatus,
        login,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
