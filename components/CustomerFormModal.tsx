"use client";

import { useEffect, useMemo, useState } from "react";
import { addDoc, collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { CustomerItem } from "./CustomersView";
import {
  AlertCircle,
  Building2,
  Calendar,
  Check,
  CreditCard,
  Info,
  Phone,
  RefreshCw,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";

export const PLACE_OF_SUPPLY_OPTIONS = [
  { code: "37", name: "37-Andhra Pradesh" },
  { code: "36", name: "36-Telangana" },
  { code: "29", name: "29-Karnataka" },
  { code: "33", name: "33-Tamil Nadu" },
  { code: "27", name: "27-Maharashtra" },
  { code: "07", name: "07-Delhi" },
  { code: "32", name: "32-Kerala" },
  { code: "24", name: "24-Gujarat" },
  { code: "19", name: "19-West Bengal" },
  { code: "08", name: "08-Rajasthan" },
  { code: "09", name: "09-Uttar Pradesh" },
  { code: "23", name: "23-Madhya Pradesh" },
  { code: "21", name: "21-Odisha" },
  { code: "03", name: "03-Punjab" },
  { code: "06", name: "06-Haryana" },
  { code: "10", name: "10-Bihar" },
  { code: "30", name: "30-Goa" },
  { code: "02", name: "02-Himachal Pradesh" },
  { code: "01", name: "01-Jammu and Kashmir" },
  { code: "05", name: "05-Uttarakhand" },
  { code: "18", name: "18-Assam" },
  { code: "11", name: "11-Sikkim" },
  { code: "12", name: "12-Arunachal Pradesh" },
  { code: "13", name: "13-Nagaland" },
  { code: "14", name: "14-Manipur" },
  { code: "15", name: "15-Mizoram" },
  { code: "16", name: "16-Tripura" },
  { code: "17", name: "17-Meghalaya" },
  { code: "20", name: "20-Jharkhand" },
  { code: "22", name: "22-Chhattisgarh" },
  { code: "31", name: "31-Lakshadweep" },
  { code: "34", name: "34-Puducherry" },
  { code: "35", name: "35-Andaman and Nicobar Islands" },
  { code: "38", name: "38-Ladakh" },
  { code: "96", name: "96-Foreign Country" },
  { code: "97", name: "97-Other Territory" },
];

export const COMMON_CITIES = [
  "VIJAYAWADA",
  "HYDERABAD",
  "GUNTUR",
  "VISAKHAPATNAM",
  "RAJAHMUNDRY",
  "TIRUPATI",
  "NELLORE",
  "KURNOOL",
  "KAKINADA",
  "WARANGAL",
  "BANGALORE",
  "CHENNAI",
  "MUMBAI",
  "DELHI",
];

export const CUSTOMER_GROUPS = [
  "General Retail",
  "Privilege / VIP",
  "Wholesale / Trader",
  "Corporate / Institutional",
  "Staff / Internal",
  "Walk-in",
];

export const CUSTOMER_CLASSIFICATIONS = [
  "Regular",
  "Gold Tier",
  "Silver Tier",
  "Platinum Tier",
  "First-time Buyer",
  "Credit Customer",
];

export function getDefaultCustomerFormData(): Omit<CustomerItem, "id"> {
  const today =
    typeof window !== "undefined" ? new Date().toISOString().split("T")[0] : "2026-10-06";
  return {
    customerCode: "",
    customerName: "",
    hasBirthDate: false,
    birthDate: today,
    hasAnniversary: false,
    anniversary: today,
    city: "VIJAYAWADA",
    cardNo: "",
    validity: "2500-01-01",
    mobile: "",
    address: "",
    entryDate: today,
    pin: "",
    email: "",
    tin: "",
    branch: "MADHU CREATIONS",
    ledger: "SUNDRY DEBTORS",
    stopCredit: false,
    opCreditBalance: 0,
    creditDays: 0,
    creditLimit: 0,
    group: "General Retail",
    classification: "Regular",
    landLine: "",
    billCycle: 1,
    opSales: 0,
    remarks: "",
    gstNo: "",
    placeOfSupply: "37-Andhra Pradesh",
    discountPercent: 0,
    applyDiscountOnNonDisc: false,
    inactive: false,
    blockTSMS: false,
    blockPSMS: false,
    blockWA: false,
    dontFollowup: false,
  };
}

export function generateCustomerCode(prefix = "MC"): string {
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}${randomNum}`;
}

interface CustomerFormModalProps {
  isOpen: boolean;
  mode: "add" | "edit";
  initialCustomer?: CustomerItem | null;
  prefillQuery?: string;
  existingCustomers: CustomerItem[];
  storeOptions?: string[];
  onClose: () => void;
  onSaved: (customer: CustomerItem, mode: "add" | "edit") => void;
  onError?: (message: string) => void;
}

export default function CustomerFormModal(props: CustomerFormModalProps) {
  if (!props.isOpen) return null;
  const formKey = `${props.mode}-${props.initialCustomer?.id || "new"}-${props.prefillQuery || ""}`;
  return <CustomerFormModalInner key={formKey} {...props} />;
}

function buildInitialCustomerFormData(
  mode: "add" | "edit",
  initialCustomer?: CustomerItem | null,
  prefillQuery = ""
): Omit<CustomerItem, "id"> {
  const today = new Date().toISOString().split("T")[0];
  if (mode === "edit" && initialCustomer) {
    return {
      customerCode: initialCustomer.customerCode,
      customerName: initialCustomer.customerName,
      hasBirthDate: initialCustomer.hasBirthDate,
      birthDate: initialCustomer.birthDate || today,
      hasAnniversary: initialCustomer.hasAnniversary,
      anniversary: initialCustomer.anniversary || today,
      city: initialCustomer.city || "VIJAYAWADA",
      cardNo: initialCustomer.cardNo || "",
      validity: initialCustomer.validity || "2500-01-01",
      mobile: initialCustomer.mobile || "",
      address: initialCustomer.address || "",
      entryDate: initialCustomer.entryDate || today,
      pin: initialCustomer.pin || "",
      email: initialCustomer.email || "",
      tin: initialCustomer.tin || "",
      branch: initialCustomer.branch || "MADHU CREATIONS",
      ledger: initialCustomer.ledger || "SUNDRY DEBTORS",
      stopCredit: initialCustomer.stopCredit || false,
      opCreditBalance: initialCustomer.opCreditBalance || 0,
      creditDays: initialCustomer.creditDays || 0,
      creditLimit: initialCustomer.creditLimit || 0,
      group: initialCustomer.group || "General Retail",
      classification: initialCustomer.classification || "Regular",
      landLine: initialCustomer.landLine || "",
      billCycle: initialCustomer.billCycle || 1,
      opSales: initialCustomer.opSales || 0,
      remarks: initialCustomer.remarks || "",
      gstNo: initialCustomer.gstNo || "",
      placeOfSupply: initialCustomer.placeOfSupply || "37-Andhra Pradesh",
      discountPercent: initialCustomer.discountPercent || 0,
      applyDiscountOnNonDisc: initialCustomer.applyDiscountOnNonDisc || false,
      inactive: initialCustomer.inactive || false,
      blockTSMS: initialCustomer.blockTSMS || false,
      blockPSMS: initialCustomer.blockPSMS || false,
      blockWA: initialCustomer.blockWA || false,
      dontFollowup: initialCustomer.dontFollowup || false,
    };
  }

  const fresh = getDefaultCustomerFormData();
  fresh.customerCode = generateCustomerCode("MC");
  fresh.birthDate = today;
  fresh.anniversary = today;
  fresh.entryDate = today;

  const trimmed = prefillQuery.trim();
  if (trimmed) {
    if (/^[+\d\s-]+$/.test(trimmed) && /\d/.test(trimmed)) {
      fresh.mobile = trimmed;
    } else {
      fresh.customerName = trimmed;
    }
  }
  return fresh;
}

function CustomerFormModalInner({
  mode,
  initialCustomer,
  prefillQuery = "",
  existingCustomers,
  storeOptions: providedStoreOptions,
  onClose,
  onSaved,
  onError,
}: CustomerFormModalProps) {
  const [formData, setFormData] = useState<Omit<CustomerItem, "id">>(() =>
    buildInitialCustomerFormData(mode, initialCustomer, prefillQuery)
  );
  const [fetchedStoreOptions, setFetchedStoreOptions] = useState<string[]>(["MADHU CREATIONS"]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const storeOptions =
    providedStoreOptions && providedStoreOptions.length > 0
      ? providedStoreOptions
      : fetchedStoreOptions;

  useEffect(() => {
    if (providedStoreOptions && providedStoreOptions.length > 0) return;

    let cancelled = false;
    async function loadStores() {
      try {
        const snap = await getDocs(collection(db, "stores"));
        const names: string[] = [];
        snap.forEach((d) => {
          const sName = d.data().name;
          if (sName && !names.includes(sName)) names.push(sName);
        });
        if (!cancelled && names.length > 0) {
          setFetchedStoreOptions(Array.from(new Set(["MADHU CREATIONS", ...names])));
        }
      } catch {
        // Fallback to default branch option
      }
    }
    loadStores();
    return () => {
      cancelled = true;
    };
  }, [providedStoreOptions]);

  const similarNames = useMemo(() => {
    const queryName = formData.customerName.trim().toLowerCase();
    if (!queryName || queryName.length < 2) return [];

    return existingCustomers
      .filter((c) => {
        if (mode === "edit" && initialCustomer && c.id === initialCustomer.id) return false;
        const name = c.customerName.toLowerCase();
        return name.includes(queryName) || queryName.includes(name);
      })
      .slice(0, 10);
  }, [formData.customerName, existingCustomers, mode, initialCustomer]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.customerName.trim()) {
      setFormError("Please enter the customer name");
      return;
    }
    if (!formData.customerCode.trim()) {
      setFormError("Please specify or generate a customer code");
      return;
    }

    setSaving(true);
    setFormError("");

    try {
      if (mode === "add") {
        const payload = {
          ...formData,
          customerCode: formData.customerCode.trim().toUpperCase(),
          customerName: formData.customerName.trim(),
          mobile: formData.mobile.trim() || "—",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        const docRef = await addDoc(collection(db, "customers"), payload);
        onSaved({ id: docRef.id, ...payload }, "add");
      } else if (mode === "edit" && initialCustomer) {
        const payload = {
          ...formData,
          customerCode: formData.customerCode.trim().toUpperCase(),
          customerName: formData.customerName.trim(),
          mobile: formData.mobile.trim() || "—",
          updatedAt: new Date().toISOString(),
        };

        await updateDoc(doc(db, "customers", initialCustomer.id), payload);
        onSaved({ ...initialCustomer, ...payload }, "edit");
      }
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save customer";
      setFormError(msg);
      if (onError) onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-50 animate-in fade-in duration-150">
      {/* Modal Header */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-3.5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-zinc-900 tracking-tight flex items-center gap-2">
              {mode === "add"
                ? "Add New Customer"
                : `Edit Customer: ${formData.customerName || formData.customerCode}`}
              {formData.customerCode && (
                <span className="rounded bg-zinc-100 border border-zinc-200 font-mono text-xs px-2 py-0.5 text-zinc-700 font-semibold">
                  {formData.customerCode}
                </span>
              )}
            </h2>
            <p className="text-xs text-zinc-500">
              Configure member profile, contact, credit limits, sales ledger, and communication preferences
            </p>
          </div>
        </div>

        {/* Quick header actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 transition-colors cursor-pointer"
          >
            Close (Esc)
          </button>
          <button
            type="button"
            onClick={(e) => handleSubmit(e)}
            disabled={saving || !formData.customerName.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0d603a] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>{saving ? "Saving Customer..." : mode === "add" ? "Save Customer" : "Update Customer"}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 transition-colors cursor-pointer ml-1"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Form Scroll Area */}
      <div className="flex-1 overflow-y-auto p-6">
        <form onSubmit={handleSubmit} className="max-w-7xl mx-auto space-y-6">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* LEFT COLUMN */}
            <div className="space-y-6">
              {/* Basic & Contact Information */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4">
                <div className="border-b border-zinc-100 pb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                      General Profile & Contact Details
                    </h3>
                  </div>
                  <span className="text-[10px] text-zinc-400">Required fields marked with *</span>
                </div>

                {/* Customer Code & Generate Code */}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Customer Code <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="e.g. MC8539"
                      value={formData.customerCode}
                      onChange={(e) => setFormData({ ...formData, customerCode: e.target.value.toUpperCase() })}
                      className="flex-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono font-semibold text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 uppercase"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, customerCode: generateCustomerCode("MC") })}
                      className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 hover:bg-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Generate Code</span>
                    </button>
                  </div>
                </div>

                {/* Customer Name */}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Customer Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. VENKATESWARA RAO, ANANYA SHARMA"
                    value={formData.customerName}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    required
                    autoFocus
                  />
                </div>

                {/* BirthDate & Anniversary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/50 p-2.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.hasBirthDate}
                          onChange={(e) => setFormData({ ...formData, hasBirthDate: e.target.checked })}
                          className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>BirthDate</span>
                      </label>
                      <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                    </div>
                    <input
                      type="date"
                      value={formData.birthDate || ""}
                      onChange={(e) => setFormData({ ...formData, birthDate: e.target.value })}
                      disabled={!formData.hasBirthDate}
                      className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-800 disabled:opacity-40 disabled:bg-zinc-100"
                    />
                  </div>

                  <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/50 p-2.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.hasAnniversary}
                          onChange={(e) => setFormData({ ...formData, hasAnniversary: e.target.checked })}
                          className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>Anniversary</span>
                      </label>
                      <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                    </div>
                    <input
                      type="date"
                      value={formData.anniversary || ""}
                      onChange={(e) => setFormData({ ...formData, anniversary: e.target.value })}
                      disabled={!formData.hasAnniversary}
                      className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-800 disabled:opacity-40 disabled:bg-zinc-100"
                    />
                  </div>
                </div>

                {/* City */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-zinc-700">City</label>
                    <span className="text-[10px] text-zinc-400">Select or enter custom</span>
                  </div>
                  <input
                    list="modal-city-suggestions"
                    type="text"
                    placeholder="e.g. VIJAYAWADA"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value.toUpperCase() })}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 uppercase"
                  />
                  <datalist id="modal-city-suggestions">
                    {COMMON_CITIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                {/* CardNo & Validity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">CardNo</label>
                    <input
                      type="text"
                      placeholder="e.g. GOLD-8539, 102938"
                      value={formData.cardNo}
                      onChange={(e) => setFormData({ ...formData, cardNo: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Validity</label>
                    <input
                      type="date"
                      value={formData.validity || "2500-01-01"}
                      onChange={(e) => setFormData({ ...formData, validity: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Mobile */}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Mobile Number</label>
                  <div className="relative">
                    <Phone className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="tel"
                      placeholder="e.g. +91 98765 43210"
                      value={formData.mobile}
                      onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Address */}
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Address</label>
                  <textarea
                    rows={2}
                    placeholder="Street, door no, landmark, locality..."
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {/* EntryDate & Pin */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">EntryDate</label>
                    <input
                      type="date"
                      value={formData.entryDate || ""}
                      onChange={(e) => setFormData({ ...formData, entryDate: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Pin Code</label>
                    <input
                      type="text"
                      placeholder="e.g. 520001"
                      maxLength={6}
                      value={formData.pin}
                      onChange={(e) => setFormData({ ...formData, pin: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Email & TIN */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Email</label>
                    <input
                      type="email"
                      placeholder="customer@email.com"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">TIN</label>
                    <input
                      type="text"
                      placeholder="Tax Identification Number"
                      value={formData.tin}
                      onChange={(e) => setFormData({ ...formData, tin: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Branch & Ledger */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Branch</label>
                    <select
                      value={formData.branch}
                      onChange={(e) => setFormData({ ...formData, branch: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 bg-white focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      {storeOptions.map((store) => (
                        <option key={store} value={store}>
                          {store}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Ledger</label>
                    <input
                      type="text"
                      placeholder="e.g. SUNDRY DEBTORS"
                      value={formData.ledger}
                      onChange={(e) => setFormData({ ...formData, ledger: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Credit & Financial Khata Terms */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4">
                <div className="border-b border-zinc-100 pb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                      Credit & Financial Khata Terms
                    </h3>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.stopCredit}
                      onChange={(e) => setFormData({ ...formData, stopCredit: e.target.checked })}
                      className="rounded border-rose-300 text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>Stop Credit</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Op Credit Balance</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-mono">
                        ₹
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={formData.opCreditBalance}
                        onChange={(e) =>
                          setFormData({ ...formData, opCreditBalance: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full pl-6 pr-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Credit Days</label>
                    <input
                      type="number"
                      value={formData.creditDays}
                      onChange={(e) =>
                        setFormData({ ...formData, creditDays: parseInt(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Credit Limit</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-mono">
                        ₹
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={formData.creditLimit}
                        onChange={(e) =>
                          setFormData({ ...formData, creditLimit: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full pl-6 pr-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-6">
              {/* Similar Names */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">Similar Names</h3>
                  </div>
                  <span className="text-[10px] text-zinc-400">
                    {similarNames.length} {similarNames.length === 1 ? "match" : "matches"} found
                  </span>
                </div>

                <div className="min-h-[140px] max-h-[180px] overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50/60 p-2.5 text-xs">
                  {similarNames.length > 0 ? (
                    <div className="space-y-1.5">
                      {similarNames.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between p-1.5 rounded bg-white border border-zinc-200 text-xs hover:bg-zinc-50"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-600">
                              {s.customerCode}
                            </span>
                            <span className="font-medium text-zinc-900">{s.customerName}</span>
                          </div>
                          <span className="text-[10px] text-zinc-500 font-mono">{s.mobile || s.city}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-full min-h-[110px] flex-col items-center justify-center text-zinc-400 text-center">
                      <Info className="h-4 w-4 mb-1 text-zinc-300" />
                      <span className="text-xs">
                        {formData.customerName.trim().length >= 2
                          ? "No similar names found. Customer name appears unique!"
                          : "Start typing customer name to see live duplicate warnings."}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Classification, Billing & Sales Details */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4">
                <div className="border-b border-zinc-100 pb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                      Classification, Billing & Sales Details
                    </h3>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Group</label>
                    <input
                      list="modal-customer-groups"
                      type="text"
                      placeholder="e.g. General Retail"
                      value={formData.group}
                      onChange={(e) => setFormData({ ...formData, group: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                    <datalist id="modal-customer-groups">
                      {CUSTOMER_GROUPS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Classification</label>
                    <input
                      list="modal-customer-classifications"
                      type="text"
                      placeholder="e.g. Regular"
                      value={formData.classification}
                      onChange={(e) => setFormData({ ...formData, classification: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                    <datalist id="modal-customer-classifications">
                      {CUSTOMER_CLASSIFICATIONS.map((cl) => (
                        <option key={cl} value={cl} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">LandLine</label>
                  <input
                    type="tel"
                    placeholder="e.g. 0866-2489000"
                    value={formData.landLine}
                    onChange={(e) => setFormData({ ...formData, landLine: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Bill Cycle</label>
                    <input
                      type="number"
                      value={formData.billCycle}
                      onChange={(e) =>
                        setFormData({ ...formData, billCycle: parseInt(e.target.value) || 1 })
                      }
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Op Sales</label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-mono">
                        ₹
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        value={formData.opSales}
                        onChange={(e) =>
                          setFormData({ ...formData, opSales: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full pl-6 pr-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Remarks</label>
                  <textarea
                    rows={2}
                    placeholder="Special instructions, preferences, landmark..."
                    value={formData.remarks}
                    onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">GST No</label>
                    <input
                      type="text"
                      maxLength={15}
                      placeholder="e.g. 37AAAAA0000A1Z5"
                      value={formData.gstNo}
                      onChange={(e) => setFormData({ ...formData, gstNo: e.target.value.toUpperCase() })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Pl Of Supp (Place of Supply)
                    </label>
                    <select
                      value={formData.placeOfSupply}
                      onChange={(e) => setFormData({ ...formData, placeOfSupply: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 bg-white focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      {PLACE_OF_SUPPLY_OPTIONS.map((state) => (
                        <option key={state.code} value={state.name}>
                          {state.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 items-center">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Disc %</label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.01"
                        value={formData.discountPercent}
                        onChange={(e) =>
                          setFormData({ ...formData, discountPercent: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full pr-6 pl-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-mono">
                        %
                      </span>
                    </div>
                  </div>
                  <div className="sm:pt-4">
                    <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.applyDiscountOnNonDisc}
                        onChange={(e) =>
                          setFormData({ ...formData, applyDiscountOnNonDisc: e.target.checked })
                        }
                        className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>Apply Discount on Non-Disc Items</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Communication & Operational Flags */}
              <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
                <div className="border-b border-zinc-100 pb-2">
                  <h3 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                    Communication & Operational Flags
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.inactive}
                      onChange={(e) => setFormData({ ...formData, inactive: e.target.checked })}
                      className="rounded border-zinc-300 text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span className={formData.inactive ? "text-rose-600 font-semibold" : ""}>Inactive</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.blockTSMS}
                      onChange={(e) => setFormData({ ...formData, blockTSMS: e.target.checked })}
                      className="rounded border-zinc-300 text-amber-600 focus:ring-amber-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>Block T-SMS</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.blockPSMS}
                      onChange={(e) => setFormData({ ...formData, blockPSMS: e.target.checked })}
                      className="rounded border-zinc-300 text-amber-600 focus:ring-amber-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>Block P-SMS</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.blockWA}
                      onChange={(e) => setFormData({ ...formData, blockWA: e.target.checked })}
                      className="rounded border-zinc-300 text-amber-600 focus:ring-amber-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>Block WA</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.dontFollowup}
                      onChange={(e) => setFormData({ ...formData, dontFollowup: e.target.checked })}
                      className="rounded border-zinc-300 text-zinc-600 focus:ring-zinc-500 h-3.5 w-3.5 cursor-pointer"
                    />
                    <span>Dont Followup</span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Sticky Action Bar */}
          <div className="sticky bottom-0 z-20 flex items-center justify-between border-t border-zinc-200 bg-white py-3 px-4 rounded-xl shadow-md">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <span className="font-semibold text-zinc-800">
                {mode === "add" ? "New Record" : "Updating Existing Customer"}
              </span>
              <span>•</span>
              <span>Branch: {formData.branch}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !formData.customerName.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0d603a] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{saving ? "Saving..." : mode === "add" ? "Save Customer" : "Update Customer"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
