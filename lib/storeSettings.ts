"use client";

import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import {
  AutoCutterAction,
  PaperWidth,
  setAutoCutter,
  setAutoPrintOnSettle,
  setPaperWidth,
} from "./thermalPrinter";

export interface ProfileSettings {
  businessName: string;
  tagline: string;
  mobile: string;
  email: string;
  gstNumber: string;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
}

export interface ThermalSettings {
  paperWidth: PaperWidth;
  autoCutter: AutoCutterAction;
  autoPrintOnSettle: boolean;
  logoUrl: string;
  showLogo: boolean;
  headerTitle: string;
  showTagline: boolean;
  showAddress: boolean;
  showMobile: boolean;
  showEmail: boolean;
  showGstNumber: boolean;
  showCustomerDetails: boolean;
  showItemBarcode: boolean;
  showStaffName: boolean;
  showTaxBreakdown: boolean;
  showPaymentMode: boolean;
  footerGreeting: string;
  returnPolicy: string;
  terminalTag: string;
}

export interface InvoiceSettings {
  invoiceHeading: string;
  invoicePrefix: string;
  subtitle: string;
  gstLabel: string;
  terminalName: string;
  defaultStoreLabel: string;
  showGstNumber: boolean;
  showEmailAndPhone: boolean;
  showAddress: boolean;
  showCustomerDetails: boolean;
  showBarcodeAndSku: boolean;
  showStaffAttribution: boolean;
  showDiscountColumn: boolean;
  showBankDetails: boolean;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  showSignatory: boolean;
  signatoryLabel: string;
  termsAndConditions: string;
}

export interface StoreSettings {
  profile: ProfileSettings;
  thermal: ThermalSettings;
  invoice: InvoiceSettings;
  updatedAt?: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  profile: {
    businessName: "Madhu Creations",
    tagline: "Fashion & Apparel Superstore",
    mobile: "+91 9618123450",
    email: "support@madhucreations.com",
    gstNumber: "36ABCDE1234F1Z5",
    address: "Main Road, Retail Outlet",
    city: "Secunderabad",
    state: "Telangana",
    stateCode: "36",
    pincode: "500003",
  },
  thermal: {
    paperWidth: "80mm",
    autoCutter: "full",
    autoPrintOnSettle: false,
    logoUrl: "",
    showLogo: true,
    headerTitle: "",
    showTagline: true,
    showAddress: true,
    showMobile: true,
    showEmail: false,
    showGstNumber: true,
    showCustomerDetails: true,
    showItemBarcode: true,
    showStaffName: true,
    showTaxBreakdown: true,
    showPaymentMode: true,
    footerGreeting: "THANK YOU FOR YOUR VISIT!",
    returnPolicy: "Goods once sold can be exchanged within 7 days with original receipt.",
    terminalTag: "*** MADHU CREATIONS POS ***",
  },
  invoice: {
    invoiceHeading: "TAX INVOICE",
    invoicePrefix: "MC-",
    subtitle: "Premium Retail Solutions & Fashion Hub",
    gstLabel: "GST (CGST 9% + SGST 9%)",
    terminalName: "Counter #01",
    defaultStoreLabel: "Main Branch",
    showGstNumber: true,
    showEmailAndPhone: true,
    showAddress: true,
    showCustomerDetails: true,
    showBarcodeAndSku: true,
    showStaffAttribution: true,
    showDiscountColumn: true,
    showBankDetails: false,
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    upiId: "",
    showSignatory: true,
    signatoryLabel: "Authorized Signatory",
    termsAndConditions:
      "1. Goods once sold can be exchanged within 7 days in original condition.\n2. Please preserve this tax invoice for warranty and exchange purposes.\n3. All disputes subject to Secunderabad / Hyderabad jurisdiction.",
  },
};

const STORAGE_KEY = "madhu_creations_store_settings_v1";
const FIRESTORE_COLLECTION = "settings";
const FIRESTORE_DOC_ID = "businessConfig";

function mergeSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  if (!raw) return structuredClone(DEFAULT_STORE_SETTINGS);
  return {
    profile: { ...DEFAULT_STORE_SETTINGS.profile, ...(raw.profile || {}) },
    thermal: { ...DEFAULT_STORE_SETTINGS.thermal, ...(raw.thermal || {}) },
    invoice: { ...DEFAULT_STORE_SETTINGS.invoice, ...(raw.invoice || {}) },
    updatedAt: raw.updatedAt,
  };
}

function loadFromLocalStorage(): StoreSettings {
  if (typeof window === "undefined") return structuredClone(DEFAULT_STORE_SETTINGS);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STORE_SETTINGS);
    return mergeSettings(JSON.parse(raw) as Partial<StoreSettings>);
  } catch {
    return structuredClone(DEFAULT_STORE_SETTINGS);
  }
}

function saveToLocalStorage(settings: StoreSettings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function syncHardwarePreferences(thermal: ThermalSettings) {
  if (typeof window === "undefined") return;
  setPaperWidth(thermal.paperWidth);
  setAutoCutter(thermal.autoCutter);
  setAutoPrintOnSettle(thermal.autoPrintOnSettle);
}

let cachedSettings: StoreSettings = loadFromLocalStorage();
let firestoreLoaded = false;
const listeners = new Set<(s: StoreSettings) => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn(cachedSettings));
}

export function getStoreSettings(): StoreSettings {
  return cachedSettings;
}

export function subscribeStoreSettings(listener: (s: StoreSettings) => void): () => void {
  listeners.add(listener);
  listener(cachedSettings);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadStoreSettingsFromFirestore(force = false): Promise<StoreSettings> {
  if (firestoreLoaded && !force) return cachedSettings;

  try {
    const ref = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      cachedSettings = mergeSettings(snap.data() as Partial<StoreSettings>);
      saveToLocalStorage(cachedSettings);
      syncHardwarePreferences(cachedSettings.thermal);
      notifyListeners();
    }
    firestoreLoaded = true;
  } catch (err) {
    console.warn("Could not load settings from Firestore, using local cache:", err);
  }
  return cachedSettings;
}

async function persistSettings(next: StoreSettings): Promise<StoreSettings> {
  const withTimestamp: StoreSettings = {
    ...next,
    updatedAt: new Date().toISOString(),
  };

  cachedSettings = withTimestamp;
  saveToLocalStorage(withTimestamp);
  syncHardwarePreferences(withTimestamp.thermal);
  notifyListeners();

  try {
    const ref = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);
    await setDoc(ref, withTimestamp, { merge: true });
  } catch (err) {
    console.error("Failed to save settings to Firestore:", err);
    throw err;
  }

  return withTimestamp;
}

export async function saveProfileSettings(profile: ProfileSettings): Promise<StoreSettings> {
  return persistSettings({
    ...cachedSettings,
    profile: { ...profile },
  });
}

export async function saveThermalSettings(thermal: ThermalSettings): Promise<StoreSettings> {
  return persistSettings({
    ...cachedSettings,
    thermal: { ...thermal },
  });
}

export async function saveInvoiceSettings(invoice: InvoiceSettings): Promise<StoreSettings> {
  return persistSettings({
    ...cachedSettings,
    invoice: { ...invoice },
  });
}

export function formatBusinessAddressLine(profile: ProfileSettings): string {
  const parts = [profile.address, profile.city, profile.state].map((p) => p?.trim()).filter(Boolean);
  const base = parts.join(", ");
  return profile.pincode?.trim() ? `${base} - ${profile.pincode.trim()}` : base;
}
