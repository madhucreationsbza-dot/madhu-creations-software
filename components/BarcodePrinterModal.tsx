"use client";

import { useEffect, useState } from "react";
import SearchableDropdown from "./SearchableDropdown";
import { buildBarcodePrinterPayload, type StickerPrintConfig } from "@/lib/barcodePrint";
import {
  calibrateBarcodePrinterSensor,
  connectBarcodeBluetooth,
  connectBarcodeSerial,
  connectBarcodeUsb,
  disconnectBarcodePrinter,
  getBarcodePrinterState,
  isBarcodeBluetoothSupported,
  isBarcodeSerialSupported,
  isBarcodeUsbSupported,
  sendBarcodePrinterBytes,
  setBarcodeCommandLanguage,
  setBarcodeLabelDimensions,
  setBarcodeSerialBaudRate,
  subscribeBarcodePrinterState,
  type BarcodeCommandLanguage,
  type BarcodePrinterState,
} from "@/lib/barcodePrinter";
import {
  AlertCircle,
  Barcode,
  Bluetooth,
  CheckCircle2,
  Printer,
  RefreshCw,
  Terminal,
  Unplug,
  Usb,
  X,
} from "lucide-react";

interface BarcodePrinterModalProps {
  isOpen: boolean;
  onClose: () => void;
  businessName?: string;
}

const COMMAND_LANGUAGE_OPTIONS: Array<{
  value: BarcodeCommandLanguage;
  label: string;
  sublabel: string;
}> = [
  {
    value: "ezpl-bitmap",
    label: "GoDEX EZPL Graphic (Exact Preview Match)",
    sublabel: "Recommended for GoDEX G500 — prints exact 1:1 preview layout",
  },
  {
    value: "ezpl",
    label: "GoDEX EZPL Native Text (G500 / G530 / EZ-120)",
    sublabel: "Printer resident fonts (AA/AB/AC) for high-speed text prints",
  },
  {
    value: "zpl",
    label: "ZPL II / GZPL Label (GoDEX GZPL / Zebra)",
    sublabel: "^XA / ^BCN barcode command language",
  },
  {
    value: "tspl-native",
    label: "TSPL Native (TSC / TVS / Xprinter XP / Rongta)",
    sublabel: "Standard TSPL2 label command set",
  },
  {
    value: "tspl-bitmap",
    label: "TSPL Graphic Bitmap (Universal TSPL Raster)",
    sublabel: "Prints exact graphic layout + ₹ symbol",
  },
  {
    value: "escpos",
    label: "ESC/POS Thermal Bitmap (Mini USB / Receipt Roll)",
    sublabel: "For ESC/POS sticker/thermal printers",
  },
  {
    value: "cpcl",
    label: "CPCL Label (Portable Label Printers)",
    sublabel: "CPCL command set",
  },
];

