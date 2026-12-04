"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "./AuthContext";
import { 
  ChevronDown, 
  ChevronsUpDown, 
  Search, 
  HelpCircle, 
  Bell, 
  LayoutGrid, 
  Printer, 
  ShoppingCart,
  LogOut, 
  User, 
  ShieldCheck, 
  Store, 
  Check,
  RefreshCw,
} from "lucide-react";

interface HeaderProps {
  onOpenPrinterModal: () => void;
  connectedPrinter?: string;
  printerMethod?: "webusb" | "bluetooth" | null;
  businessName?: string;
  businessEmail?: string;
}

export default function Header({
  onOpenPrinterModal,
  connectedPrinter = "",
  printerMethod = null,
  businessName = "Madhu Creations",
  businessEmail = "support@madhucreations.com",
}: HeaderProps) {
  const { user, canView, canEdit, logout } = useAuth();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const handleHardReload = async () => {
    if (isReloading) return;
    setIsReloading(true);
    try {
      if (typeof window !== "undefined") {
        if ("caches" in window) {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        }
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.update();
          }
        }
        try {
          await fetch(window.location.href, { cache: "reload" });
        } catch {
          // Ignore network errors if offline; fallback to reload
        }
      }
    } catch {
      // Ignore cache clear issues and proceed with hard reload
    } finally {
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    }
  };

  const displayName = user?.name || "User";
  const initials = displayName
    .split(" ")
    .map((p) => p.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase() || "MC";
  const roleLabel = user?.role === "admin" ? "Admin" : "Staff";
  const contactIdentity =
    user?.role === "admin"
      ? user.email || businessEmail
      : user?.mobile
        ? `Mobile: ${user.mobile}`
        : businessEmail;
  const canUsePos = canView("/pos");
  const canConfigurePrinter =
    canEdit("/pos") || canEdit("/sales") || canEdit("/settings");

  return (
    <header className="sticky top-0 z-40 flex h-14 md:h-12 w-full items-center justify-between border-b border-zinc-200 bg-white/95 backdrop-blur-md px-3 sm:px-4 select-none font-sans">
      {/* Left side: Logo (+ Desktop POS & Connect Printer) */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        {/* Logo */}
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0 cursor-pointer min-w-0">
          <div className="flex h-8 w-8 md:h-7 md:w-7 items-center justify-center rounded-lg md:rounded-md bg-[#24b47e]/10 text-[#24b47e] transition-transform hover:scale-105 shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 fill-current text-[#24b47e]"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M13 2L3 14H12L11 22L21 10H12L13 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <span className="md:hidden text-sm font-bold text-zinc-900 tracking-tight truncate max-w-[125px]">
            {businessName}
          </span>
        </Link>

        {/* Desktop-only Breadcrumb Brand & POS Launcher */}
        <span className="hidden md:inline text-zinc-300 text-xs font-light select-none">/</span>

        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <span className="text-xs font-semibold text-zinc-900 tracking-tight hover:text-zinc-700 cursor-pointer transition-colors">
            {businessName}
          </span>
          <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-500 uppercase tracking-wider">
            POS
          </span>
        </div>

        <span className="hidden md:inline text-zinc-300 text-xs font-light select-none">/</span>

        {canUsePos && (
          <Link
            href="/pos"
            className="hidden md:flex group items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-50 hover:bg-emerald-100 px-3 py-1 text-xs font-semibold text-[#107548] shadow-2xs transition-all active:scale-95 shrink-0 ml-1 cursor-pointer"
            title="Open POS Billing Terminal"
          >
            <ShoppingCart className="h-3.5 w-3.5 transition-transform group-hover:scale-110" />
            <span>POS</span>
          </Link>
        )}

        {/* Desktop Connect Printer Button */}
        {canConfigurePrinter && (
          <button
            type="button"
            onClick={onOpenPrinterModal}
            className="hidden md:flex group items-center gap-1.5 rounded-full bg-[#107548] hover:bg-[#0e633d] px-3 py-1 text-xs font-medium text-white shadow-xs transition-all active:scale-95 shrink-0 ml-1 cursor-pointer"
            title={
              connectedPrinter
                ? `Connected: ${connectedPrinter} (${printerMethod === "bluetooth" ? "Web Bluetooth" : "WebUSB"})`
                : "Connect WebUSB or Web Bluetooth Thermal Printer"
            }
          >
            <Printer className="h-3.5 w-3.5 transition-transform group-hover:scale-110" />
            <span className="max-w-[140px] truncate">
              {connectedPrinter || "Connect Printer"}
            </span>
            {connectedPrinter ? (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
            ) : (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-300" />
            )}
          </button>
        )}
      </div>

      {/* Right side: Connect Printer (mobile) + Desktop Hard Reload + Login Details */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Mobile Connect Printer Button */}
        {canConfigurePrinter && (
          <button
            type="button"
            onClick={onOpenPrinterModal}
            className="flex md:hidden items-center gap-1 rounded-full bg-[#107548] hover:bg-[#0e633d] px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-xs active:scale-95 cursor-pointer"
            title={connectedPrinter || "Connect Printer"}
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[78px] truncate">
              {connectedPrinter || "Printer"}
            </span>
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${
                connectedPrinter ? "bg-emerald-300 animate-pulse" : "bg-amber-300"
              }`}
            />
          </button>
        )}

        {/* Desktop-only Hard Reload Button (keep mobile header strictly Logo + Connect Printer + Login Details) */}
        <button
          type="button"
          onClick={() => void handleHardReload()}
          disabled={isReloading}
          title="Hard reload page (clear cache & refresh)"
          aria-label="Hard reload page"
          className="hidden md:flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 hover:border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 shadow-2xs transition-all active:scale-95 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#107548] ${isReloading ? "animate-spin" : ""}`}
          />
          <span>
            {isReloading ? "Reloading..." : "Reload"}
          </span>
        </button>
        {/* Feedback Link */}
        {/* <button className="hidden md:inline-flex items-center rounded-md px-2 py-1 text-xs font-normal text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer transition-colors">
          Feedback
        </button> */}

        {/* Search input with Ctrl+K shortcut badge */}
        {/* <div className="relative hidden lg:flex items-center">
          <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50/80 px-2.5 py-1 text-xs text-zinc-400 hover:border-zinc-300 cursor-pointer transition-colors w-44">
            <Search className="h-3.5 w-3.5 text-zinc-400" />
            <span className="text-zinc-400">Search...</span>
            <kbd className="ml-auto rounded border border-zinc-200 bg-white px-1 py-0.2 text-[10px] font-mono text-zinc-400">
              Ctrl K
            </kbd>
          </div>
        </div> */}

        {/* Help icon button */}
        {/* <button 
          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer transition-colors"
          title="Documentation & Guides"
        >
          <HelpCircle className="h-4 w-4" />
        </button> */}

        {/* Notifications with indicator dot */}
        {/* <button 
          className="relative flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer transition-colors"
          title="Notifications"
        >
          <Bell className="h-4 w-4" />
          <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" />
        </button> */}

        {/* Layout toggle icon */}
        {/* <button 
          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer transition-colors"
          title="Layout Mode"
        >
          <LayoutGrid className="h-4 w-4" />
        </button> */}

        {/* Login Details & Profile Menu */}
        <div className="relative">
          <button
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white p-0.5 pr-2 hover:border-zinc-300 cursor-pointer transition-all focus:outline-hidden"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-bold text-white uppercase shrink-0">
              {initials}
            </div>
            <div className="flex flex-col text-left">
              <span className="text-[11px] font-medium leading-none text-zinc-800 max-w-[66px] sm:max-w-[110px] truncate">
                {displayName}
              </span>
              <span className="text-[9px] text-zinc-400 leading-none mt-0.5">{roleLabel}</span>
            </div>
            <ChevronDown className="h-3 w-3 text-zinc-400 ml-0.5 shrink-0" />
          </button>

          {/* Profile Dropdown */}
          {isProfileOpen && (
            <div 
              className="absolute right-0 mt-2 w-64 rounded-xl border border-zinc-200 bg-white p-2 shadow-xl z-50 animate-in fade-in zoom-in-95 duration-100 text-xs"
              onClick={() => setIsProfileOpen(false)}
            >
              {/* User summary header */}
              <div className="border-b border-zinc-100 px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-zinc-900">{displayName}</p>
                  <span className="rounded bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 font-mono mt-0.5">{contactIdentity}</p>
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-600 bg-zinc-50 p-1.5 rounded-md border border-zinc-100">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>
                    {user?.role === "admin"
                      ? `${businessName} • Full Admin Access`
                      : `${businessName} • Role-Based Staff Access`}
                  </span>
                </div>
              </div>

              {/* Printer status pill in user drawer */}
              <div className="px-3 py-2 border-b border-zinc-100 text-[11px]">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span>Hardware Printer</span>
                  {connectedPrinter ? (
                    <span className="text-emerald-600 font-medium">
                      {printerMethod === "bluetooth" ? "Bluetooth Ready" : "WebUSB Ready"}
                    </span>
                  ) : (
                    <span className="text-amber-600 font-medium">Not Connected</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-700">
                  <Printer className="h-3 w-3 text-zinc-400" />
                  <span className="truncate">{connectedPrinter || "Browser Print Fallback"}</span>
                </div>
              </div>

              {/* Menu Actions */}
              <div className="py-1">
                <Link
                  href="/profile"
                  className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-zinc-700 hover:bg-zinc-100 cursor-pointer transition-colors"
                >
                  <User className="h-3.5 w-3.5 text-emerald-600" />
                  <span>All Menus &amp; Profile</span>
                </Link>
                {canView("/settings") && (
                  <Link
                    href="/settings"
                    className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-zinc-700 hover:bg-zinc-100 cursor-pointer transition-colors"
                  >
                    <User className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Settings</span>
                  </Link>
                )}
                {canConfigurePrinter && (
                  <button 
                    onClick={onOpenPrinterModal}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-zinc-700 hover:bg-zinc-100 cursor-pointer transition-colors"
                  >
                    <Printer className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Printer Preferences</span>
                  </button>
                )}
              </div>

              {/* Sign out */}
              <div className="border-t border-zinc-100 pt-1">
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
