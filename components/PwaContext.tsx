"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { RefreshCw } from "lucide-react";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

export type InstallOutcome = "accepted" | "dismissed" | "ios" | "manual" | "installed";

interface PwaContextValue {
  isInstalled: boolean;
  isIos: boolean;
  canPromptInstall: boolean;
  isUpdating: boolean;
  triggerInstall: () => Promise<InstallOutcome>;
  checkForUpdates: () => Promise<void>;
}

const PwaContext = createContext<PwaContextValue | null>(null);

declare global {
  interface Window {
    __mcDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadingRef = useRef(false);

  const performAutoReload = useCallback(() => {
    if (reloadingRef.current) return;
    reloadingRef.current = true;
    setIsUpdating(true);
    window.setTimeout(() => {
      window.location.reload();
    }, 650);
  }, []);

  const checkForUpdates = useCallback(async () => {
    try {
      await registrationRef.current?.update();
    } catch {
      // Ignore transient offline update check errors
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    const ua = window.navigator.userAgent || "";
    const iosDevice =
      /iPad|iPhone|iPod/i.test(ua) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);

    queueMicrotask(() => {
      setIsInstalled(standalone);
      setIsIos(iosDevice);
      if (window.__mcDeferredInstallPrompt) {
        setDeferredPrompt(window.__mcDeferredInstallPrompt);
      }
    });

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__mcDeferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__mcDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const displayQuery = window.matchMedia("(display-mode: standalone)");
    const handleDisplayChange = (e: MediaQueryListEvent) => {
      setIsInstalled(e.matches);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    displayQuery.addEventListener("change", handleDisplayChange);

    // Service Worker registration & automatic deployment updates
    let intervalId: number | undefined;
    let onVisibilityChange: (() => void) | undefined;
    let onOnline: (() => void) | undefined;
    let onControllerChange: (() => void) | undefined;

    if ("serviceWorker" in navigator) {
      let hadController = Boolean(navigator.serviceWorker.controller);

      onControllerChange = () => {
        if (!hadController) {
          hadController = true;
          return;
        }
        performAutoReload();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          registrationRef.current = reg;

          // If an updated worker is already waiting, activate it immediately
          if (reg.waiting && hadController) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
          }

          reg.addEventListener("updatefound", () => {
            const nextWorker = reg.installing;
            if (!nextWorker) return;

            nextWorker.addEventListener("statechange", () => {
              if (nextWorker.state === "installed" && navigator.serviceWorker.controller) {
                nextWorker.postMessage({ type: "SKIP_WAITING" });
              }
            });
          });

          // Check right away for freshly deployed builds
          void reg.update().catch(() => undefined);
        })
        .catch(() => undefined);

      onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void registrationRef.current?.update().catch(() => undefined);
        }
      };
      onOnline = () => {
        void registrationRef.current?.update().catch(() => undefined);
      };

      document.addEventListener("visibilitychange", onVisibilityChange);
      window.addEventListener("online", onOnline);
      intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void registrationRef.current?.update().catch(() => undefined);
        }
      }, 60_000);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      displayQuery.removeEventListener("change", handleDisplayChange);
      if (onControllerChange && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
      if (onVisibilityChange) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (onOnline) {
        window.removeEventListener("online", onOnline);
      }
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, [performAutoReload]);

  const triggerInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (isInstalled) return "installed";

    const activePrompt = deferredPrompt ?? window.__mcDeferredInstallPrompt ?? null;
    if (activePrompt) {
      try {
        await activePrompt.prompt();
        const choice = await activePrompt.userChoice;
        window.__mcDeferredInstallPrompt = null;
        setDeferredPrompt(null);
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
          return "accepted";
        }
        return "dismissed";
      } catch {
        return "manual";
      }
    }

    if (isIos) return "ios";
    return "manual";
  }, [deferredPrompt, isInstalled, isIos]);

  return (
    <PwaContext.Provider
      value={{
        isInstalled,
        isIos,
        canPromptInstall: Boolean(deferredPrompt),
        isUpdating,
        triggerInstall,
        checkForUpdates,
      }}
    >
      {children}
      {isUpdating && (
        <div className="fixed top-3 inset-x-0 z-[9999] flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-2 rounded-[3px] border border-[#93c5fd] bg-[#dbeafe] px-4 py-2 text-xs font-medium text-[#1e3a8a] shadow-lg">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#1d4ed8]" />
            <span>New update deployed — refreshing app...</span>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error("usePwa must be used inside PwaProvider");
  }
  return ctx;
}
