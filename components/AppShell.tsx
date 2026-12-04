"use client";

import { useState, useEffect, Suspense } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Eye, Lock, RefreshCw } from "lucide-react";
import Header from "./Header";
import Sidebar from "./Sidebar";
import MobileBottomNav from "./MobileBottomNav";
import PrinterModal from "./PrinterModal";
import Toast, { ToastMessage } from "./Toast";
import { useAuth } from "./AuthContext";
import {
  PrinterConnectionMethod,
  subscribePrintNotifications,
  subscribePrinterState,
  tryAutoReconnectUsb,
} from "@/lib/thermalPrinter";
import {
  loadStoreSettingsFromFirestore,
  subscribeStoreSettings,
} from "@/lib/storeSettings";

interface AppShellProps {
  children: React.ReactNode;
}

const MUTATION_PATTERN =
  /\b(add|new|create|edit|update|delete|remove|save|settle|park|draft|upload|import|bulk|transfer|approve|reject|generate|reset|clear|apply|pay|adjust|mark|toggle|connect|disconnect|seed|discard|resume|submit)\b/i;

const SAFE_VIEW_PATTERN =
  /\b(view|detail|details|print|a4|export|download|refresh|prev|next|close|cancel|search|filter|hide|conditions|ok)\b/i;

export default function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, getAccess } = useAuth();

  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState(false);
  const [connectedPrinter, setConnectedPrinter] = useState("");
  const [printerMethod, setPrinterMethod] = useState<PrinterConnectionMethod>(null);
  const [businessName, setBusinessName] = useState("Madhu Creations");
  const [businessEmail, setBusinessEmail] = useState("support@madhucreations.com");
  const [printToast, setPrintToast] = useState<ToastMessage | null>(null);

  const isAuthBypassRoute = pathname === "/login" || pathname === "/unauthorized";

  useEffect(() => {
    const unsubState = subscribePrinterState((next) => {
      setConnectedPrinter(next.isConnected ? next.deviceName : "");
      setPrinterMethod(next.isConnected ? next.method : null);
    });
    const unsubSettings = subscribeStoreSettings((settings) => {
      if (settings.profile.businessName?.trim()) {
        setBusinessName(settings.profile.businessName.trim());
      }
      if (settings.profile.email?.trim()) {
        setBusinessEmail(settings.profile.email.trim());
      }
    });
    const unsubNotifications = subscribePrintNotifications((notif) => {
      setPrintToast({ id: String(Date.now()), ...notif });
    });
    const handleOpenPrinterEvent = () => setIsPrinterModalOpen(true);
    window.addEventListener("srk:open-printer-modal", handleOpenPrinterEvent);
    void tryAutoReconnectUsb();
    void loadStoreSettingsFromFirestore();
    return () => {
      window.removeEventListener("srk:open-printer-modal", handleOpenPrinterEvent);
      unsubState();
      unsubSettings();
      unsubNotifications();
    };
  }, []);

  // Prevent mouse wheel from inadvertently changing values on number inputs
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        (target instanceof HTMLInputElement && target.type === "number") ||
        (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "number")
      ) {
        e.preventDefault();
        (document.activeElement as HTMLElement)?.blur();
      }
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", handleWheel);
    };
  }, []);

  const accessLevel = user ? getAccess(pathname || "/") : "none";
  const isBlockedOrVerifying = !isAuthBypassRoute && (authLoading || !user || accessLevel === "none");

  // Client-side route guard backup on top of proxy.ts
  useEffect(() => {
    if (isAuthBypassRoute || authLoading) return;
    if (!user) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname || "/")}`);
      return;
    }
    if (accessLevel === "none") {
      router.replace(`/unauthorized?from=${encodeURIComponent(pathname || "/")}`);
    }
  }, [accessLevel, authLoading, isAuthBypassRoute, pathname, router, user]);

  // Login and Unauthorized pages render standalone without app chrome
  if (isAuthBypassRoute) {
    return <>{children}</>;
  }

  const isViewOnly = accessLevel === "view";

  const showViewOnlyToast = () => {
    setPrintToast({
      id: String(Date.now()),
      type: "error",
      message: "View-Only Access: You do not have edit permission on this page.",
    });
  };

  const handleViewOnlySubmitCapture = (e: React.FormEvent) => {
    if (!isViewOnly) return;
    const form = e.target as HTMLFormElement;
    // Allow search forms (like barcode/search bar? No, barcode submit adds to POS cart which is a mutation!)
    if (form.dataset.viewSafe === "true") return;
    e.preventDefault();
    e.stopPropagation();
    showViewOnlyToast();
  };

  const handleViewOnlyClickCapture = (e: React.MouseEvent) => {
    if (!isViewOnly) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const actionEl = target.closest("button, a, input[type='checkbox'], input[type='radio']") as HTMLElement | null;
    if (!actionEl) return;

    if (actionEl.dataset.viewSafe === "true") return;

    // Allow navigation links unless pointing to an /add route
    if (actionEl.tagName === "A") {
      const href = (actionEl as HTMLAnchorElement).getAttribute("href") || "";
      if (href.includes("/add")) {
        e.preventDefault();
        e.stopPropagation();
        showViewOnlyToast();
      }
      return;
    }

    const label = [
      actionEl.textContent || "",
      actionEl.getAttribute("title") || "",
      actionEl.getAttribute("aria-label") || "",
    ]
      .join(" ")
      .trim();

    if (SAFE_VIEW_PATTERN.test(label) && !MUTATION_PATTERN.test(label)) {
      return;
    }

    if (
      actionEl.tagName === "INPUT" ||
      MUTATION_PATTERN.test(label) ||
      actionEl.getAttribute("type") === "submit"
    ) {
      e.preventDefault();
      e.stopPropagation();
      showViewOnlyToast();
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-white text-zinc-900 font-sans antialiased selection:bg-emerald-500 selection:text-white overflow-hidden relative">
      {/* Opaque security overlay while session/permission is verifying (keeps {children} mounted for Next.js Instant Navigation) */}
      {isBlockedOrVerifying && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-zinc-50 text-zinc-600 gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            {authLoading ? (
              <RefreshCw className="h-5 w-5 animate-spin" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <div className="text-xs font-medium text-zinc-700">
            {authLoading ? "Verifying secure session..." : "Checking access permissions..."}
          </div>
        </div>
      )}

      {/* Top Header */}
      <Header
        onOpenPrinterModal={() => setIsPrinterModalOpen(true)}
        connectedPrinter={connectedPrinter}
        printerMethod={printerMethod}
        businessName={businessName}
        businessEmail={businessEmail}
      />

      {/* Main Layout: Sidebar + Page Content */}
      <div className="flex flex-1 overflow-hidden min-h-0 min-w-0 pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0">
        <Suspense fallback={<aside className="hidden md:flex w-56 shrink-0 border-r border-zinc-200 bg-white" />}>
          <Sidebar />
        </Suspense>
        <main className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 bg-white flex flex-col">
          {isViewOnly && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 font-medium">
                <Eye className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                <span>
                  <strong>View-Only Mode:</strong> You can inspect records on this page, but creating, editing, or deleting is restricted.
                </span>
              </div>
              <span className="rounded bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-mono font-bold uppercase text-amber-800">
                READ ONLY
              </span>
            </div>
          )}

          <div
            className={`flex-1 min-h-0 flex flex-col ${isBlockedOrVerifying ? "invisible pointer-events-none" : ""}`}
            aria-hidden={isBlockedOrVerifying}
            data-readonly={isViewOnly ? "true" : "false"}
            onSubmitCapture={handleViewOnlySubmitCapture}
            onClickCapture={handleViewOnlyClickCapture}
          >
            {children}
          </div>
        </main>
      </div>

      {/* Mobile App Bottom Navigation */}
      <Suspense fallback={null}>
        <MobileBottomNav />
      </Suspense>

      {/* Hardware Printer Configuration Modal */}
      <PrinterModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
        onConnected={(name) => setConnectedPrinter(name)}
      />

      <Toast toast={printToast} onClose={() => setPrintToast(null)} />
    </div>
  );
}
