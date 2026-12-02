"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth, type AuthUser } from "@/components/AuthContext";
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";

type LoginMode = "admin" | "staff";

function getSafeRedirect(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/login")) {
    return null;
  }
  return raw;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuthenticatedUser } = useAuth();

  const [mode, setMode] = useState<LoginMode>("admin");

  // Admin Login state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Staff Login state
  const [mobile, setMobile] = useState("");
  const [mpin, setMpin] = useState("");
  const [showMpin, setShowMpin] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const requestedRedirect = getSafeRedirect(searchParams.get("redirect"));

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg("Please enter your admin email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const idToken = await cred.user.getIdToken();

      const res = await fetch("/api/auth/admin-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        user?: AuthUser;
        redirectTo?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.user) {
        throw new Error(data.error || "Admin verification failed.");
      }

      setAuthenticatedUser(data.user);
      router.replace(requestedRedirect || data.redirectTo || "/dashboard");
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Login failed.";
      if (msg.includes("auth/invalid-credential") || msg.includes("auth/wrong-password") || msg.includes("auth/user-not-found")) {
        setErrorMsg("Invalid email or password. Please check your Firebase admin credentials.");
      } else if (msg.includes("auth/too-many-requests")) {
        setErrorMsg("Too many failed attempts. Please wait a moment and try again.");
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!mobile.trim() || !mpin.trim()) {
      setErrorMsg("Please enter your registered mobile number and MPIN.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/staff-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: mobile.trim(), mpin: mpin.trim() }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        user?: AuthUser;
        redirectTo?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.user) {
        throw new Error(data.error || "Invalid mobile number or MPIN.");
      }

      setAuthenticatedUser(data.user);
      router.replace(data.redirectTo || "/dashboard");
      router.refresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Staff login failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-50 px-4 py-10 bg-[radial-gradient(#e4e4e7_1px,transparent_1px)] [background-size:18px_18px]">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-xl overflow-hidden">
        {/* Brand Header */}
        <div className="border-b border-zinc-100 bg-zinc-50/70 px-6 py-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#107548]/10 text-[#107548] border border-emerald-200">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Madhu Creations</h1>
          <p className="text-xs text-zinc-500 mt-1">
            Sign in to access POS Billing, Inventory &amp; Store Management
          </p>
        </div>

        {/* Mode Switcher: Admin vs Staff */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("admin");
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer ${
                mode === "admin"
                  ? "bg-white text-zinc-900 shadow-xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Admin Login</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("staff");
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer ${
                mode === "staff"
                  ? "bg-white text-zinc-900 shadow-xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <UserCheck className="h-4 w-4 text-emerald-600" />
              <span>Staff Login</span>
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mx-6 mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Admin Email/Password Form */}
        {mode === "admin" ? (
          <form onSubmit={handleAdminLogin} className="p-6 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-zinc-700 mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@madhucreations.com"
                  className="w-full rounded-lg border border-zinc-300 pl-9 pr-3 py-2.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 mb-1.5">Password</label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Firebase password"
                  className="w-full rounded-lg border border-zinc-300 pl-9 pr-10 py-2.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0d603a] py-2.5 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Verifying Admin...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Login as Admin</span>
                </>
              )}
            </button>
          </form>
        ) : (
          /* Staff Mobile + MPIN Form */
          <form onSubmit={handleStaffLogin} className="p-6 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-zinc-700 mb-1.5">Mobile Number</label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type="tel"
                  required
                  autoComplete="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit registered mobile number"
                  className="w-full rounded-lg border border-zinc-300 pl-9 pr-3 py-2.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 mb-1.5">MPIN (4–6 Digits)</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type={showMpin ? "text" : "password"}
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  required
                  value={mpin}
                  onChange={(e) => setMpin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="Enter 4-6 digit MPIN"
                  className="w-full rounded-lg border border-zinc-300 pl-9 pr-10 py-2.5 text-xs font-mono tracking-widest text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowMpin(!showMpin)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  {showMpin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0d603a] py-2.5 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Verifying Staff MPIN...</span>
                </>
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  <span>Login as Staff</span>
                </>
              )}
            </button>
          </form>
        )}

        <div className="border-t border-zinc-100 bg-zinc-50/70 px-6 py-3 text-center text-[11px] text-zinc-500">
          Protected by Firebase Auth &amp; Role-Based URL Access Control
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 text-xs text-zinc-500">
          Loading login...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
