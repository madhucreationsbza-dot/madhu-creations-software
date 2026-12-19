export type PaperWidth = "80mm" | "58mm";
export type AutoCutterAction = "full" | "partial" | "none";

export interface ProfileSettings {
  businessName: string;
  tagline: string;
  logoUrl: string;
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

export interface PosSettings {
  staffMaxDiscountPercent: number | null;
  staffMaxDiscountAmount: number | null;
}

export interface StoreSettings {
  profile: ProfileSettings;
  thermal: ThermalSettings;
  invoice: InvoiceSettings;
  pos: PosSettings;
  updatedAt?: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  profile: {
    businessName: "Madhu Creations",
    tagline: "Fashion & Apparel Superstore",
    logoUrl: "",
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
  pos: {
    staffMaxDiscountPercent: null,
    staffMaxDiscountAmount: null,
  },
};

function sanitizeNullableNonNegNumber(val: unknown, maxCap?: number): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  const bounded = maxCap !== undefined ? Math.min(maxCap, num) : num;
  return Number(bounded.toFixed(2));
}

export function mergeStoreSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  if (!raw) return structuredClone(DEFAULT_STORE_SETTINGS);
  return {
    profile: { ...DEFAULT_STORE_SETTINGS.profile, ...(raw.profile || {}) },
    thermal: { ...DEFAULT_STORE_SETTINGS.thermal, ...(raw.thermal || {}) },
    invoice: { ...DEFAULT_STORE_SETTINGS.invoice, ...(raw.invoice || {}) },
    pos: {
      staffMaxDiscountPercent: sanitizeNullableNonNegNumber(raw.pos?.staffMaxDiscountPercent, 100),
      staffMaxDiscountAmount: sanitizeNullableNonNegNumber(raw.pos?.staffMaxDiscountAmount),
    },
    updatedAt: raw.updatedAt,
  };
}

export function formatBusinessAddressLine(profile: ProfileSettings): string {
  const parts = [profile.address, profile.city, profile.state].map((p) => p?.trim()).filter(Boolean);
  const base = parts.join(", ");
  return profile.pincode?.trim() ? `${base} - ${profile.pincode.trim()}` : base;
}
