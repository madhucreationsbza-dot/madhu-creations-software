"use client";

import { useEffect, useRef, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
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
  Upload,
  Image as ImageIcon,
  Trash2,
  KeyRound,
  BadgePercent,
} from "lucide-react";
import Toast, { ToastMessage } from "./Toast";
import { useAuth } from "./AuthContext";
import SearchableDropdown from "./SearchableDropdown";
import { uploadFileToImageKit } from "@/lib/employeeUtils";
import { compressImageTo60KB } from "@/lib/imageCompressor";
import {
  DEFAULT_STORE_SETTINGS,
  InvoiceSettings,
  PosSettings,
  ProfileSettings,
  ThermalSettings,
  formatBusinessAddressLine,
  getStoreSettings,
  loadStoreSettingsFromFirestore,
  saveInvoiceSettings,
  savePosSettings,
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

type SettingsTab = "profile" | "thermal" | "invoice" | "pos" | "email";

interface EmailOtpConfig {
  adminEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
}

export default function SettingsView() {
  const { canEdit, isAdmin } = useAuth();
  const isEditable = canEdit("/settings");
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");

  const [profile, setProfile] = useState<ProfileSettings>(DEFAULT_STORE_SETTINGS.profile);
  const [thermal, setThermal] = useState<ThermalSettings>(DEFAULT_STORE_SETTINGS.thermal);
  const [invoice, setInvoice] = useState<InvoiceSettings>(DEFAULT_STORE_SETTINGS.invoice);
  const [posConfig, setPosConfig] = useState<PosSettings>(DEFAULT_STORE_SETTINGS.pos);
  const [emailConfig, setEmailConfig] = useState<EmailOtpConfig>({
    adminEmail: "",
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
    smtpSecure: true,
    smtpUser: "",
    smtpPass: "",
    smtpFrom: "",
  });

  const [printerState, setPrinterState] = useState<PrinterState>(() => getPrinterState());
  const [loading, setLoading] = useState(true);
  const [savingTab, setSavingTab] = useState<SettingsTab | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Profile logo chooser state (uploads to ImageKit only on Save)
  const [pendingProfileLogoFile, setPendingProfileLogoFile] = useState<File | null>(null);
  const [profileLogoPreviewUrl, setProfileLogoPreviewUrl] = useState<string>("");
  const [uploadingProfileLogo, setUploadingProfileLogo] = useState(false);
  const profileLogoInputRef = useRef<HTMLInputElement>(null);

  // Thermal logo chooser state (uploads to ImageKit only on Save)
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string>("");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const syncFromStore = () => {
      const s = getStoreSettings();
      setProfile(s.profile);
      setThermal(s.thermal);
      setInvoice(s.invoice);
      setPosConfig(s.pos);
    };

    syncFromStore();
    const unsubSettings = subscribeStoreSettings((s) => {
      setProfile(s.profile);
      setThermal(s.thermal);
      setInvoice(s.invoice);
      setPosConfig(s.pos);
    });
    const unsubPrinter = subscribePrinterState((p) => {
      setPrinterState(p);
    });

    loadStoreSettingsFromFirestore(true).finally(() => setLoading(false));
    if (isAdmin) {
      getDoc(doc(db, "settings", "emailConfig"))
        .then((snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<EmailOtpConfig>;
            setEmailConfig({
              adminEmail: String(d.adminEmail || ""),
              smtpHost: String(d.smtpHost || "smtp.gmail.com"),
              smtpPort: Number(d.smtpPort) || 465,
              smtpSecure: d.smtpSecure !== undefined ? Boolean(d.smtpSecure) : true,
              smtpUser: String(d.smtpUser || ""),
              smtpPass: String(d.smtpPass || ""),
              smtpFrom: String(d.smtpFrom || ""),
            });
          }
        })
        .catch(() => {});
    }

    return () => {
      unsubSettings();
      unsubPrinter();
    };
  }, [isAdmin]);

  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingTab("email");
    try {
      await setDoc(
        doc(db, "settings", "emailConfig"),
        {
          adminEmail: emailConfig.adminEmail.trim(),
          smtpHost: emailConfig.smtpHost.trim() || "smtp.gmail.com",
          smtpPort: Number(emailConfig.smtpPort) || 465,
          smtpSecure: Boolean(emailConfig.smtpSecure),
          smtpUser: emailConfig.smtpUser.trim(),
          smtpPass: emailConfig.smtpPass.trim(),
          smtpFrom: emailConfig.smtpFrom.trim(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setToast({ type: "success", message: "Admin OTP & SMTP email settings saved!" });
    } catch {
      setToast({ type: "error", message: "Failed to save email settings." });
    } finally {
      setSavingTab(null);
    }
  };

  /** Validate image selection and generate a local data-URL preview before upload. */
  const readLogoSelection = (
    e: React.ChangeEvent<HTMLInputElement>,
    onValid: (file: File, previewUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setToast({ type: "error", message: "Please select a valid image file (PNG, JPG, WebP, SVG)." });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setToast({ type: "error", message: "Logo image must be under 10 MB." });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onValid(file, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  /** Compress large raster logos if needed and upload to ImageKit under /logos. */
  const uploadLogoAsset = async (file: File, prefix: string): Promise<string> => {
    let fileToUpload: File = file;
    if (file.size > 300 * 1024 && file.type !== "image/svg+xml") {
      const compressed = await compressImageTo60KB(file);
      fileToUpload = new File([compressed.blob], compressed.fileName, {
        type: compressed.blob.type || "image/webp",
      });
    }
    const ext = fileToUpload.name.split(".").pop() || "png";
    const uploaded = await uploadFileToImageKit(
      fileToUpload,
      "/logos",
      `${prefix}_${Date.now()}.${ext}`
    );
    return uploaded.url;
  };

  const handleProfileLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    readLogoSelection(e, (file, previewUrl) => {
      setPendingProfileLogoFile(file);
      setProfileLogoPreviewUrl(previewUrl);
    });
  };

  const handleRemoveProfileLogo = () => {
    setPendingProfileLogoFile(null);
    setProfileLogoPreviewUrl("");
    setProfile((prev) => ({ ...prev, logoUrl: "" }));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile.businessName.trim()) {
      setToast({ type: "error", message: "Business Name is required." });
      return;
    }

    setSavingTab("profile");
    const hadPendingLogo = Boolean(pendingProfileLogoFile);
    try {
      let nextLogoUrl = profile.logoUrl?.trim() || "";
      if (pendingProfileLogoFile) {
        setUploadingProfileLogo(true);
        nextLogoUrl = await uploadLogoAsset(pendingProfileLogoFile, "business_logo");
        setPendingProfileLogoFile(null);
        setProfileLogoPreviewUrl("");
      }

      const nextProfile: ProfileSettings = {
        ...profile,
        businessName: profile.businessName.trim(),
        logoUrl: nextLogoUrl,
        mobile: profile.mobile.trim(),
        email: profile.email.trim(),
        gstNumber: profile.gstNumber.trim().toUpperCase(),
      };
      setProfile(nextProfile);
      await saveProfileSettings(nextProfile);
      setToast({
        type: "success",
        message: hadPendingLogo
          ? "Logo uploaded to ImageKit and profile details saved!"
          : "Profile details saved successfully!",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save profile details.";
      setToast({
        type: "error",
        message: hadPendingLogo
          ? `Logo upload failed: ${msg}`
          : "Saved locally, but failed to sync with Firestore. Check connection.",
      });
    } finally {
      setUploadingProfileLogo(false);
      setSavingTab(null);
    }
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    readLogoSelection(e, (file, previewUrl) => {
      setPendingLogoFile(file);
      setLogoPreviewUrl(previewUrl);
      setThermal((prev) => ({ ...prev, showLogo: true }));
    });
  };

  const handleRemoveLogo = () => {
    setPendingLogoFile(null);
    setLogoPreviewUrl("");
    setThermal((prev) => ({ ...prev, logoUrl: "" }));
  };

  const handleSaveThermal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTab("thermal");
    const hadPendingLogo = Boolean(pendingLogoFile);

    try {
      let nextThermal: ThermalSettings = { ...thermal };

      if (pendingLogoFile) {
        setUploadingLogo(true);
        const uploadedUrl = await uploadLogoAsset(pendingLogoFile, "thermal_logo");

        nextThermal = {
          ...nextThermal,
          logoUrl: uploadedUrl,
          showLogo: true,
        };
        setThermal(nextThermal);
        setPendingLogoFile(null);
        setLogoPreviewUrl("");
      }

      await saveThermalSettings(nextThermal);
      setToast({
        type: "success",
        message: hadPendingLogo
          ? "Receipt logo uploaded to ImageKit and thermal settings saved!"
          : "Thermal printer print details saved! All thermal prints will use these settings.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save thermal settings.";
      setToast({
        type: "error",
        message: hadPendingLogo
          ? `Logo upload failed: ${msg}`
          : "Saved locally, but failed to sync with Firestore. Check connection.",
      });
    } finally {
      setUploadingLogo(false);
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

  const handleSavePosLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingTab("pos");
    try {
      const cleanPct =
        posConfig.staffMaxDiscountPercent === null
          ? null
          : Math.max(0, Math.min(100, Number(posConfig.staffMaxDiscountPercent) || 0));
      const cleanAmt =
        posConfig.staffMaxDiscountAmount === null
          ? null
          : Math.max(0, Number(posConfig.staffMaxDiscountAmount) || 0);
      await savePosSettings({
        staffMaxDiscountPercent: cleanPct,
        staffMaxDiscountAmount: cleanAmt,
      });
      setToast({
        type: "success",
        message: "POS Staff Discount Limits saved successfully!",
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
    <div className="min-h-full bg-[#f3f5f8] text-[#0f172a]">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Page Header — Classic Copper Title Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2">
        <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2 text-[11px] text-white/80 mb-0.5">
              <span>Configuration</span>
              <span className="text-white/50">/</span>
              <span className="font-medium text-white">Settings</span>
            </div>
            <h1 className="text-base font-medium tracking-tight text-white">Settings</h1>
          </div>

          {/* Connected Printer Indicator */}
          <div
            className={`flex items-center gap-2 rounded-[3px] border px-3 py-1.5 text-xs ${
              printerState.isConnected
                ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                : "border-[#d67a42] bg-[#9e4510] text-white"
            }`}
          >
            {printerState.isConnected ? (
              <>
                {printerState.method === "bluetooth" ? (
                  <Bluetooth className="h-4 w-4 text-[#157444]" />
                ) : (
                  <Usb className="h-4 w-4 text-[#157444]" />
                )}
                <div>
                  <div className="font-medium text-[#0e6b4c]">{printerState.deviceName}</div>
                  <div className="text-[10px] text-[#157444] font-mono">
                    Connected ({printerState.method === "bluetooth" ? "Web Bluetooth" : "WebUSB"})
                  </div>
                </div>
              </>
            ) : (
              <>
                <Printer className="h-4 w-4 text-white/85" />
                <div>
                  <div className="font-medium text-white">No Hardware Printer Connected</div>
                  <div className="text-[10px] text-white/75">Use Connect Printer in top header</div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Tabs Strip */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2">
        <div className="w-full flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`flex items-center gap-2 rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              activeTab === "profile"
                ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Profile Details</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("thermal")}
            className={`flex items-center gap-2 rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              activeTab === "thermal"
                ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Thermal Printer</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("invoice")}
            className={`flex items-center gap-2 rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              activeTab === "invoice"
                ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Invoice</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("pos")}
            className={`flex items-center gap-2 rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              activeTab === "pos"
                ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
            }`}
          >
            <BadgePercent className="h-3.5 w-3.5" />
            <span>POS Discount Limits</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab("email")}
              className={`flex items-center gap-2 rounded-[3px] px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                activeTab === "email"
                  ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                  : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Admin OTP &amp; Email</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab Content */}
      <div className="w-full p-4 sm:p-5">
        {loading && (
          <div className="mb-4 flex items-center gap-2 rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-2 text-xs text-[#334155]">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#15803d]" />
            <span>Syncing saved configuration from Firestore...</span>
          </div>
        )}

        {/* ================= TAB 1: PROFILE DETAILS ================= */}
        {activeTab === "profile" && (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden"
          >
            <div className="border-b border-[#60acd6] px-5 py-2.5 bg-[#83c7ed] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white text-[#0f172a] border border-[#60acd6]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-[#0f172a]">Business Profile Details</h2>
                  <p className="text-[11px] text-[#0f172a]/75">
                    Used across the application header, thermal receipts, and A4 tax invoices
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[11px] font-medium text-[#0e6b4c]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Store Profile
              </span>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Business Header Logo */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block font-medium text-[#991b1b]">Business Header Logo</label>
                    <p className="text-[11px] text-[#475569]">
                      Choose a logo image to display in the top-left header. Uploads to ImageKit when you click Save.
                    </p>
                  </div>
                  {(profileLogoPreviewUrl || profile.logoUrl) && (
                    <button
                      type="button"
                      onClick={handleRemoveProfileLogo}
                      disabled={!isEditable}
                      className="inline-flex items-center gap-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2.5 py-1 text-[11px] font-medium text-[#8b1e2b] hover:bg-[#f0cdd0] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-1.5 overflow-hidden">
                    {profileLogoPreviewUrl || profile.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profileLogoPreviewUrl || profile.logoUrl}
                        alt="Business header logo"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-[#64748b]">
                        <ImageIcon className="h-5 w-5" />
                        <span className="text-[9px] mt-0.5">No Logo</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <input
                      ref={profileLogoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleProfileLogoFileChange}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => profileLogoInputRef.current?.click()}
                        disabled={!isEditable}
                        className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-3 py-1.5 text-xs font-medium text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#157444]" />
                        <span>{profileLogoPreviewUrl || profile.logoUrl ? "Change Logo" : "Choose Logo"}</span>
                      </button>

                      {pendingProfileLogoFile && (
                        <span className="inline-flex items-center rounded-[3px] bg-[#fcf3cf] border border-[#e7ce7e] px-2.5 py-0.5 text-[10px] font-medium text-[#78350f]">
                          Selected: {pendingProfileLogoFile.name} (Click Save to upload)
                        </span>
                      )}
                      {!pendingProfileLogoFile && profile.logoUrl && (
                        <span className="inline-flex items-center rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                          Saved in ImageKit
                        </span>
                      )}
                    </div>
                    {profile.logoUrl && !pendingProfileLogoFile && (
                      <p className="text-[10px] font-mono text-[#475569] truncate" title={profile.logoUrl}>
                        {profile.logoUrl}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    Business Name <span className="text-[#991b1b]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={profile.businessName}
                    onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
                    placeholder="Madhu Creations"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    Tagline / Business Category
                  </label>
                  <input
                    type="text"
                    value={profile.tagline}
                    onChange={(e) => setProfile({ ...profile, tagline: e.target.value })}
                    placeholder="Fashion & Apparel Superstore"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-[#991b1b]" />
                      Mobile Number <span className="text-[#991b1b]">*</span>
                    </span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={profile.mobile}
                    onChange={(e) => setProfile({ ...profile, mobile: e.target.value })}
                    placeholder="+91 9618123450"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-[#991b1b]" />
                      Email Address
                    </span>
                  </label>
                  <input
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    placeholder="support@madhucreations.com"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    GST Number (GSTIN)
                  </label>
                  <input
                    type="text"
                    value={profile.gstNumber}
                    onChange={(e) => setProfile({ ...profile, gstNumber: e.target.value.toUpperCase() })}
                    placeholder="36ABCDE1234F1Z5"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono uppercase text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-[#991b1b]" />
                      Street / Store Address
                    </span>
                  </label>
                  <input
                    type="text"
                    value={profile.address}
                    onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                    placeholder="Main Road, Retail Outlet"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">City</label>
                  <input
                    type="text"
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    placeholder="Secunderabad"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">State</label>
                  <input
                    type="text"
                    value={profile.state}
                    onChange={(e) => setProfile({ ...profile, state: e.target.value })}
                    placeholder="Telangana"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">State Code</label>
                  <input
                    type="text"
                    value={profile.stateCode}
                    onChange={(e) => setProfile({ ...profile, stateCode: e.target.value })}
                    placeholder="36"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Pincode</label>
                  <input
                    type="text"
                    value={profile.pincode}
                    onChange={(e) => setProfile({ ...profile, pincode: e.target.value })}
                    placeholder="500003"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-5 py-3 flex items-center justify-between">
              <span className="text-[11px] text-[#475569]">
                All receipts, invoices, and store headers update immediately after saving.
              </span>
              <button
                type="submit"
                disabled={savingTab === "profile" || uploadingProfileLogo || !isEditable}
                className="flex items-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingTab === "profile" || uploadingProfileLogo ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>
                  {uploadingProfileLogo
                    ? "Uploading Logo..."
                    : savingTab === "profile"
                      ? "Saving..."
                      : "Save"}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* ================= TAB 2: THERMAL PRINTER ================= */}
        {activeTab === "thermal" && (
          <form onSubmit={handleSaveThermal} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Left 2 Columns: Configuration */}
            <div className="lg:col-span-2 rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden flex flex-col justify-between">
              <div>
                <div className="border-b border-[#60acd6] px-5 py-2.5 bg-[#83c7ed] flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white text-[#0f172a] border border-[#60acd6]">
                    <Printer className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-medium text-[#0f172a]">Thermal Printer Print Details</h2>
                    <p className="text-[11px] text-[#0f172a]/75">
                      Select which business & bill details appear on thermal POS receipts
                    </p>
                  </div>
                </div>

                <div className="p-5 space-y-5 text-xs">
                  {/* Hardware Paper & Cutter */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-medium text-[#991b1b] mb-1.5">Paper Roll Width</label>
                      <div className="flex gap-2">
                        {(["80mm", "58mm"] as PaperWidth[]).map((width) => (
                          <button
                            key={width}
                            type="button"
                            onClick={() => setThermal({ ...thermal, paperWidth: width })}
                            className={`flex-1 rounded-[3px] border py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              thermal.paperWidth === width
                                ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                                : "border-[#cbd5e1] bg-[#f8fafc] text-[#334155] hover:bg-[#eef7fc]"
                            }`}
                          >
                            {width === "80mm" ? "80mm (Standard)" : "58mm (Compact)"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block font-medium text-[#991b1b] mb-1.5">Auto-Cutter Action</label>
                      <SearchableDropdown
                        value={thermal.autoCutter}
                        onChange={(val) =>
                          setThermal({ ...thermal, autoCutter: val as AutoCutterAction })
                        }
                        searchPlaceholder="Search cutter option..."
                        options={[
                          { value: "full", label: "Full Cut After Bill" },
                          { value: "partial", label: "Partial Cut" },
                          { value: "none", label: "Do Not Cut" },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Thermal Receipt Logo */}
                  <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <label className="block font-medium text-[#991b1b]">Receipt Logo</label>
                        <p className="text-[11px] text-[#475569]">
                          Choose a logo image to preview; it uploads to ImageKit when you click Save.
                        </p>
                      </div>
                      {(logoPreviewUrl || thermal.logoUrl) && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          disabled={!isEditable}
                          className="inline-flex items-center gap-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2.5 py-1 text-[11px] font-medium text-[#8b1e2b] hover:bg-[#f0cdd0] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-1.5 overflow-hidden">
                        {logoPreviewUrl || thermal.logoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={logoPreviewUrl || thermal.logoUrl}
                            alt="Thermal receipt logo"
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <div className="flex flex-col items-center text-[#64748b]">
                            <ImageIcon className="h-5 w-5" />
                            <span className="text-[9px] mt-0.5">No Logo</span>
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleLogoFileChange}
                          className="hidden"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            disabled={!isEditable}
                            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-3 py-1.5 text-xs font-medium text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="h-3.5 w-3.5 text-[#157444]" />
                            <span>{logoPreviewUrl || thermal.logoUrl ? "Change Logo" : "Choose Logo"}</span>
                          </button>

                          {pendingLogoFile && (
                            <span className="inline-flex items-center rounded-[3px] bg-[#fcf3cf] border border-[#e7ce7e] px-2.5 py-0.5 text-[10px] font-medium text-[#78350f]">
                              Selected: {pendingLogoFile.name} (Click Save to upload)
                            </span>
                          )}
                          {!pendingLogoFile && thermal.logoUrl && (
                            <span className="inline-flex items-center rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                              Saved in ImageKit
                            </span>
                          )}
                        </div>
                        {thermal.logoUrl && !pendingLogoFile && (
                          <p className="text-[10px] font-mono text-[#475569] truncate" title={thermal.logoUrl}>
                            {thermal.logoUrl}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Custom Receipt Header Title */}
                  <div>
                    <label className="block font-medium text-[#991b1b] mb-1">
                      Receipt Header Title (Optional Override)
                    </label>
                    <input
                      type="text"
                      value={thermal.headerTitle}
                      onChange={(e) => setThermal({ ...thermal, headerTitle: e.target.value })}
                      placeholder={`Leave blank to use "${profile.businessName || "Madhu Creations"}"`}
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>

                  {/* Selectable Fields on Thermal Receipt */}
                  <div>
                    <label className="block font-medium text-[#991b1b] mb-2">
                      Select Details to Include on Thermal Print
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        { key: "showLogo", label: "Receipt Logo" },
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
                            className={`flex items-center justify-between rounded-[3px] border px-3 py-2 cursor-pointer transition-colors ${
                              checked
                                ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                                : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                            }`}
                          >
                            <span className="font-medium">{item.label}</span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setThermal({ ...thermal, [item.key]: e.target.checked })
                              }
                              className="h-4 w-4 accent-[#15803d] rounded-[3px] cursor-pointer"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Auto-print toggle */}
                  <label className="flex items-center justify-between rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-3.5 py-2.5 cursor-pointer">
                    <div>
                      <div className="font-medium text-[#0f172a]">Auto-print thermal receipt on POS bill settle</div>
                      <div className="text-[11px] text-[#475569]">
                        Automatically sends ESC/POS receipt to connected printer when settling a bill
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={thermal.autoPrintOnSettle}
                      onChange={(e) => setThermal({ ...thermal, autoPrintOnSettle: e.target.checked })}
                      className="h-4 w-4 accent-[#15803d] rounded-[3px] cursor-pointer"
                    />
                  </label>

                  {/* Footer Copy */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-medium text-[#991b1b] mb-1">Footer Greeting</label>
                      <input
                        type="text"
                        value={thermal.footerGreeting}
                        onChange={(e) => setThermal({ ...thermal, footerGreeting: e.target.value })}
                        placeholder="THANK YOU FOR YOUR VISIT!"
                        className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#991b1b] mb-1">Terminal Footer Tag</label>
                      <input
                        type="text"
                        value={thermal.terminalTag}
                        onChange={(e) => setThermal({ ...thermal, terminalTag: e.target.value })}
                        placeholder="*** MADHU CREATIONS POS ***"
                        className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-[#991b1b] mb-1">Exchange / Return Policy Note</label>
                    <input
                      type="text"
                      value={thermal.returnPolicy}
                      onChange={(e) => setThermal({ ...thermal, returnPolicy: e.target.value })}
                      placeholder="Goods once sold can be exchanged within 7 days with original receipt."
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Save Bar */}
              <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-5 py-3 flex items-center justify-between">
                <span className="text-[11px] text-[#475569]">
                  Applies to WebUSB, Web Bluetooth, and browser thermal prints.
                </span>
                <button
                  type="submit"
                  disabled={savingTab === "thermal" || !isEditable}
                  className="flex items-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {savingTab === "thermal" ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {uploadingLogo
                      ? "Uploading Logo..."
                      : savingTab === "thermal"
                      ? "Saving..."
                      : "Save"}
                  </span>
                </button>
              </div>
            </div>

            {/* Right Column: Live Thermal Print Preview */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden h-fit">
              <div className="flex items-center justify-between border-b border-[#60acd6] bg-[#83c7ed] px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                  <Receipt className="h-4 w-4 text-[#0f172a]" />
                  <span>Live Thermal Print Preview</span>
                </div>
                <span className="rounded-[3px] border border-[#60acd6] bg-white px-2 py-0.5 text-[10px] font-mono text-[#0f172a]">
                  {thermal.paperWidth}
                </span>
              </div>
              <div className="p-5">

              <div
                className={`mx-auto rounded-[3px] border border-dashed border-[#cbd5e1] bg-[#f8fafc] p-4 font-mono text-[10px] text-zinc-800 leading-relaxed ${
                  thermal.paperWidth === "58mm" ? "max-w-[230px]" : "max-w-[300px]"
                }`}
              >
                <div className="text-center space-y-0.5">
                  {thermal.showLogo && (logoPreviewUrl || thermal.logoUrl) && (
                    <div className="pb-2 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={logoPreviewUrl || thermal.logoUrl}
                        alt="Receipt logo preview"
                        className={`object-contain max-w-full ${
                          thermal.paperWidth === "58mm" ? "w-40 max-h-20" : "w-56 max-h-24"
                        }`}
                      />
                    </div>
                  )}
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
            </div>
          </form>
        )}

        {/* ================= TAB 3: INVOICE ================= */}
        {activeTab === "invoice" && (
          <form
            onSubmit={handleSaveInvoice}
            className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden"
          >
            <div className="border-b border-[#60acd6] px-5 py-2.5 bg-[#83c7ed] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white text-[#0f172a] border border-[#60acd6]">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-[#0f172a]">A4 Invoice Configuration</h2>
                  <p className="text-[11px] text-[#0f172a]/75">
                    Customize numbering prefix, GST labels, bank details, display blocks, and terms on A4 invoices
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-[3px] bg-white border border-[#60acd6] px-2.5 py-0.5 text-[10px] font-mono font-medium text-[#0f172a]">
                <CheckCircle2 className="h-3 w-3 text-[#15803d]" />
                A4 Portrait
              </span>
            </div>

            <div className="p-5 space-y-5 text-xs">
              {/* General Invoice Fields */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Invoice Heading</label>
                  <input
                    type="text"
                    value={invoice.invoiceHeading}
                    onChange={(e) => setInvoice({ ...invoice, invoiceHeading: e.target.value })}
                    placeholder="TAX INVOICE"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Bill / Invoice Prefix</label>
                  <input
                    type="text"
                    value={invoice.invoicePrefix}
                    onChange={(e) => setInvoice({ ...invoice, invoicePrefix: e.target.value })}
                    placeholder="MC-"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">GST Breakdown Label</label>
                  <input
                    type="text"
                    value={invoice.gstLabel}
                    onChange={(e) => setInvoice({ ...invoice, gstLabel: e.target.value })}
                    placeholder="GST (CGST 9% + SGST 9%)"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Invoice Subtitle</label>
                  <input
                    type="text"
                    value={invoice.subtitle}
                    onChange={(e) => setInvoice({ ...invoice, subtitle: e.target.value })}
                    placeholder="Premium Retail Solutions & Fashion Hub"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Default Store Label</label>
                  <input
                    type="text"
                    value={invoice.defaultStoreLabel}
                    onChange={(e) => setInvoice({ ...invoice, defaultStoreLabel: e.target.value })}
                    placeholder="Main Branch"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Terminal / Counter Name</label>
                  <input
                    type="text"
                    value={invoice.terminalName}
                    onChange={(e) => setInvoice({ ...invoice, terminalName: e.target.value })}
                    placeholder="Counter #01"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Invoice Section Visibility Toggles */}
              <div>
                <label className="block font-medium text-[#991b1b] mb-2">
                  Invoice Sections &amp; Columns to Display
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
                        className={`flex items-center justify-between rounded-[3px] border px-3 py-2 cursor-pointer transition-colors ${
                          checked
                            ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                            : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                        }`}
                      >
                        <span className="font-medium">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setInvoice({ ...invoice, [item.key]: e.target.checked })
                          }
                          className="h-4 w-4 accent-[#15803d] rounded-[3px] cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Bank & UPI Details */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-3">
                <div className="font-medium text-[#0f172a]">
                  Bank &amp; UPI Details (shown when &ldquo;Bank &amp; UPI Payment Details&rdquo; is enabled)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">Bank Name</label>
                    <input
                      type="text"
                      value={invoice.bankName}
                      onChange={(e) => setInvoice({ ...invoice, bankName: e.target.value })}
                      placeholder="HDFC Bank"
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">Account Number</label>
                    <input
                      type="text"
                      value={invoice.accountNumber}
                      onChange={(e) => setInvoice({ ...invoice, accountNumber: e.target.value })}
                      placeholder="50200012345678"
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">IFSC Code</label>
                    <input
                      type="text"
                      value={invoice.ifscCode}
                      onChange={(e) => setInvoice({ ...invoice, ifscCode: e.target.value.toUpperCase() })}
                      placeholder="HDFC0001234"
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono uppercase text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">Merchant UPI ID</label>
                    <input
                      type="text"
                      value={invoice.upiId}
                      onChange={(e) => setInvoice({ ...invoice, upiId: e.target.value })}
                      placeholder="madhucreations@okhdfcbank"
                      className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Signatory & Terms */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block font-medium text-[#991b1b] mb-1">
                    Terms &amp; Conditions (one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={invoice.termsAndConditions}
                    onChange={(e) => setInvoice({ ...invoice, termsAndConditions: e.target.value })}
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">Signatory Label</label>
                  <input
                    type="text"
                    value={invoice.signatoryLabel}
                    onChange={(e) => setInvoice({ ...invoice, signatoryLabel: e.target.value })}
                    placeholder="Authorized Signatory"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                  <p className="text-[11px] text-[#475569] mt-1.5">
                    Displayed below the signature line at the bottom right of printed A4 invoices.
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-5 py-3 flex items-center justify-between">
              <span className="text-[11px] text-[#475569]">
                Changes immediately apply to all future A4 invoice prints &amp; bill numbers.
              </span>
              <button
                type="submit"
                disabled={savingTab === "invoice" || !isEditable}
                className="flex items-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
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

        {/* ================= TAB 4: POS DISCOUNT LIMITS ================= */}
        {activeTab === "pos" && (
          <form
            onSubmit={handleSavePosLimits}
            className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden max-w-3xl"
          >
            <div className="border-b border-[#60acd6] bg-[#83c7ed] px-5 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white text-[#0f172a] border border-[#60acd6]">
                  <BadgePercent className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-[#0f172a]">
                    POS Billing Maximum Discount Limits (Staff)
                  </h2>
                  <p className="text-[11px] text-[#0f172a]/75">
                    Restrict the maximum Additional Discount percentage (%) and amount (₹) that Staff can apply in POS Billing
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#e6e8fa] border border-[#c7cbe8] px-2.5 py-0.5 text-[11px] font-medium text-[#312e81]">
                {isAdmin ? "Super Admin Editable" : "View Only"}
              </span>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-2">
                  <label className="block font-medium text-[#991b1b]">
                    Max Discount Applicable in Percentage (%)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      disabled={!isAdmin}
                      value={
                        posConfig.staffMaxDiscountPercent === null
                          ? ""
                          : String(posConfig.staffMaxDiscountPercent)
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "") {
                          setPosConfig({ ...posConfig, staffMaxDiscountPercent: null });
                          return;
                        }
                        const num = Math.max(0, Math.min(100, parseFloat(val) || 0));
                        setPosConfig({ ...posConfig, staffMaxDiscountPercent: num });
                      }}
                      placeholder="Unlimited (leave blank)"
                      className="w-full h-9 rounded-[3px] border border-[#cbd5e1] bg-white pl-3 pr-8 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden disabled:bg-[#f1f5f9] disabled:text-[#64748b]"
                    />
                    <span className="pointer-events-none absolute right-3 font-mono text-xs font-medium text-[#475569]">
                      %
                    </span>
                  </div>
                  <p className="text-[11px] text-[#475569]">
                    Staff cannot apply more than this % of Additional Discount on a bill. Enter <strong>0</strong> to block all extra discounts for Staff, or leave blank for no % limit.
                  </p>
                </div>

                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-2">
                  <label className="block font-medium text-[#991b1b]">
                    Max Discount Applicable in Amount (₹)
                  </label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3 font-mono text-xs font-medium text-[#475569]">
                      ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      disabled={!isAdmin}
                      value={
                        posConfig.staffMaxDiscountAmount === null
                          ? ""
                          : String(posConfig.staffMaxDiscountAmount)
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "") {
                          setPosConfig({ ...posConfig, staffMaxDiscountAmount: null });
                          return;
                        }
                        const num = Math.max(0, parseFloat(val) || 0);
                        setPosConfig({ ...posConfig, staffMaxDiscountAmount: num });
                      }}
                      placeholder="Unlimited (leave blank)"
                      className="w-full h-9 rounded-[3px] border border-[#cbd5e1] bg-white pl-7 pr-3 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden disabled:bg-[#f1f5f9] disabled:text-[#64748b]"
                    />
                  </div>
                  <p className="text-[11px] text-[#475569]">
                    Staff cannot give more than this total ₹ Additional Discount per bill (applies to both %/₹ bill box and row-level edits). Leave blank for no ₹ cap.
                  </p>
                </div>
              </div>

              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-4 py-3 flex items-start gap-2.5 text-[#0e6b4c]">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#15803d]" />
                <div className="space-y-0.5">
                  <div className="font-medium">
                    Active Staff Rule in POS Billing:
                  </div>
                  <div className="text-[11px]">
                    Percentage Cap:{" "}
                    <strong className="font-mono">
                      {posConfig.staffMaxDiscountPercent === null
                        ? "Unlimited"
                        : `${posConfig.staffMaxDiscountPercent}% max`}
                    </strong>{" "}
                    &bull; Amount Cap:{" "}
                    <strong className="font-mono">
                      {posConfig.staffMaxDiscountAmount === null
                        ? "Unlimited"
                        : `₹${posConfig.staffMaxDiscountAmount} max`}
                    </strong>
                    . Super Admin accounts are never restricted by these limits.
                  </div>
                </div>
              </div>
            </div>

            {isAdmin && (
              <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-5 py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setPosConfig({
                      staffMaxDiscountPercent: null,
                      staffMaxDiscountAmount: null,
                    })
                  }
                  className="rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Reset to Unlimited
                </button>
                <button
                  type="submit"
                  disabled={savingTab === "pos"}
                  className="flex items-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {savingTab === "pos" ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{savingTab === "pos" ? "Saving..." : "Save POS Limits"}</span>
                </button>
              </div>
            )}
          </form>
        )}

        {/* ================= TAB 5: ADMIN OTP & EMAIL (NODEMAILER SMTP) ================= */}
        {activeTab === "email" && isAdmin && (
          <form
            onSubmit={handleSaveEmailConfig}
            className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden"
          >
            <div className="border-b border-[#60acd6] px-5 py-2.5 bg-[#83c7ed] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white text-[#0f172a] border border-[#60acd6]">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-[#0f172a]">Admin OTP &amp; Nodemailer SMTP</h2>
                  <p className="text-[11px] text-[#0f172a]/75">
                    Used when Staff select a past or future billing date in POS Terminal
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#e6e8fa] border border-[#c7cbe8] px-2.5 py-0.5 text-[11px] font-medium text-[#312e81]">
                Super Admin Only
              </span>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Business Header Logo */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block font-medium text-[#991b1b]">Business Header Logo</label>
                    <p className="text-[11px] text-[#475569]">
                      Choose a logo image to display in the top-left header. Uploads to ImageKit when you click Save.
                    </p>
                  </div>
                  {(profileLogoPreviewUrl || profile.logoUrl) && (
                    <button
                      type="button"
                      onClick={handleRemoveProfileLogo}
                      disabled={!isEditable}
                      className="inline-flex items-center gap-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2.5 py-1 text-[11px] font-medium text-[#8b1e2b] hover:bg-[#f0cdd0] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-1.5 overflow-hidden">
                    {profileLogoPreviewUrl || profile.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profileLogoPreviewUrl || profile.logoUrl}
                        alt="Business header logo"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-[#64748b]">
                        <ImageIcon className="h-5 w-5" />
                        <span className="text-[9px] mt-0.5">No Logo</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <input
                      ref={profileLogoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleProfileLogoFileChange}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => profileLogoInputRef.current?.click()}
                        disabled={!isEditable}
                        className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-3 py-1.5 text-xs font-medium text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#157444]" />
                        <span>{profileLogoPreviewUrl || profile.logoUrl ? "Change Logo" : "Choose Logo"}</span>
                      </button>

                      {pendingProfileLogoFile && (
                        <span className="inline-flex items-center rounded-[3px] bg-[#fcf3cf] border border-[#e7ce7e] px-2.5 py-0.5 text-[10px] font-medium text-[#78350f]">
                          Selected: {pendingProfileLogoFile.name} (Click Save to upload)
                        </span>
                      )}
                      {!pendingProfileLogoFile && profile.logoUrl && (
                        <span className="inline-flex items-center rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                          Saved in ImageKit
                        </span>
                      )}
                    </div>
                    {profile.logoUrl && !pendingProfileLogoFile && (
                      <p className="text-[10px] font-mono text-[#475569] truncate" title={profile.logoUrl}>
                        {profile.logoUrl}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    Admin OTP Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={emailConfig.adminEmail}
                    onChange={(e) => setEmailConfig({ ...emailConfig, adminEmail: e.target.value })}
                    placeholder="admin@yourdomain.com"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                  <p className="text-[11px] text-[#475569] mt-1">
                    OTP codes for past/future POS billing dates are sent to this email.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    SMTP Host
                  </label>
                  <input
                    type="text"
                    value={emailConfig.smtpHost}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtpHost: e.target.value })}
                    placeholder="smtp.gmail.com"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    SMTP Port &amp; SSL
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      value={emailConfig.smtpPort}
                      onChange={(e) =>
                        setEmailConfig({ ...emailConfig, smtpPort: parseInt(e.target.value, 10) || 465 })
                      }
                      className="w-28 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-[#334155] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={emailConfig.smtpSecure}
                        onChange={(e) =>
                          setEmailConfig({ ...emailConfig, smtpSecure: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-[#15803d] rounded-[3px] border-[#cbd5e1]"
                      />
                      <span>Use SSL/TLS (port 465)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    SMTP User (Sender Email) *
                  </label>
                  <input
                    type="email"
                    value={emailConfig.smtpUser}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtpUser: e.target.value })}
                    placeholder="yourgmail@gmail.com"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    SMTP Password / App Password *
                  </label>
                  <input
                    type="password"
                    value={emailConfig.smtpPass}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtpPass: e.target.value })}
                    placeholder="16-char Google App Password"
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#991b1b] mb-1">
                    From Display Header (Optional)
                  </label>
                  <input
                    type="text"
                    value={emailConfig.smtpFrom}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtpFrom: e.target.value })}
                    placeholder='"Madhu Creations" <yourgmail@gmail.com>'
                    className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-5 py-3 flex items-center justify-between">
              <span className="text-[11px] text-[#475569]">
                Or configure <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, and{" "}
                <code>ADMIN_OTP_EMAIL</code> in <code>.env</code>.
              </span>
              <button
                type="submit"
                disabled={savingTab === "email"}
                className="flex items-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingTab === "email" ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savingTab === "email" ? "Saving..." : "Save Email Settings"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
