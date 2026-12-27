"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { db, getFirebaseAuth } from "@/lib/firebase";
import {
  PagePermissionsMap,
  UserRole,
  canAccessRoute,
  getDefaultLandingRoute,
  getRouteAccessLevel,
} from "@/lib/permissions";

export interface AuthUser {
  role: UserRole;
  id: string;
  name: string;
  email?: string;
  mobile?: string;
  permissions: PagePermissionsMap;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  canView: (path: string) => boolean;
  canEdit: (path: string) => boolean;
  getAccess: (path: string) => "edit" | "view" | "none";
  getLandingRoute: () => string;
  setAuthenticatedUser: (user: AuthUser | null) => void;
  refreshSession: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const isPublicPage =
    pathname === "/login" || Boolean(pathname?.startsWith("/clinetinvoices"));

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        return null;
      }
      const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser | null };
      if (data.authenticated && data.user) {
        setUser(data.user);
        return data.user;
      }
      setUser(null);
      return null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        if (!active) return;
        if (!res.ok) {
          setUser(null);
          if (!isPublicPage) {
            const target =
              pathname && pathname !== "/" ? `?redirect=${encodeURIComponent(pathname)}` : "";
            router.replace(`/login${target}`);
          }
          return;
        }
        const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser | null };
        if (!active) return;
        if (data.authenticated && data.user) {
          setUser(data.user);
        } else {
          setUser(null);
          if (!isPublicPage) {
            const target =
              pathname && pathname !== "/" ? `?redirect=${encodeURIComponent(pathname)}` : "";
            router.replace(`/login${target}`);
          }
        }
      } catch {
        if (!active) return;
        setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isPublicPage, pathname, router]);

  // Live Firestore watcher for logged-in staff so revocations/edits apply immediately
  useEffect(() => {
    if (!user || user.role !== "staff") return;

    const unsub = onSnapshot(
      doc(db, "staff_accounts", user.id),
      async (snap) => {
        if (!snap.exists() || snap.data().status !== "active") {
          await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
          setUser(null);
          router.replace("/login");
          return;
        }
        const latestPerms = (snap.data().permissions || {}) as PagePermissionsMap;
        if (JSON.stringify(latestPerms) !== JSON.stringify(user.permissions)) {
          await refreshSession();
        }
      },
      () => {
        // Ignore transient listener errors
      }
    );

    return () => unsub();
  }, [user, refreshSession, router]);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network error on logout
    }
    try {
      await signOut(getFirebaseAuth());
    } catch {
      // Ignore if not signed into Firebase client auth
    }
    setUser(null);
    router.replace("/login");
  }, [router]);

  const value = useMemo<AuthContextValue>(() => {
    const getAccess = (path: string) => {
      if (!user) return "none" as const;
      return getRouteAccessLevel(user.role, user.permissions, path);
    };
    const canView = (path: string) => {
      if (!user) return false;
      return canAccessRoute(user.role, user.permissions, path);
    };
    const canEdit = (path: string) => getAccess(path) === "edit";
    const getLandingRoute = () => {
      if (!user) return "/login";
      return getDefaultLandingRoute(user.role, user.permissions);
    };

    return {
      user,
      loading,
      isAdmin: user?.role === "admin",
      canView,
      canEdit,
      getAccess,
      getLandingRoute,
      setAuthenticatedUser: setUser,
      refreshSession,
      logout,
    };
  }, [user, loading, refreshSession, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
