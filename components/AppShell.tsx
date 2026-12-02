"use client";

import { useState, useEffect, Suspense } from "react";
import Header from "./Header";
import Sidebar from "./Sidebar";
import PrinterModal from "./PrinterModal";
import Toast, { ToastMessage } from "./Toast";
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

export default function AppShell({ children }: AppShellProps) {
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState(false);
  const [connectedPrinter, setConnectedPrinter] = useState("");
  const [printerMethod, setPrinterMethod] = useState<PrinterConnectionMethod>(null);
  const [businessName, setBusinessName] = useState("Madhu Creations");
  const [businessEmail, setBusinessEmail] = useState("support@madhucreations.com");
  const [printToast, setPrintToast] = useState<ToastMessage | null>(null);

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
    void tryAutoReconnectUsb();
    void loadStoreSettingsFromFirestore();
    return () => {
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

  return (
    <div className="flex h-screen flex-col bg-white text-zinc-900 font-sans antialiased selection:bg-emerald-500 selection:text-white overflow-hidden">
      {/* Top Supabase Header */}
      <Header
        onOpenPrinterModal={() => setIsPrinterModalOpen(true)}
        connectedPrinter={connectedPrinter}
        printerMethod={printerMethod}
        businessName={businessName}
        businessEmail={businessEmail}
      />

      {/* Main Layout: Sidebar + Page Content */}
      <div className="flex flex-1 overflow-hidden min-h-0 min-w-0">
        <Suspense fallback={<aside className="w-56 shrink-0 border-r border-zinc-200 bg-white" />}>
          <Sidebar />
        </Suspense>
        <main className="flex-1 overflow-y-auto min-w-0 bg-white">
          {children}
        </main>
      </div>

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
