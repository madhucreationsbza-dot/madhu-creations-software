"use client";

import { useEffect, useState } from "react";
import {
  Printer,
  CheckCircle2,
  Usb,
  Bluetooth,
  RefreshCw,
  X,
  FileText,
  Unplug,
  AlertCircle,
  Zap,
} from "lucide-react";
import SearchableDropdown from "./SearchableDropdown";
import {
  AutoCutterAction,
  PaperWidth,
  PrinterState,
  connectWebBluetooth,
  connectWebUSB,
  disconnectPrinter,
  getPrinterState,
  isWebBluetoothSupported,
  isWebUsbSupported,
  printTestTicket,
  setAutoCutter,
  setAutoPrintOnSettle,
  setPaperWidth,
  subscribePrinterState,
} from "@/lib/thermalPrinter";
import { getStoreSettings } from "@/lib/storeSettings";

interface PrinterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected?: (printerName: string) => void;
}

const CUTTER_VALUE_TO_LABEL: Record<AutoCutterAction, string> = {
  full: "Full Cut After Bill",
  partial: "Partial Cut",
  none: "Do Not Cut",
};

const LABEL_TO_CUTTER_VALUE: Record<string, AutoCutterAction> = {
  "Full Cut After Bill": "full",
  "Partial Cut": "partial",
  "Do Not Cut": "none",
};

