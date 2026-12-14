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
    <header className="sticky top-0 z-40 flex h-12 md:h-11 w-full items-center justify-between border-b border-[#cbd5e1] bg-white px-3 sm:px-4 select-none font-sans">
      {/* Left side: Logo (+ Desktop POS & Connect Printer) */}
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        {/* Logo */}
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0 cursor-pointer min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[#96410f] bg-[#b85418] text-white transition-transform hover:scale-105 shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 fill-current text-white"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M13 2L3 14H12L11 22L21 10H12L13 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <span className="md:hidden text-sm font-medium text-[#0f172a] tracking-tight truncate max-w-[125px]">
            {businessName}
          </span>
        </Link>

        {/* Desktop-only Breadcrumb Brand & POS Launcher */}
        <span className="hidden md:inline text-[#cbd5e1] text-xs select-none">/</span>

        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <span className="text-xs font-medium text-[#0f172a] tracking-tight hover:text-[#b85418] cursor-pointer transition-colors">
            {businessName}
          </span>
          <span className="rounded-[3px] border border-[#cbd5e1] bg-[#f3f5f8] px-1.5 py-0.5 text-[10px] font-medium text-[#991b1b] uppercase tracking-wider">
            POS ERP
          </span>
        </div>

        <span className="hidden md:inline text-[#cbd5e1] text-xs select-none">/</span>

        {canUsePos && (
          <Link
            href="/pos"
            className="hidden md:flex group items-center gap-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-2.5 py-1 text-xs font-medium text-[#157444] transition-all active:scale-95 shrink-0 ml-1 cursor-pointer"
            title="Open POS Billing Terminal"
          >
            <ShoppingCart className="h-3.5 w-3.5 text-[#15803d]" />
            <span>POS Billing</span>
          </Link>
        )}

        {/* Desktop Connect Printer Button */}
        {canConfigurePrinter && (
          <button
            type="button"
            onClick={onOpenPrinterModal}
            className="hidden md:flex group items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] hover:bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#1e293b] transition-all active:scale-95 shrink-0 ml-1 cursor-pointer"
            title={
              connectedPrinter
                ? `Connected: ${connectedPrinter} (${printerMethod === "bluetooth" ? "Web Bluetooth" : "WebUSB"})`
                : "Connect WebUSB or Web Bluetooth Thermal Printer"
            }
          >
            <Printer className="h-3.5 w-3.5 text-[#b85418]" />
            <span className="max-w-[140px] truncate">
              {connectedPrinter || "Connect Printer"}
            </span>
            {connectedPrinter ? (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#15803d] animate-pulse" />
            ) : (
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#b85418]" />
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
            className="flex md:hidden items-center gap-1 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-2.5 py-1 text-[11px] font-medium text-[#157444] active:scale-95 cursor-pointer"
            title={connectedPrinter || "Connect Printer"}
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[78px] truncate">
              {connectedPrinter || "Printer"}
            </span>
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${
                connectedPrinter ? "bg-[#15803d] animate-pulse" : "bg-[#b85418]"
              }`}
            />
          </button>
        )}

        {/* Desktop-only Hard Reload Button */}
        <button
          type="button"
          onClick={() => void handleHardReload()}
          disabled={isReloading}
          title="Hard reload page (clear cache & refresh)"
          aria-label="Hard reload page"
          className="hidden md:flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-2.5 py-1 text-xs font-medium text-[#1e293b] transition-all active:scale-95 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#15803d] ${isReloading ? "animate-spin" : ""}`}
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
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-0.5 pr-2 hover:bg-[#f1f5f9] cursor-pointer transition-all focus:outline-hidden"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-[2px] bg-[#b85418] text-[11px] font-medium text-white uppercase shrink-0">
              {initials}
            </div>
            <div className="flex flex-col text-left">
              <span className="text-[11px] font-medium leading-none text-[#0f172a] max-w-[66px] sm:max-w-[110px] truncate">
                {displayName}
              </span>
              <span className="text-[9px] text-[#64748b] leading-none mt-0.5">{roleLabel}</span>
            </div>
            <ChevronDown className="h-3 w-3 text-[#64748b] ml-0.5 shrink-0" />
          </button>

          {/* Profile Dropdown */}
          {isProfileOpen && (
            <div 
              className="absolute right-0 mt-1.5 w-64 rounded-[3px] border border-[#cbd5e1] bg-white p-0 shadow-lg z-50 text-xs overflow-hidden"
              onClick={() => setIsProfileOpen(false)}
            >
              {/* User summary header */}
              <div className="border-b border-[#96410f] bg-[#b85418] px-3 py-2 text-white">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-white">{displayName}</p>
                  <span className="rounded-[3px] bg-[#eefcf3] border border-[#99d8b5] px-1.5 py-0.5 text-[10px] font-medium text-[#157444]">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-[10.5px] text-white/85 mt-0.5">{contactIdentity}</p>
              </div>
              <div className="px-3 py-2 border-b border-[#e2e8f0] bg-[#f8fafc]">
                <div className="flex items-center gap-1.5 text-[11px] text-[#334155]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#15803d]" />
                  <span>
                    {user?.role === "admin"
                      ? `${businessName} • Full Admin Access`
                      : `${businessName} • Role-Based Staff Access`}
                  </span>
                </div>
              </div>

              {/* Printer status pill in user drawer */}
              <div className="px-3 py-2 border-b border-[#e2e8f0] text-[11px]">
                <div className="flex items-center justify-between text-[#64748b] mb-1">
                  <span>Hardware Printer</span>
                  {connectedPrinter ? (
                    <span className="text-[#15803d] font-medium">
                      {printerMethod === "bluetooth" ? "Bluetooth Ready" : "WebUSB Ready"}
                    </span>
                  ) : (
                    <span className="text-[#b85418] font-medium">Not Connected</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[#334155]">
                  <Printer className="h-3 w-3 text-[#64748b]" />
                  <span className="truncate">{connectedPrinter || "Browser Print Fallback"}</span>
                </div>
              </div>

              {/* Menu Actions */}
              <div className="p-1.5">
                <Link
                  href="/profile"
                  className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                >
                  <User className="h-3.5 w-3.5 text-[#b85418]" />
                  <span>All Menus &amp; Profile</span>
                </Link>
                {canView("/settings") && (
                  <Link
                    href="/settings"
                    className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                  >
                    <User className="h-3.5 w-3.5 text-[#64748b]" />
                    <span>Settings</span>
                  </Link>
                )}
                {canConfigurePrinter && (
                  <button 
                    onClick={onOpenPrinterModal}
                    className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#64748b]" />
                    <span>Printer Preferences</span>
                  </button>
                )}
              </div>

              {/* Sign out */}
              <div className="border-t border-[#e2e8f0] p-1.5">
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#991b1b] hover:bg-[#f6dfe1] cursor-pointer transition-colors"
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
