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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#10243d]/45 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden text-[#0f172a]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3.5 bg-[#b85418] text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-white/85 text-[#b85418] border border-[#cbd5e1]">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-white">Connect Thermal Printer</h3>
              <p className="text-xs text-white/85">
                Pair via WebUSB or Web Bluetooth — all thermal prints route here
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-white/85 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {/* Active Connection Status Card */}
          {printerState.isConnected ? (
            <div className="flex items-center justify-between gap-3 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[3px] bg-[#15803d] text-white">
                  {printerState.method === "bluetooth" ? (
                    <Bluetooth className="h-4 w-4" />
                  ) : (
                    <Usb className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#0e6b4c] truncate">
                      {printerState.deviceName}
                    </span>
                    <span className="rounded bg-[#15803d] px-2 py-0.5 text-[10px] font-medium text-white shrink-0">
                      Connected
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-[#0e6b4c] truncate mt-0.5">
                    {printerState.deviceDetails}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDisconnect}
                className="flex items-center gap-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2.5 py-1.5 text-xs font-medium text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors shrink-0 cursor-pointer"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-4 py-2.5 text-xs text-[#78350f]">
              <span className="h-2 w-2 rounded-full bg-[#b4832c] shrink-0" />
              <span>
                No hardware printer connected yet. Choose <strong>Web USB</strong> or{" "}
                <strong>Web Bluetooth</strong> below.
              </span>
            </div>
          )}

          {/* Direct WebUSB & Web Bluetooth Buttons */}
          <div>
            <label className="block text-xs font-medium text-[#991b1b] mb-2">
              Select Connection Method
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleConnectWebUSB}
                disabled={printerState.isConnecting || !usbSupported}
                className={`group flex flex-col items-start gap-1.5 rounded-[3px] border p-3.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  printerState.isConnected && printerState.method === "webusb"
                    ? "border-[#99d8b5] bg-[#ddf7ec] ring-1 ring-[#72ba8e]"
                    : "border-[#cbd5e1] bg-[#f4f5f7] hover:border-[#0284c7] hover:bg-[#eef7fc]"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-8 w-8 items-center justify-center rounded bg-[#eef7fc] text-[#b85418] transition-colors">
                    {activeAction === "webusb" ? (
                      <RefreshCw className="h-4 w-4 animate-spin text-[#b85418]" />
                    ) : (
                      <Usb className="h-4 w-4" />
                    )}
                  </div>
                  <span className="rounded bg-[#eef7fc] border border-[#cbd5e1] px-1.5 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                    WebUSB
                  </span>
                </div>
                <div className="mt-1">
                  <div className="text-xs font-medium text-[#0f172a]">
                    {activeAction === "webusb" ? "Opening USB Picker..." : "Web USB"}
                  </div>
                  <div className="text-[11px] text-[#475569] leading-snug mt-0.5">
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
                className={`group flex flex-col items-start gap-1.5 rounded-[3px] border p-3.5 text-left transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  printerState.isConnected && printerState.method === "bluetooth"
                    ? "border-[#99d8b5] bg-[#ddf7ec] ring-1 ring-[#72ba8e]"
                    : "border-[#cbd5e1] bg-[#f4f5f7] hover:border-[#0284c7] hover:bg-[#eef7fc]"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-8 w-8 items-center justify-center rounded bg-[#e5defb] text-[#312e81] transition-colors">
                    {activeAction === "bluetooth" ? (
                      <RefreshCw className="h-4 w-4 animate-spin text-[#312e81]" />
                    ) : (
                      <Bluetooth className="h-4 w-4" />
                    )}
                  </div>
                  <span className="rounded bg-[#e6e8fa] border border-[#c7cbe8] px-1.5 py-0.5 text-[10px] font-mono font-medium text-[#312e81]">
                    BLE GATT
                  </span>
                </div>
                <div className="mt-1">
                  <div className="text-xs font-medium text-[#0f172a]">
                    {activeAction === "bluetooth" ? "Scanning Bluetooth..." : "Web Bluetooth"}
                  </div>
                  <div className="text-[11px] text-[#475569] leading-snug mt-0.5">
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
              <label className="block text-xs font-medium text-[#991b1b] mb-1.5">Paper Roll Width</label>
              <div className="flex gap-2">
                {(["80mm", "58mm"] as PaperWidth[]).map((width) => (
                  <button
                    key={width}
                    type="button"
                    onClick={() => setPaperWidth(width)}
                    className={`flex-1 rounded border py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      printerState.paperWidth === width
                        ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                        : "border-[#cbd5e1] bg-[#f4f5f7] text-[#334155] hover:bg-[#eef7fc]"
                    }`}
                  >
                    {width === "80mm" ? "80mm (Std)" : "58mm (Mini)"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#991b1b] mb-1.5">Auto-Cutter Action</label>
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
          <label className="flex items-center justify-between rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-3.5 py-2.5 cursor-pointer hover:bg-[#eef7fc] transition-colors">
            <div className="flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-[#0e6b4c] shrink-0" />
              <div>
                <div className="text-xs font-medium text-[#0f172a]">Auto-print receipt on bill settle</div>
                <div className="text-[11px] text-[#475569]">
                  Immediately prints to connected printer when settling a POS bill
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={printerState.autoPrintOnSettle}
              onChange={(e) => setAutoPrintOnSettle(e.target.checked)}
              className="h-4 w-4 accent-[#2e6f52] rounded cursor-pointer"
            />
          </label>

          {/* Error Banner */}
          {(errorMsg || printerState.lastError) && (
            <div className="flex items-start gap-2 rounded border border-[#e2b4b4] bg-[#f6dfe1] px-3.5 py-2.5 text-xs text-[#8b1e2b]">
              <AlertCircle className="h-4 w-4 text-[#8b1e2b] shrink-0 mt-0.5" />
              <span>{errorMsg || printerState.lastError}</span>
            </div>
          )}

          {/* Test Status Banner */}
          {testSuccess && (
            <div className="flex items-center gap-2 rounded border border-[#99d8b5] bg-[#ddf7ec] px-3.5 py-2.5 text-xs text-[#0e6b4c] animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-[#0e6b4c] shrink-0" />
              <span>Test ticket sent to {printerState.deviceName} successfully!</span>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-[#cbd5e1] bg-[#f4f5f7] px-6 py-3.5">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={isTesting}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#eef7fc] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isTesting ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#b85418]" />
            ) : (
              <FileText className="h-3.5 w-3.5 text-[#b85418]" />
            )}
            {isTesting ? "Printing..." : "Print Test Ticket"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#166534] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
