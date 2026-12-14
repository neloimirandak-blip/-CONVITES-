import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setMemoryToken } from '../../services/api.ts';

export interface PlanInfo {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  price_monthly: number;
  currency: string;
  max_invitations: number;
  max_storage_mb: number;
  max_file_size_mb: number;
  allow_premium_templates: number;
  allow_cinematic_animations: number;
  allow_custom_music: number;
  remove_watermark: number;
  allow_tickets: number;
  allow_custom_domain: number;
  allow_team_management: number;
  features_json: string;
}

export interface UserAccount {
  id: string;
  email: string;
  status: string;
  emailVerified: boolean;
  roleSlug: string;
  roleName: string;
  fullName: string;
  phone: string;
  whatsapp: string;
  companyName: string;
  plan: PlanInfo;
  usage: {
    total_projects: number;
    published_projects: number;
    storage_bytes: number;
  };
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
}

interface BootstrapStatus {
  hasSuperAdmin: boolean;
  hasEnvPasscode: boolean;
}

interface AuthContextValue {
  user: UserAccount | null;
  notifications: NotificationItem[];
  loading: boolean;
  bootstrapStatus: BootstrapStatus;
  login: (email: string, password: string) => Promise<UserAccount>;
  register: (data: { email: string; fullName: string; password: string; phone?: string }) => Promise<UserAccount>;
  claimAdmin: (data: { email: string; fullName: string; password: string }) => Promise<UserAccount>;
  adminPasscodeLogin: (passcode: string) => Promise<UserAccount>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus>({
    hasSuperAdmin: true,
    hasEnvPasscode: false,
  });

  const refreshUser = useCallback(async () => {
    try {
      const boot = await apiFetch<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(boot);
    } catch {
      // ignore
    }
    try {
      const data = await apiFetch<{ user: UserAccount; notifications: NotificationItem[] }>('/api/auth/me');
      setUser(data.user);
      setNotifications(data.notifications || []);
    } catch {
      setUser(null);
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setMemoryToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const register = async (data: { email: string; fullName: string; password: string; phone?: string }) => {
    const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setMemoryToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const claimAdmin = async (data: { email: string; fullName: string; password: string }) => {
    const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setMemoryToken(res.token);
    setUser(res.user);
    setBootstrapStatus((prev) => ({ ...prev, hasSuperAdmin: true }));
    return res.user;
  };

  const adminPasscodeLogin = async (passcode: string) => {
    const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/admin-passcode-login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    setMemoryToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setMemoryToken(null);
    setUser(null);
    setNotifications([]);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        notifications,
        loading,
        bootstrapStatus,
        login,
        register,
        claimAdmin,
        adminPasscodeLogin,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