export default function PrinterModal({ isOpen, onClose, onConnected }: PrinterModalProps) {
  const [printerState, setPrinterState] = useState<PrinterState>(() => getPrinterState());
  const [activeAction, setActiveAction] = useState<"webusb" | "bluetooth" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testSuccess, setTestSuccess] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribePrinterState((next) => {
      setPrinterState(next);
      if (next.isConnected && onConnected) {
        onConnected(next.deviceName);
      } else if (!next.isConnected && onConnected) {
        onConnected("");
      }
    });
    return unsubscribe;
  }, [onConnected]);

  if (!isOpen) return null;

  const usbSupported = isWebUsbSupported();
  const btSupported = isWebBluetoothSupported();

  const handleConnectWebUSB = async () => {
    setErrorMsg(null);
    setTestSuccess(false);
    setActiveAction("webusb");
    try {
      await connectWebUSB();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to connect via WebUSB.");
    } finally {
      setActiveAction(null);
    }
  };

  const handleConnectBluetooth = async () => {
    setErrorMsg(null);
    setTestSuccess(false);
    setActiveAction("bluetooth");
    try {
      await connectWebBluetooth();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to connect via Web Bluetooth.");
    } finally {
      setActiveAction(null);
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg(null);
    setTestSuccess(false);
    await disconnectPrinter();
  };

  const handleTestPrint = async () => {
    if (!printerState.isConnected) {
      setErrorMsg("Connect a Web USB or Web Bluetooth thermal printer first to print a hardware test ticket.");
      return;
    }

    setErrorMsg(null);
    setIsTesting(true);
    setTestSuccess(false);
    try {
      await printTestTicket(getStoreSettings().profile.businessName);
      setTestSuccess(true);
      setTimeout(() => setTestSuccess(false), 3500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Test print failed.");
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4 bg-zinc-50/50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Connect Thermal Printer</h3>
              <p className="text-xs text-zinc-500">
                Pair via WebUSB or Web Bluetooth — all thermal prints route here
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {/* Active Connection Status Card */}
          {printerState.isConnected ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  {printerState.method === "bluetooth" ? (
                    <Bluetooth className="h-4 w-4" />
                  ) : (
                    <Usb className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-emerald-950 truncate">
                      {printerState.deviceName}
                    </span>
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shrink-0">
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
                onClick={handleDisconnect}
                className="flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-600">
              <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
              <span>
                No hardware printer connected yet. Choose <strong>Web USB</strong> or{" "}
                <strong>Web Bluetooth</strong> below.
              </span>
            </div>
          )}

          {/* Direct WebUSB & Web Bluetooth Buttons */}
          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-2">
              Select Connection Method
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleConnectWebUSB}
                disabled={printerState.isConnecting || !usbSupported}
                className={`group flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  printerState.isConnected && printerState.method === "webusb"
                    ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500"
                    : "border-zinc-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/30"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 group-hover:bg-emerald-100 group-hover:text-emerald-700 transition-colors">
                    {activeAction === "webusb" ? (
                      <RefreshCw className="h-4 w-4 animate-spin text-emerald-600" />
                    ) : (
                      <Usb className="h-4 w-4" />
                    )}
                  </div>
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-600">
                    WebUSB
                  </span>
                </div>
                <div className="mt-1">
                  <div className="text-xs font-semibold text-zinc-900">
                    {activeAction === "webusb" ? "Opening USB Picker..." : "Web USB"}
                  </div>
                  <div className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                    {usbSupported
                      ? "Click to pair USB thermal printer"
                      : "Requires Chrome / Edge (HTTPS)"}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleConnectBluetooth}
                disabled={printerState.isConnecting || !btSupported}
                className={`group flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  printerState.isConnected && printerState.method === "bluetooth"
                    ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500"
                    : "border-zinc-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/30"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 group-hover:bg-emerald-100 group-hover:text-emerald-700 transition-colors">
                    {activeAction === "bluetooth" ? (
                      <RefreshCw className="h-4 w-4 animate-spin text-emerald-600" />
                    ) : (
                      <Bluetooth className="h-4 w-4" />
                    )}
                  </div>
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-600">
                    BLE GATT
                  </span>
                </div>
                <div className="mt-1">
                  <div className="text-xs font-semibold text-zinc-900">
                    {activeAction === "bluetooth" ? "Scanning Bluetooth..." : "Web Bluetooth"}
                  </div>
                  <div className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                    {btSupported
                      ? "Click to pair Bluetooth thermal printer"
                      : "Requires Chrome / Edge (HTTPS)"}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Paper Width & Auto Cutter */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Paper Roll Width</label>
              <div className="flex gap-2">
                {(["80mm", "58mm"] as PaperWidth[]).map((width) => (
                  <button
                    key={width}
                    type="button"
                    onClick={() => setPaperWidth(width)}
                    className={`flex-1 rounded-lg border py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      printerState.paperWidth === width
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    {width === "80mm" ? "80mm (Std)" : "58mm (Mini)"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Auto-Cutter Action</label>
              <SearchableDropdown
                value={CUTTER_VALUE_TO_LABEL[printerState.autoCutter]}
                onChange={(val) => {
                  const mapped = LABEL_TO_CUTTER_VALUE[val];
                  if (mapped) setAutoCutter(mapped);
                }}
                options={[
                  { value: "Full Cut After Bill", label: "Full Cut After Bill" },
                  { value: "Partial Cut", label: "Partial Cut" },
                  { value: "Do Not Cut", label: "Do Not Cut" },
                ]}
                placeholder="Select Cutter Action..."
              />
            </div>
          </div>

          {/* Auto-print on settle toggle */}
          <label className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 transition-colors">
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs font-medium text-zinc-800">Auto-print receipt on bill settle</div>
                <div className="text-[11px] text-zinc-500">
                  Immediately prints to connected printer when settling a POS bill
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={printerState.autoPrintOnSettle}
              onChange={(e) => setAutoPrintOnSettle(e.target.checked)}
              className="h-4 w-4 accent-emerald-600 rounded cursor-pointer"
            />
          </label>

          {/* Error Banner */}
          {(errorMsg || printerState.lastError) && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg || printerState.lastError}</span>
            </div>
          )}

          {/* Test Status Banner */}
          {testSuccess && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Test ticket sent to {printerState.deviceName} successfully!</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={isTesting}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isTesting ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-zinc-500" />
            ) : (
              <FileText className="h-3.5 w-3.5 text-zinc-500" />
            )}
            {isTesting ? "Printing..." : "Print Test Ticket"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0d603a] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
