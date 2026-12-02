"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  Printer,
  FileText,
  Save,
  CheckCircle2,
  RefreshCw,
  Usb,
  Bluetooth,
  ShieldCheck,
  Phone,
  Mail,
  MapPin,
  Receipt,
} from "lucide-react";
import Toast, { ToastMessage } from "./Toast";
import { useAuth } from "./AuthContext";
import {
  DEFAULT_STORE_SETTINGS,
  InvoiceSettings,
  ProfileSettings,
  ThermalSettings,
  formatBusinessAddressLine,
  getStoreSettings,
  loadStoreSettingsFromFirestore,
  saveInvoiceSettings,
  saveProfileSettings,
  saveThermalSettings,
  subscribeStoreSettings,
} from "@/lib/storeSettings";
import {
  AutoCutterAction,
  PaperWidth,
  PrinterState,
  getPrinterState,
  subscribePrinterState,
} from "@/lib/thermalPrinter";

type SettingsTab = "profile" | "thermal" | "invoice";

export default function SettingsView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/settings");
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");

  const [profile, setProfile] = useState<ProfileSettings>(DEFAULT_STORE_SETTINGS.profile);
  const [thermal, setThermal] = useState<ThermalSettings>(DEFAULT_STORE_SETTINGS.thermal);
  const [invoice, setInvoice] = useState<InvoiceSettings>(DEFAULT_STORE_SETTINGS.invoice);

  const [printerState, setPrinterState] = useState<PrinterState>(() => getPrinterState());
  const [loading, setLoading] = useState(true);
  const [savingTab, setSavingTab] = useState<SettingsTab | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    const syncFromStore = () => {
      const s = getStoreSettings();
      setProfile(s.profile);
      setThermal(s.thermal);
      setInvoice(s.invoice);
    };

    syncFromStore();
    const unsubSettings = subscribeStoreSettings((s) => {
      setProfile(s.profile);
      setThermal(s.thermal);
      setInvoice(s.invoice);
    });
    const unsubPrinter = subscribePrinterState((p) => {
      setPrinterState(p);
    });

    loadStoreSettingsFromFirestore(true).finally(() => setLoading(false));

    return () => {
      unsubSettings();
      unsubPrinter();
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile.businessName.trim()) {
      setToast({ type: "error", message: "Business Name is required." });
      return;
    }

    setSavingTab("profile");
    try {
      await saveProfileSettings({
        ...profile,
        businessName: profile.businessName.trim(),
        mobile: profile.mobile.trim(),
        email: profile.email.trim(),
        gstNumber: profile.gstNumber.trim().toUpperCase(),
      });
      setToast({ type: "success", message: "Profile details saved successfully!" });
    } catch {
      setToast({
        type: "error",
        message: "Saved locally, but failed to sync with Firestore. Check connection.",
      });
    } finally {
      setSavingTab(null);
    }
  };

  const handleSaveThermal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTab("thermal");
    try {
      await saveThermalSettings(thermal);
      setToast({
        type: "success",
        message: "Thermal printer print details saved! All thermal prints will use these settings.",
      });
    } catch {
      setToast({
        type: "error",
        message: "Saved locally, but failed to sync with Firestore. Check connection.",
      });
    } finally {
      setSavingTab(null);
    }
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTab("invoice");
    try {
      await saveInvoiceSettings(invoice);
      setToast({
        type: "success",
        message: "Invoice settings saved successfully!",
      });
    } catch {
      setToast({
        type: "error",
        message: "Saved locally, but failed to sync with Firestore. Check connection.",
      });
    } finally {
      setSavingTab(null);
    }
  };

  const previewTitle = thermal.headerTitle.trim() || profile.businessName || "Madhu Creations";
  const previewAddress = formatBusinessAddressLine(profile);

  return (
    <div className="min-h-full bg-zinc-50/50 text-zinc-900">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Page Header */}
      <div className="border-b border-zinc-200 bg-white px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
              <span>Configuration</span>
              <span>/</span>
              <span className="font-medium text-zinc-800">Settings</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900">Settings</h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Manage business profile, thermal printer receipt layout, and A4 tax invoice settings
            </p>
          </div>

          {/* Connected Printer Indicator */}
          <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs">
            {printerState.isConnected ? (
              <>
                {printerState.method === "bluetooth" ? (
                  <Bluetooth className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Usb className="h-4 w-4 text-emerald-600" />
                )}
                <div>
                  <div className="font-semibold text-zinc-800">{printerState.deviceName}</div>
                  <div className="text-[10px] text-emerald-700 font-mono">
                    Connected ({printerState.method === "bluetooth" ? "Web Bluetooth" : "WebUSB"})
                  </div>
                </div>
              </>
            ) : (
              <>
                <Printer className="h-4 w-4 text-zinc-400" />
                <div>
                  <div className="font-medium text-zinc-700">No Hardware Printer Connected</div>
                  <div className="text-[10px] text-zinc-400">Use Connect Printer in top header</div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-6xl mx-auto mt-4 flex items-center gap-2 border-t border-zinc-100 pt-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              activeTab === "profile"
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            <Building2 className="h-4 w-4" />
            <span>Profile Details</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("thermal")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              activeTab === "thermal"
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            <Printer className="h-4 w-4" />
            <span>Thermal Printer</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("invoice")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              activeTab === "invoice"
                ? "bg-emerald-600 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Invoice</span>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="max-w-6xl mx-auto p-6">
        {loading && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs text-zinc-500">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            <span>Syncing saved configuration from Firestore...</span>
          </div>
        )}

        {/* ================= TAB 1: PROFILE DETAILS ================= */}
        {activeTab === "profile" && (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-2xl border border-zinc-200 bg-white shadow-xs overflow-hidden"
          >
            <div className="border-b border-zinc-100 px-6 py-4 bg-zinc-50/60 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">Business Profile Details</h2>
                  <p className="text-xs text-zinc-500">
                    Used across the application header, thermal receipts, and A4 tax invoices
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Store Profile
              </span>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    Business Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={profile.businessName}
                    onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
                    placeholder="Madhu Creations"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    Tagline / Business Category
                  </label>
                  <input
                    type="text"
                    value={profile.tagline}
                    onChange={(e) => setProfile({ ...profile, tagline: e.target.value })}
                    placeholder="Fashion & Apparel Superstore"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-zinc-400" />
                      Mobile Number <span className="text-rose-500">*</span>
                    </span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={profile.mobile}
                    onChange={(e) => setProfile({ ...profile, mobile: e.target.value })}
                    placeholder="+91 9618123450"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-zinc-400" />
                      Email Address
                    </span>
                  </label>
                  <input
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    placeholder="support@madhucreations.com"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    GST Number (GSTIN)
                  </label>
                  <input
                    type="text"
                    value={profile.gstNumber}
                    onChange={(e) => setProfile({ ...profile, gstNumber: e.target.value.toUpperCase() })}
                    placeholder="36ABCDE1234F1Z5"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono uppercase text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                      Street / Store Address
                    </span>
                  </label>
                  <input
                    type="text"
                    value={profile.address}
                    onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                    placeholder="Main Road, Retail Outlet"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">City</label>
                  <input
                    type="text"
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    placeholder="Secunderabad"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">State</label>
                  <input
                    type="text"
                    value={profile.state}
                    onChange={(e) => setProfile({ ...profile, state: e.target.value })}
                    placeholder="Telangana"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">State Code</label>
                  <input
                    type="text"
                    value={profile.stateCode}
                    onChange={(e) => setProfile({ ...profile, stateCode: e.target.value })}
                    placeholder="36"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Pincode</label>
                  <input
                    type="text"
                    value={profile.pincode}
                    onChange={(e) => setProfile({ ...profile, pincode: e.target.value })}
                    placeholder="500003"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="border-t border-zinc-100 bg-zinc-50/70 px-6 py-4 flex items-center justify-between">
              <span className="text-[11px] text-zinc-500">
                All receipts, invoices, and store headers update immediately after saving.
              </span>
              <button
                type="submit"
                disabled={savingTab === "profile" || !isEditable}
                className="flex items-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingTab === "profile" ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savingTab === "profile" ? "Saving..." : "Save"}</span>
              </button>
            </div>
          </form>
        )}

        {/* ================= TAB 2: THERMAL PRINTER ================= */}
        {activeTab === "thermal" && (
          <form onSubmit={handleSaveThermal} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Columns: Configuration */}
            <div className="lg:col-span-2 rounded-2xl border border-zinc-200 bg-white shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="border-b border-zinc-100 px-6 py-4 bg-zinc-50/60 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                    <Printer className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900">Thermal Printer Print Details</h2>
                    <p className="text-xs text-zinc-500">
                      Select which business & bill details appear on thermal POS receipts
                    </p>
                  </div>
                </div>

                <div className="p-6 space-y-6 text-xs">
                  {/* Hardware Paper & Cutter */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1.5">Paper Roll Width</label>
                      <div className="flex gap-2">
                        {(["80mm", "58mm"] as PaperWidth[]).map((width) => (
                          <button
                            key={width}
                            type="button"
                            onClick={() => setThermal({ ...thermal, paperWidth: width })}
                            className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                              thermal.paperWidth === width
                                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                            }`}
                          >
                            {width === "80mm" ? "80mm (Standard)" : "58mm (Compact)"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1.5">Auto-Cutter Action</label>
                      <select
                        value={thermal.autoCutter}
                        onChange={(e) =>
                          setThermal({ ...thermal, autoCutter: e.target.value as AutoCutterAction })
                        }
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      >
                        <option value="full">Full Cut After Bill</option>
                        <option value="partial">Partial Cut</option>
                        <option value="none">Do Not Cut</option>
                      </select>
                    </div>
                  </div>

                  {/* Custom Receipt Header Title */}
                  <div>
                    <label className="block font-semibold text-zinc-700 mb-1.5">
                      Receipt Header Title (Optional Override)
                    </label>
                    <input
                      type="text"
                      value={thermal.headerTitle}
                      onChange={(e) => setThermal({ ...thermal, headerTitle: e.target.value })}
                      placeholder={`Leave blank to use "${profile.businessName || "Madhu Creations"}"`}
                      className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Selectable Fields on Thermal Receipt */}
                  <div>
                    <label className="block font-semibold text-zinc-700 mb-2">
                      Select Details to Include on Thermal Print
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        { key: "showTagline", label: "Business Tagline / Subtitle" },
                        { key: "showAddress", label: "Business Address" },
                        { key: "showMobile", label: "Mobile Number" },
                        { key: "showEmail", label: "Email Address" },
                        { key: "showGstNumber", label: "GST Number (GSTIN)" },
                        { key: "showCustomerDetails", label: "Customer Name & Mobile" },
                        { key: "showItemBarcode", label: "Item Barcode" },
                        { key: "showStaffName", label: "Attributed Staff Name" },
                        { key: "showTaxBreakdown", label: "GST Included Summary Line" },
                        { key: "showPaymentMode", label: "Payment Mode & Split Details" },
                      ].map((item) => {
                        const checked = Boolean(thermal[item.key as keyof ThermalSettings]);
                        return (
                          <label
                            key={item.key}
                            className={`flex items-center justify-between rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                              checked
                                ? "border-emerald-300 bg-emerald-50/40 text-zinc-900"
                                : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                            }`}
                          >
                            <span className="font-medium">{item.label}</span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setThermal({ ...thermal, [item.key]: e.target.checked })
                              }
                              className="h-4 w-4 accent-emerald-600 rounded cursor-pointer"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Auto-print toggle */}
                  <label className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="font-semibold text-zinc-800">Auto-print thermal receipt on POS bill settle</div>
                      <div className="text-[11px] text-zinc-500">
                        Automatically sends ESC/POS receipt to connected printer when settling a bill
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={thermal.autoPrintOnSettle}
                      onChange={(e) => setThermal({ ...thermal, autoPrintOnSettle: e.target.checked })}
                      className="h-4 w-4 accent-emerald-600 rounded cursor-pointer"
                    />
                  </label>

                  {/* Footer Copy */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1.5">Footer Greeting</label>
                      <input
                        type="text"
                        value={thermal.footerGreeting}
                        onChange={(e) => setThermal({ ...thermal, footerGreeting: e.target.value })}
                        placeholder="THANK YOU FOR YOUR VISIT!"
                        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1.5">Terminal Footer Tag</label>
                      <input
                        type="text"
                        value={thermal.terminalTag}
                        onChange={(e) => setThermal({ ...thermal, terminalTag: e.target.value })}
                        placeholder="*** MADHU CREATIONS POS ***"
                        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-zinc-700 mb-1.5">Exchange / Return Policy Note</label>
                    <input
                      type="text"
                      value={thermal.returnPolicy}
                      onChange={(e) => setThermal({ ...thermal, returnPolicy: e.target.value })}
                      placeholder="Goods once sold can be exchanged within 7 days with original receipt."
                      className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Save Bar */}
              <div className="border-t border-zinc-100 bg-zinc-50/70 px-6 py-4 flex items-center justify-between">
                <span className="text-[11px] text-zinc-500">
                  Applies to WebUSB, Web Bluetooth, and browser thermal prints.
                </span>
                <button
                  type="submit"
                  disabled={savingTab === "thermal" || !isEditable}
                  className="flex items-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {savingTab === "thermal" ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{savingTab === "thermal" ? "Saving..." : "Save"}</span>
                </button>
              </div>
            </div>

            {/* Right Column: Live Thermal Print Preview */}
            <div className="rounded-2xl border border-zinc-200 bg-white shadow-xs p-5 h-fit">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800">
                  <Receipt className="h-4 w-4 text-emerald-600" />
                  <span>Live Thermal Print Preview</span>
                </div>
                <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-mono text-zinc-600">
                  {thermal.paperWidth}
                </span>
              </div>

              <div
                className={`mx-auto rounded-lg border border-dashed border-zinc-300 bg-zinc-50/80 p-4 font-mono text-[10px] text-zinc-800 leading-relaxed ${
                  thermal.paperWidth === "58mm" ? "max-w-[230px]" : "max-w-[300px]"
                }`}
              >
                <div className="text-center space-y-0.5">
                  <div className="text-xs font-extrabold tracking-wide uppercase">{previewTitle}</div>
                  {thermal.showTagline && profile.tagline && (
                    <div className="text-[9px] text-zinc-500 uppercase">{profile.tagline}</div>
                  )}
                  {thermal.showAddress && previewAddress && (
                    <div className="text-[9px] text-zinc-600">{previewAddress}</div>
                  )}
                  {thermal.showMobile && profile.mobile && (
                    <div className="text-[9px]">Ph: {profile.mobile}</div>
                  )}
                  {thermal.showEmail && profile.email && (
                    <div className="text-[9px]">Email: {profile.email}</div>
                  )}
                  {thermal.showGstNumber && profile.gstNumber && (
                    <div className="text-[9px] font-semibold">GSTIN: {profile.gstNumber}</div>
                  )}
                </div>

                <div className="border-t border-dashed border-zinc-400 my-2" />
                <div className="flex justify-between text-[9px]">
                  <span>Bill: {invoice.invoicePrefix || "MC-"}2612-1042</span>
                  <span>02/12/2026</span>
                </div>
                {thermal.showCustomerDetails && (
                  <div className="text-[9px] mt-0.5">Cust: Walk-in Retail Buyer</div>
                )}

                <div className="border-t border-dashed border-zinc-400 my-2" />
                <div className="flex justify-between font-bold text-[9px]">
                  <span>ITEM</span>
                  <span>QTY / AMT</span>
                </div>
                <div className="mt-1">
                  <div className="flex justify-between">
                    <span className="font-semibold">Silk Saree Classic</span>
                    <span>1 x 1,499.00</span>
                  </div>
                  {(thermal.showItemBarcode || thermal.showStaffName) && (
                    <div className="text-[8px] text-zinc-500">
                      {thermal.showItemBarcode ? "BC: 89012345 " : ""}
                      {thermal.showStaffName ? "Staff: Anita" : ""}
                    </div>
                  )}
                </div>

                <div className="border-t border-dashed border-zinc-400 my-2" />
                {thermal.showTaxBreakdown && (
                  <div className="flex justify-between text-[9px]">
                    <span>GST (Included):</span>
                    <span>Rs.71.38</span>
                  </div>
                )}
                <div className="flex justify-between text-xs font-extrabold border-t border-zinc-800 pt-1 mt-1">
                  <span>NET PAYABLE:</span>
                  <span>Rs.1499.00</span>
                </div>

                {thermal.showPaymentMode && (
                  <>
                    <div className="border-t border-dashed border-zinc-400 my-2" />
                    <div className="text-[9px]">Payment Mode: UPI</div>
                  </>
                )}

                <div className="border-t border-dashed border-zinc-400 my-2" />
                <div className="text-center text-[9px] space-y-0.5">
                  <div className="font-bold">{thermal.footerGreeting || "THANK YOU!"}</div>
                  <div className="text-[8px] text-zinc-500">{thermal.returnPolicy}</div>
                  <div className="text-[8px] text-zinc-500 pt-0.5">{thermal.terminalTag}</div>
                </div>
              </div>
            </div>
          </form>
        )}

        {/* ================= TAB 3: INVOICE ================= */}
        {activeTab === "invoice" && (
          <form
            onSubmit={handleSaveInvoice}
            className="rounded-2xl border border-zinc-200 bg-white shadow-xs overflow-hidden"
          >
            <div className="border-b border-zinc-100 px-6 py-4 bg-zinc-50/60 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">A4 Invoice Configuration</h2>
                  <p className="text-xs text-zinc-500">
                    Customize numbering prefix, GST labels, bank details, display blocks, and terms on A4 invoices
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-zinc-700">
                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                A4 Portrait
              </span>
            </div>

            <div className="p-6 space-y-6 text-xs">
              {/* General Invoice Fields */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Invoice Heading</label>
                  <input
                    type="text"
                    value={invoice.invoiceHeading}
                    onChange={(e) => setInvoice({ ...invoice, invoiceHeading: e.target.value })}
                    placeholder="TAX INVOICE"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Bill / Invoice Prefix</label>
                  <input
                    type="text"
                    value={invoice.invoicePrefix}
                    onChange={(e) => setInvoice({ ...invoice, invoicePrefix: e.target.value })}
                    placeholder="MC-"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">GST Breakdown Label</label>
                  <input
                    type="text"
                    value={invoice.gstLabel}
                    onChange={(e) => setInvoice({ ...invoice, gstLabel: e.target.value })}
                    placeholder="GST (CGST 9% + SGST 9%)"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Invoice Subtitle</label>
                  <input
                    type="text"
                    value={invoice.subtitle}
                    onChange={(e) => setInvoice({ ...invoice, subtitle: e.target.value })}
                    placeholder="Premium Retail Solutions & Fashion Hub"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Default Store Label</label>
                  <input
                    type="text"
                    value={invoice.defaultStoreLabel}
                    onChange={(e) => setInvoice({ ...invoice, defaultStoreLabel: e.target.value })}
                    placeholder="Main Branch"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Terminal / Counter Name</label>
                  <input
                    type="text"
                    value={invoice.terminalName}
                    onChange={(e) => setInvoice({ ...invoice, terminalName: e.target.value })}
                    placeholder="Counter #01"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Invoice Section Visibility Toggles */}
              <div>
                <label className="block font-semibold text-zinc-700 mb-2">
                  Invoice Sections & Columns to Display
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { key: "showGstNumber", label: "Business GSTIN & State" },
                    { key: "showEmailAndPhone", label: "Business Email & Contact" },
                    { key: "showAddress", label: "Business Store Address" },
                    { key: "showCustomerDetails", label: "Billed To (Customer Box)" },
                    { key: "showBarcodeAndSku", label: "Item Barcode & SKU" },
                    { key: "showStaffAttribution", label: "Attributed Staff Name" },
                    { key: "showDiscountColumn", label: "Discount Column" },
                    { key: "showBankDetails", label: "Bank & UPI Payment Details" },
                    { key: "showSignatory", label: "Authorized Signatory Block" },
                  ].map((item) => {
                    const checked = Boolean(invoice[item.key as keyof InvoiceSettings]);
                    return (
                      <label
                        key={item.key}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                          checked
                            ? "border-emerald-300 bg-emerald-50/40 text-zinc-900"
                            : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        <span className="font-medium">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setInvoice({ ...invoice, [item.key]: e.target.checked })
                          }
                          className="h-4 w-4 accent-emerald-600 rounded cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Bank & UPI Details */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-3">
                <div className="font-semibold text-zinc-800">
                  Bank & UPI Details (shown when &ldquo;Bank &amp; UPI Payment Details&rdquo; is enabled)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">Bank Name</label>
                    <input
                      type="text"
                      value={invoice.bankName}
                      onChange={(e) => setInvoice({ ...invoice, bankName: e.target.value })}
                      placeholder="HDFC Bank"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">Account Number</label>
                    <input
                      type="text"
                      value={invoice.accountNumber}
                      onChange={(e) => setInvoice({ ...invoice, accountNumber: e.target.value })}
                      placeholder="50200012345678"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">IFSC Code</label>
                    <input
                      type="text"
                      value={invoice.ifscCode}
                      onChange={(e) => setInvoice({ ...invoice, ifscCode: e.target.value.toUpperCase() })}
                      placeholder="HDFC0001234"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-mono uppercase text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">Merchant UPI ID</label>
                    <input
                      type="text"
                      value={invoice.upiId}
                      onChange={(e) => setInvoice({ ...invoice, upiId: e.target.value })}
                      placeholder="madhucreations@okhdfcbank"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Signatory & Terms */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block font-semibold text-zinc-700 mb-1.5">
                    Terms &amp; Conditions (one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={invoice.termsAndConditions}
                    onChange={(e) => setInvoice({ ...invoice, termsAndConditions: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1.5">Signatory Label</label>
                  <input
                    type="text"
                    value={invoice.signatoryLabel}
                    onChange={(e) => setInvoice({ ...invoice, signatoryLabel: e.target.value })}
                    placeholder="Authorized Signatory"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    Displayed below the signature line at the bottom right of printed A4 invoices.
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="border-t border-zinc-100 bg-zinc-50/70 px-6 py-4 flex items-center justify-between">
              <span className="text-[11px] text-zinc-500">
                Changes immediately apply to all future A4 invoice prints &amp; bill numbers.
              </span>
              <button
                type="submit"
                disabled={savingTab === "invoice" || !isEditable}
                className="flex items-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingTab === "invoice" ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savingTab === "invoice" ? "Saving..." : "Save"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