export default function BarcodePrinterModal({
  isOpen,
  onClose,
  businessName = "Madhu Creations",
}: BarcodePrinterModalProps) {
  const [printerState, setPrinterState] = useState<BarcodePrinterState>(() =>
    getBarcodePrinterState()
  );
  const [usbSupported, setUsbSupported] = useState(false);
  const [serialSupported, setSerialSupported] = useState(false);
  const [btSupported, setBtSupported] = useState(false);

  const [connectingAction, setConnectingAction] = useState<
    "webusb" | "webserial" | "bluetooth" | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResultMsg, setTestResultMsg] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      setUsbSupported(isBarcodeUsbSupported());
      setSerialSupported(isBarcodeSerialSupported());
      setBtSupported(isBarcodeBluetoothSupported());
    });
    return subscribeBarcodePrinterState((next) => {
      setPrinterState(next);
    });
  }, []);

  if (!isOpen) return null;

  const handleConnect = async (mode: "webusb" | "webserial" | "bluetooth") => {
    setErrorMsg(null);
    setTestResultMsg(null);
    setConnectingAction(mode);
    try {
      if (mode === "webusb") await connectBarcodeUsb();
      else if (mode === "webserial") await connectBarcodeSerial();
      else await connectBarcodeBluetooth();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to connect barcode printer.");
    } finally {
      setConnectingAction(null);
    }
  };

  const handleTestSticker = async () => {
    setErrorMsg(null);
    setTestResultMsg(null);
    setTesting(true);
    try {
      const sampleCfg: StickerPrintConfig = {
        barcode: "12345678",
        symbology: "code128",
        businessName,
        productTitle: "Test 1-Col Sticker",
        variantName: "M / Black",
        categoryName: "Test",
        shortcode: "MC-01",
        salePrice: 499,
        mrpPrice: 599,
        showBusinessName: true,
        showProductName: true,
        showVariant: true,
        showCategory: false,
        showBarcodeDigits: true,
        showShortCode: true,
        showSalePrice: true,
        showMrp: true,
        showCutBorder: false,
        stickerWidthMm: printerState.stickerWidthMm || 50,
        stickerHeightMm: printerState.stickerHeightMm || 25,
        gapMm: printerState.gapMm || 3,
        xOffsetMm: printerState.xOffsetMm || 0,
        yOffsetMm: printerState.yOffsetMm || 0,
        columns: 1, // Strictly 1-column test sticker
        copies: 1,
        barcodeHeightPx: 42,
      };
      const bytes = buildBarcodePrinterPayload(sampleCfg, printerState.commandLanguage);
      const written = await sendBarcodePrinterBytes(bytes);
      setTestResultMsg(
        `Sent ${written} bytes (${printerState.commandLanguage.toUpperCase()}) to ${printerState.deviceName}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Test sticker failed.");
    } finally {
      setTesting(false);
    }
  };

  const handleCalibrateSensor = async () => {
    setErrorMsg(null);
    setTestResultMsg(null);
    setTesting(true);
    try {
      await calibrateBarcodePrinterSensor();
      setTestResultMsg(
        `Sent label/gap auto-calibration to ${printerState.deviceName || "printer"}. Wait 2 seconds for feed to settle.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Calibration command failed.");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4 bg-zinc-50/70">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-[#107548] border border-emerald-200">
              <Barcode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                Connect Barcode Sticker Printer (1-Column)
              </h3>
              <p className="text-xs text-zinc-500">
                Dedicated connection for barcode labels — separate from POS bill receipt printer
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Status Card */}
          {printerState.isConnected ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#107548] text-white">
                  {printerState.method === "bluetooth" ? (
                    <Bluetooth className="h-4 w-4" />
                  ) : printerState.method === "webserial" ? (
                    <Terminal className="h-4 w-4" />
                  ) : (
                    <Usb className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-emerald-950 truncate">
                      {printerState.deviceName}
                    </span>
                    <span className="rounded-full bg-[#107548] px-2 py-0.5 text-[10px] font-semibold text-white shrink-0">
                      Connected
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-emerald-800/80 truncate mt-0.5">
                    {printerState.deviceDetails}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void disconnectBarcodePrinter()}
                className="flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
              >
                <Unplug className="h-3.5 w-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-600">
              <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
              <span>
                No Barcode Sticker Printer connected. Pair using <strong>Web USB</strong>,{" "}
                <strong>USB Serial (COM)</strong>, or <strong>Bluetooth</strong>.
              </span>
            </div>
          )}

          {/* Connection Buttons */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-2">
              Barcode Printer Connection Method
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={printerState.isConnecting || !usbSupported}
                onClick={() => void handleConnect("webusb")}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer disabled:opacity-50 ${
                  printerState.isConnected && printerState.method === "webusb"
                    ? "border-[#107548] bg-emerald-50/50 ring-1 ring-[#107548]"
                    : "border-zinc-200 bg-white hover:border-emerald-400"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Usb className="h-4 w-4 text-[#107548]" />
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600">
                    WebUSB
                  </span>
                </div>
                <div className="text-xs font-semibold text-zinc-900 mt-1">
                  {connectingAction === "webusb" ? "Picking USB..." : "Direct USB"}
                </div>
                <div className="text-[10px] text-zinc-500">Plugged USB sticker printer</div>
              </button>

              <button
                type="button"
                disabled={printerState.isConnecting || !serialSupported}
                onClick={() => void handleConnect("webserial")}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer disabled:opacity-50 ${
                  printerState.isConnected && printerState.method === "webserial"
                    ? "border-[#107548] bg-emerald-50/50 ring-1 ring-[#107548]"
                    : "border-zinc-200 bg-white hover:border-emerald-400"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Terminal className="h-4 w-4 text-[#107548]" />
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600">
                    COM Port
                  </span>
                </div>
                <div className="text-xs font-semibold text-zinc-900 mt-1">
                  {connectingAction === "webserial" ? "Opening COM..." : "USB Serial (COM)"}
                </div>
                <div className="text-[10px] text-zinc-500">Virtual COM USB printers</div>
              </button>

              <button
                type="button"
                disabled={printerState.isConnecting || !btSupported}
                onClick={() => void handleConnect("bluetooth")}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer disabled:opacity-50 ${
                  printerState.isConnected && printerState.method === "bluetooth"
                    ? "border-[#107548] bg-emerald-50/50 ring-1 ring-[#107548]"
                    : "border-zinc-200 bg-white hover:border-emerald-400"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Bluetooth className="h-4 w-4 text-[#107548]" />
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600">
                    BLE
                  </span>
                </div>
                <div className="text-xs font-semibold text-zinc-900 mt-1">
                  {connectingAction === "bluetooth" ? "Scanning BLE..." : "Bluetooth"}
                </div>
                <div className="text-[10px] text-zinc-500">Wireless BLE label printer</div>
              </button>
            </div>
          </div>

          {/* Printer Language & 1-Column Label Settings */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-3.5 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                Sticker Printer Language (try another if sticker stays blank)
              </label>
              <SearchableDropdown
                size="sm"
                value={printerState.commandLanguage}
                onChange={(val) =>
                  setBarcodeCommandLanguage(val as BarcodeCommandLanguage)
                }
                searchPlaceholder="Select command language..."
                options={COMMAND_LANGUAGE_OPTIONS}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] font-semibold text-zinc-600">Label Presets:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setBarcodeLabelDimensions({
                      stickerWidthMm: 50,
                      stickerHeightMm: 25,
                      gapMm: 2,
                    })
                  }
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold cursor-pointer ${
                    printerState.stickerWidthMm === 50 &&
                    printerState.stickerHeightMm === 25
                      ? "border-[#107548] bg-emerald-50 text-[#107548]"
                      : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  50×25mm
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBarcodeLabelDimensions({
                      stickerWidthMm: 50,
                      stickerHeightMm: 30,
                      gapMm: 2,
                    })
                  }
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold cursor-pointer ${
                    printerState.stickerWidthMm === 50 &&
                    printerState.stickerHeightMm === 30
                      ? "border-[#107548] bg-emerald-50 text-[#107548]"
                      : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  50×30mm
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                  Width (mm)
                </label>
                <input
                  key={`modal-w-${printerState.stickerWidthMm}`}
                  type="number"
                  min={20}
                  max={120}
                  defaultValue={printerState.stickerWidthMm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) =>
                    setBarcodeLabelDimensions({
                      stickerWidthMm: Math.max(20, Math.min(120, parseInt(e.target.value, 10) || 50)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                  Height (mm)
                </label>
                <input
                  key={`modal-h-${printerState.stickerHeightMm}`}
                  type="number"
                  min={15}
                  max={100}
                  defaultValue={printerState.stickerHeightMm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) =>
                    setBarcodeLabelDimensions({
                      stickerHeightMm: Math.max(15, Math.min(100, parseInt(e.target.value, 10) || 25)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                  Gap (mm)
                </label>
                <input
                  key={`modal-g-${printerState.gapMm}`}
                  type="number"
                  min={1}
                  max={15}
                  defaultValue={printerState.gapMm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) =>
                    setBarcodeLabelDimensions({
                      gapMm: Math.max(1, Math.min(15, parseInt(e.target.value, 10) || 2)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                  Horizontal Offset (mm)
                </label>
                <input
                  key={`modal-x-${printerState.xOffsetMm}`}
                  type="number"
                  step={0.5}
                  min={-15}
                  max={15}
                  defaultValue={printerState.xOffsetMm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) =>
                    setBarcodeLabelDimensions({
                      xOffsetMm: Math.max(-15, Math.min(15, parseFloat(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                />
                <p className="mt-1 text-[10px] text-zinc-500">
                  + shifts right (fixes left clipping), - shifts left
                </p>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                  Vertical Offset (mm)
                </label>
                <input
                  key={`modal-y-${printerState.yOffsetMm}`}
                  type="number"
                  step={0.5}
                  min={-15}
                  max={15}
                  defaultValue={printerState.yOffsetMm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) =>
                    setBarcodeLabelDimensions({
                      yOffsetMm: Math.max(-15, Math.min(15, parseFloat(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                />
                <p className="mt-1 text-[10px] text-zinc-500">
                  + shifts down, - shifts up
                </p>
              </div>
            </div>

            {serialSupported && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-zinc-600">Serial Baud Rate (COM Port)</span>
                <div className="w-36">
                  <SearchableDropdown
                    size="sm"
                    value={String(printerState.serialBaudRate)}
                    onChange={(v) => setBarcodeSerialBaudRate(Number(v) || 9600)}
                    searchPlaceholder="Baud rate..."
                    options={[
                      { value: "9600", label: "9600 bps" },
                      { value: "19200", label: "19200 bps" },
                      { value: "38400", label: "38400 bps" },
                      { value: "115200", label: "115200 bps" },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {testResultMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{testResultMsg}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!printerState.isConnected || testing}
                onClick={() => void handleTestSticker()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-[#107548] cursor-pointer disabled:opacity-45"
              >
                {testing ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Printer className="h-3.5 w-3.5" />
                )}
                <span>{testing ? "Working..." : "Test Print 1 Sticker"}</span>
              </button>

              <button
                type="button"
                disabled={!printerState.isConnected || testing}
                onClick={() => void handleCalibrateSensor()}
                title="Calibrate physical label size & gap optical sensor"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 cursor-pointer disabled:opacity-45"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Calibrate Gap Sensor</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-zinc-900 hover:bg-zinc-800 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
