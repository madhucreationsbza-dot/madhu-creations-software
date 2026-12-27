"use client";

import { Suspense, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import { useAuth, type AuthUser } from "@/components/AuthContext";
import { usePwa } from "@/components/PwaContext";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Share,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from "lucide-react";

type LoginMode = "admin" | "staff";

const emptySubscribe = () => () => {};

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
  const { isInstalled, isIos, canPromptInstall, triggerInstall } = usePwa();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const showInstalled = isHydrated && isInstalled;
  const showCanPromptInstall = isHydrated && canPromptInstall;
  const showIos = isHydrated && isIos;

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
  const [installHint, setInstallHint] = useState<
    null | { kind: "success" | "ios" | "manual" | "info"; text: string }
  >(null);
  const [installing, setInstalling] = useState(false);

  const requestedRedirect = getSafeRedirect(searchParams.get("redirect"));

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      const outcome = await triggerInstall();
      if (outcome === "accepted" || outcome === "installed") {
        setInstallHint({
          kind: "success",
          text: "Madhu Creations has been installed on this device.",
        });
      } else if (outcome === "ios") {
        setInstallHint({
          kind: "ios",
          text: 'On iPhone / iPad: tap the Safari Share icon below, then choose "Add to Home Screen".',
        });
      } else if (outcome === "dismissed") {
        setInstallHint({
          kind: "info",
          text: "Install cancelled. Click Install App again whenever you are ready.",
        });
      } else {
        setInstallHint({
          kind: "manual",
          text: 'Click the Install icon in your browser address bar or open browser menu → "Install Madhu Creations".',
        });
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg("Please enter your admin email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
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
    <div className="min-h-screen flex items-center justify-center bg-[#f3f5f8] px-4 py-10">
      <div className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-md overflow-hidden">
        {/* Classic Burnt Copper Window Title Bar */}
        <div className="border-b border-[#96410f] bg-[#b85418] px-4 py-2 flex items-center justify-between text-white">
          <span className="text-xs font-medium text-white">Madhu Creations — Retail POS Login</span>
          <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.5 text-[10px] font-medium text-white">
            DESKTOP ERP
          </span>
        </div>

        {/* Brand Header */}
        <div className="border-b border-[#e2e8f0] bg-[#f8fafc] px-6 py-5 text-center">
          <div className="mx-auto mb-3 h-14 w-14 overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white">
            <Image
              src="/icons/icon-192x192.png"
              alt="Madhu Creations App Icon"
              width={56}
              height={56}
              className="h-full w-full object-cover"
              priority
            />
          </div>
          <h1 className="text-base font-medium text-[#0f172a] tracking-tight">Madhu Creations</h1>
          <p className="text-xs text-[#475569] mt-1">
            Sign in to access POS Billing, Inventory &amp; Store Management
          </p>
        </div>

        {/* Mode Switcher: Admin vs Staff */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-[#f1f5f9] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("admin");
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-[2px] py-1.5 text-xs font-medium transition-all cursor-pointer ${
                mode === "admin"
                  ? "bg-white text-[#0f172a] border border-[#83c7ed]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-[#15803d]" />
              <span>Admin Login</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("staff");
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-[2px] py-1.5 text-xs font-medium transition-all cursor-pointer ${
                mode === "staff"
                  ? "bg-white text-[#0f172a] border border-[#83c7ed]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <UserCheck className="h-4 w-4 text-[#b85418]" />
              <span>Staff Login</span>
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mx-6 mt-4 flex items-start gap-2 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3.5 py-2 text-xs text-[#8b1e2b]">
            <AlertCircle className="h-4 w-4 text-[#991b1b] shrink-0 mt-0.5" />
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
                  className="w-full rounded-[3px] border border-[#cbd5e1] pl-9 pr-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#991b1b] mb-1.5">Password</label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Firebase password"
                  className="w-full rounded-[3px] border border-[#cbd5e1] pl-9 pr-10 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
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
              className="w-full flex items-center justify-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] py-2 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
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
              <label className="block font-medium text-[#991b1b] mb-1.5">Mobile Number</label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                <input
                  type="tel"
                  required
                  autoComplete="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit registered mobile number"
                  className="w-full rounded-[3px] border border-[#cbd5e1] pl-9 pr-3 py-2 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#991b1b] mb-1.5">MPIN (4–6 Digits)</label>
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
                  className="w-full rounded-[3px] border border-[#cbd5e1] pl-9 pr-10 py-2 text-xs font-mono tracking-widest text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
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
              className="w-full flex items-center justify-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] py-2 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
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

        {/* PWA Install Bar */}
        <div className="border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4 space-y-2.5">
          {showInstalled ? (
            <div className="flex items-center justify-center gap-2 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-3 py-2 text-xs font-medium text-[#157444]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Running as Installed App (Auto-Updates Active)</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              disabled={installing}
              className="w-full flex items-center justify-between gap-3 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-3.5 py-2.5 text-left transition-all hover:bg-[#ddf7ec] cursor-pointer disabled:opacity-60"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white">
                  <Image
                    src="/icons/icon-96x96.png"
                    alt="Madhu Creations"
                    width={36}
                    height={36}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#0f172a] truncate">
                    Install Madhu Creations App
                  </div>
                  <div className="text-[11px] text-[#475569] truncate">
                    {showCanPromptInstall
                      ? "Ready for desktop & mobile one-click install"
                      : showIos
                        ? "Add to iPhone / iPad Home Screen"
                        : "Fast app mode with automatic updates"}
                  </div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3 py-1.5 text-xs font-medium text-white">
                {installing ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Install</span>
              </span>
            </button>
          )}

          {installHint && (
            <div
              className={`flex items-start gap-2 rounded-[3px] border px-3 py-2 text-[11px] leading-relaxed ${
                installHint.kind === "success"
                  ? "border-[#99d8b5] bg-[#ddf7ec] text-[#157444]"
                  : "border-[#cbd5e1] bg-white text-[#334155]"
              }`}
            >
              {installHint.kind === "ios" ? (
                <Share className="h-3.5 w-3.5 text-[#b85418] shrink-0 mt-0.5" />
              ) : installHint.kind === "success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#15803d] shrink-0 mt-0.5" />
              ) : (
                <Smartphone className="h-3.5 w-3.5 text-[#b85418] shrink-0 mt-0.5" />
              )}
              <span>{installHint.text}</span>
            </div>
          )}
        </div>

        {/* <div className="border-t border-zinc-100 bg-zinc-50/70 px-6 py-3 text-center text-[11px] text-zinc-500">
          Protected by Firebase Auth &amp; Role-Based URL Access Control
        </div> */}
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
