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
import {
  DEFAULT_STORE_SETTINGS,
  formatBusinessAddressLine,
  mergeStoreSettings,
  type InvoiceSettings,
  type PosSettings,
  type ProfileSettings,
  type StoreSettings,
  type ThermalSettings,
} from "./storeSettingsTypes";

export {
  DEFAULT_STORE_SETTINGS,
  formatBusinessAddressLine,
  type AutoCutterAction,
  type InvoiceSettings,
  type PaperWidth,
  type PosSettings,
  type ProfileSettings,
  type StoreSettings,
  type ThermalSettings,
};

const STORAGE_KEY = "madhu_creations_store_settings_v1";
const FIRESTORE_COLLECTION = "settings";
const FIRESTORE_DOC_ID = "businessConfig";

const mergeSettings = mergeStoreSettings;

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

export async function savePosSettings(pos: PosSettings): Promise<StoreSettings> {
  return persistSettings({
    ...cachedSettings,
    pos: {
      staffMaxDiscountPercent: pos.staffMaxDiscountPercent,
      staffMaxDiscountAmount: pos.staffMaxDiscountAmount,
    },
  });
}
