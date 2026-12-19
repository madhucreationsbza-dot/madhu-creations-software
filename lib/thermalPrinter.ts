"use client";

import type { SettledBill } from "./salesTypes";

export type PrinterConnectionMethod = "webusb" | "bluetooth" | null;
export type PaperWidth = "80mm" | "58mm";
export type AutoCutterAction = "full" | "partial" | "none";

export interface PrinterState {
  isConnected: boolean;
  isConnecting: boolean;
  method: PrinterConnectionMethod;
  deviceName: string;
  deviceDetails: string;
  paperWidth: PaperWidth;
  autoCutter: AutoCutterAction;
  autoPrintOnSettle: boolean;
  lastError: string | null;
}

export interface PrintNotification {
  type: "success" | "error" | "info";
  message: string;
}

// Minimal WebUSB / Web Bluetooth TypeScript declarations so strict tsc compiles
// without requiring external @types packages.
interface USBEndpointLike {
  endpointNumber: number;
  direction: "in" | "out";
  type: "bulk" | "interrupt" | "isochronous";
  packetSize: number;
}

interface USBAlternateInterfaceLike {
  alternateSetting: number;
  interfaceClass: number;
  endpoints: USBEndpointLike[];
}

interface USBInterfaceLike {
  interfaceNumber: number;
  alternate: USBAlternateInterfaceLike;
  alternates: USBAlternateInterfaceLike[];
}

interface USBConfigurationLike {
  configurationValue: number;
  interfaces: USBInterfaceLike[];
}

interface USBDeviceLike {
  vendorId: number;
  productId: number;
  productName?: string;
  manufacturerName?: string;
  serialNumber?: string;
  opened: boolean;
  configuration: USBConfigurationLike | null;
  configurations: USBConfigurationLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string; bytesWritten: number }>;
}

interface USBManagerLike {
  requestDevice(options: { filters: Array<Record<string, unknown>> }): Promise<USBDeviceLike>;
  getDevices(): Promise<USBDeviceLike[]>;
  addEventListener(type: "disconnect", listener: (event: { device: USBDeviceLike }) => void): void;
}

interface BluetoothCharacteristicLike {
  uuid: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue?(value: BufferSource): Promise<void>;
}

interface BluetoothServiceLike {
  uuid: string;
  getCharacteristics(): Promise<BluetoothCharacteristicLike[]>;
}

interface BluetoothRemoteGATTServerLike {
  connected: boolean;
  connect(): Promise<BluetoothRemoteGATTServerLike>;
  disconnect(): void;
  getPrimaryServices(): Promise<BluetoothServiceLike[]>;
}

interface BluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
}

interface BluetoothManagerLike {
  requestDevice(options: {
    acceptAllDevices?: boolean;
    filters?: Array<Record<string, unknown>>;
    optionalServices?: string[];
  }): Promise<BluetoothDeviceLike>;
}

type NavigatorWithHardware = Navigator & {
  usb?: USBManagerLike;
  bluetooth?: BluetoothManagerLike;
};

const STORAGE_KEY = "srk_thermal_printer_prefs_v1";

// Common GATT service UUIDs used by BLE thermal receipt printers (Epson, Star, Rongta, Xprinter, MPT-II, Generic)
const COMMON_BLE_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "00001800-0000-1000-8000-00805f9b34fb",
  "0000180a-0000-1000-8000-00805f9b34fb",
];

// Preferred GATT write characteristic UUIDs in priority order
const PREFERRED_BLE_WRITE_CHARACTERISTICS = [
  "00002af1-0000-1000-8000-00805f9b34fb",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "0000ae01-0000-1000-8000-00805f9b34fb",
];

interface StoredPrefs {
  paperWidth: PaperWidth;
  autoCutter: AutoCutterAction;
  autoPrintOnSettle: boolean;
  lastUsbVendorId?: number;
  lastUsbProductId?: number;
}

function loadPrefs(): StoredPrefs {
  if (typeof window === "undefined") {
    return { paperWidth: "80mm", autoCutter: "full", autoPrintOnSettle: false };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { paperWidth: "80mm", autoCutter: "full", autoPrintOnSettle: false };
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    return {
      paperWidth: parsed.paperWidth === "58mm" ? "58mm" : "80mm",
      autoCutter:
        parsed.autoCutter === "partial" || parsed.autoCutter === "none" ? parsed.autoCutter : "full",
      autoPrintOnSettle: Boolean(parsed.autoPrintOnSettle),
      lastUsbVendorId: typeof parsed.lastUsbVendorId === "number" ? parsed.lastUsbVendorId : undefined,
      lastUsbProductId: typeof parsed.lastUsbProductId === "number" ? parsed.lastUsbProductId : undefined,
    };
  } catch {
    return { paperWidth: "80mm", autoCutter: "full", autoPrintOnSettle: false };
  }
}

function savePrefs(patch: Partial<StoredPrefs>) {
  if (typeof window === "undefined") return;
  try {
    const current = loadPrefs();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // Ignore storage errors
  }
}

const initialPrefs = loadPrefs();

let state: PrinterState = {
  isConnected: false,
  isConnecting: false,
  method: null,
  deviceName: "",
  deviceDetails: "",
  paperWidth: initialPrefs.paperWidth,
  autoCutter: initialPrefs.autoCutter,
  autoPrintOnSettle: initialPrefs.autoPrintOnSettle,
  lastError: null,
};

// Active live hardware handles
let usbDevice: USBDeviceLike | null = null;
let usbInterfaceNumber: number | null = null;
let usbEndpointNumber: number | null = null;
let usbMaxPacketSize = 64;

let bleDevice: BluetoothDeviceLike | null = null;
let bleCharacteristic: BluetoothCharacteristicLike | null = null;

let usbDisconnectListenerBound = false;
let autoReconnectAttempted = false;

const stateListeners = new Set<(s: PrinterState) => void>();
const notificationListeners = new Set<(n: PrintNotification) => void>();

function updateState(patch: Partial<PrinterState>) {
  state = { ...state, ...patch };
  stateListeners.forEach((listener) => listener(state));
}

export function notifyPrintStatus(notification: PrintNotification) {
  notificationListeners.forEach((listener) => listener(notification));
}

export function subscribePrinterState(listener: (s: PrinterState) => void): () => void {
  stateListeners.add(listener);
  listener(state);
  return () => {
    stateListeners.delete(listener);
  };
}

export function subscribePrintNotifications(listener: (n: PrintNotification) => void): () => void {
  notificationListeners.add(listener);
  return () => {
    notificationListeners.delete(listener);
  };
}

export function getPrinterState(): PrinterState {
  return state;
}

export function isHardwarePrinterConnected(): boolean {
  if (!state.isConnected) return false;
  if (state.method === "webusb") {
    return Boolean(usbDevice && usbDevice.opened && usbEndpointNumber !== null);
  }
  if (state.method === "bluetooth") {
    return Boolean(bleDevice?.gatt?.connected && bleCharacteristic);
  }
  return false;
}

export function isWebUsbSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as NavigatorWithHardware).usb);
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as NavigatorWithHardware).bluetooth);
}

export function setPaperWidth(paperWidth: PaperWidth) {
  savePrefs({ paperWidth });
  updateState({ paperWidth });
}

export function setAutoCutter(autoCutter: AutoCutterAction) {
  savePrefs({ autoCutter });
  updateState({ autoCutter });
}

export function setAutoPrintOnSettle(autoPrintOnSettle: boolean) {
  savePrefs({ autoPrintOnSettle });
  updateState({ autoPrintOnSettle });
}

function findUsbOutEndpoint(device: USBDeviceLike): {
  interfaceNumber: number;
  alternateSetting: number;
  endpointNumber: number;
  packetSize: number;
} | null {
  const config = device.configuration || device.configurations[0];
  if (!config) return null;

  // First pass: prefer USB Printer Class (0x07), second pass: any interface with OUT endpoint
  for (const preferPrinterClass of [true, false]) {
    for (const iface of config.interfaces) {
      for (const alt of iface.alternates) {
        if (preferPrinterClass && alt.interfaceClass !== 7) continue;
        const bulkOut = alt.endpoints.find((ep) => ep.direction === "out" && ep.type === "bulk");
        const anyOut = bulkOut || alt.endpoints.find((ep) => ep.direction === "out");
        if (anyOut) {
          return {
            interfaceNumber: iface.interfaceNumber,
            alternateSetting: alt.alternateSetting,
            endpointNumber: anyOut.endpointNumber,
            packetSize: anyOut.packetSize || 64,
          };
        }
      }
    }
  }
  return null;
}

async function openAndClaimUsbDevice(device: USBDeviceLike): Promise<void> {
  // Close any previously active connection first
  await disconnectPrinter(true);

  if (!device.opened) {
    await device.open();
  }

  if (!device.configuration) {
    const firstConfig = device.configurations[0];
    if (!firstConfig) {
      throw new Error("USB device has no active configuration.");
    }
    await device.selectConfiguration(firstConfig.configurationValue);
  }

  const endpointInfo = findUsbOutEndpoint(device);
  if (!endpointInfo) {
    throw new Error("No writable OUT endpoint found on this USB device. Make sure you selected a thermal printer.");
  }

  await device.claimInterface(endpointInfo.interfaceNumber);
  if (endpointInfo.alternateSetting !== 0) {
    await device.selectAlternateInterface(endpointInfo.interfaceNumber, endpointInfo.alternateSetting);
  }

  usbDevice = device;
  usbInterfaceNumber = endpointInfo.interfaceNumber;
  usbEndpointNumber = endpointInfo.endpointNumber;
  usbMaxPacketSize = Math.max(64, Math.min(512, endpointInfo.packetSize || 64));

  const usb = (navigator as NavigatorWithHardware).usb;
  if (usb && !usbDisconnectListenerBound) {
    usbDisconnectListenerBound = true;
    usb.addEventListener("disconnect", (event) => {
      if (usbDevice && event.device === usbDevice) {
        usbDevice = null;
        usbInterfaceNumber = null;
        usbEndpointNumber = null;
        updateState({
          isConnected: false,
          method: null,
          deviceName: "",
          deviceDetails: "",
          lastError: "USB printer was unplugged.",
        });
        notifyPrintStatus({ type: "info", message: "USB thermal printer disconnected." });
      }
    });
  }

  const label =
    device.productName?.trim() ||
    device.manufacturerName?.trim() ||
    `USB Printer (${device.vendorId.toString(16).padStart(4, "0")}:${device.productId.toString(16).padStart(4, "0")})`;

  savePrefs({
    lastUsbVendorId: device.vendorId,
    lastUsbProductId: device.productId,
  });

  updateState({
    isConnected: true,
    isConnecting: false,
    method: "webusb",
    deviceName: label,
    deviceDetails: `WebUSB • VID:${device.vendorId.toString(16).toUpperCase()} PID:${device.productId.toString(16).toUpperCase()} • EP ${endpointInfo.endpointNumber}`,
    lastError: null,
  });
}

export async function tryAutoReconnectUsb(): Promise<void> {
  if (autoReconnectAttempted || state.isConnected || !isWebUsbSupported()) return;
  autoReconnectAttempted = true;

  const prefs = loadPrefs();
  if (!prefs.lastUsbVendorId || !prefs.lastUsbProductId) return;

  try {
    const usb = (navigator as NavigatorWithHardware).usb;
    if (!usb) return;
    const devices = await usb.getDevices();
    const matched = devices.find(
      (d) => d.vendorId === prefs.lastUsbVendorId && d.productId === prefs.lastUsbProductId
    );
    if (matched) {
      await openAndClaimUsbDevice(matched);
    }
  } catch {
    // Silent best-effort auto-reconnect; user can manually connect anytime
  }
}

export async function connectWebUSB(): Promise<PrinterState> {
  const usb = (navigator as NavigatorWithHardware).usb;
  if (!usb) {
    const msg = "WebUSB is not supported in this browser. Please use Chrome or Microsoft Edge over HTTPS / localhost.";
    updateState({ lastError: msg, isConnecting: false });
    throw new Error(msg);
  }

  updateState({ isConnecting: true, lastError: null });
  try {
    const device = await usb.requestDevice({ filters: [] });
    await openAndClaimUsbDevice(device);
    notifyPrintStatus({
      type: "success",
      message: `Connected ${state.deviceName} via WebUSB`,
    });
    return state;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    let friendly = rawMsg;

    if (rawMsg.toLowerCase().includes("no device selected")) {
      friendly = "No USB printer was selected.";
    } else if (
      rawMsg.toLowerCase().includes("claiminterface") ||
      rawMsg.toLowerCase().includes("access denied") ||
      rawMsg.toLowerCase().includes("unable to claim")
    ) {
      friendly =
        "Windows/OS driver is currently locking this USB interface. On Windows, install the WinUSB driver (via Zadig) for the thermal printer to use WebUSB directly, or connect via Web Bluetooth.";
    }

    updateState({ isConnecting: false, lastError: friendly });
    throw new Error(friendly);
  }
}

export async function connectWebBluetooth(): Promise<PrinterState> {
  const bluetooth = (navigator as NavigatorWithHardware).bluetooth;
  if (!bluetooth) {
    const msg =
      "Web Bluetooth is not supported in this browser. Please use Chrome or Microsoft Edge over HTTPS / localhost.";
    updateState({ lastError: msg, isConnecting: false });
    throw new Error(msg);
  }

  updateState({ isConnecting: true, lastError: null });
  try {
    const device = await bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: COMMON_BLE_PRINTER_SERVICES,
    });

    if (!device.gatt) {
      throw new Error("Selected Bluetooth device does not expose a GATT server.");
    }

    await disconnectPrinter(true);

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    let foundChar: BluetoothCharacteristicLike | null = null;
    let foundServiceUuid = "";

    const writableChars: Array<{ serviceUuid: string; char: BluetoothCharacteristicLike }> = [];
    for (const service of services) {
      try {
        const chars = await service.getCharacteristics();
        for (const char of chars) {
          if (char.properties.writeWithoutResponse || char.properties.write) {
            writableChars.push({ serviceUuid: service.uuid, char });
          }
        }
      } catch {
        // Skip unreadable services
      }
    }

    for (const preferredUuid of PREFERRED_BLE_WRITE_CHARACTERISTICS) {
      const hit = writableChars.find((entry) => entry.char.uuid.toLowerCase() === preferredUuid);
      if (hit) {
        foundChar = hit.char;
        foundServiceUuid = hit.serviceUuid;
        break;
      }
    }

    if (!foundChar && writableChars.length > 0) {
      foundChar = writableChars[0].char;
      foundServiceUuid = writableChars[0].serviceUuid;
    }

    if (!foundChar) {
      server.disconnect();
      throw new Error(
        "Connected to Bluetooth device, but no printable BLE GATT write characteristic was found. Note: Classic SPP-only Bluetooth printers require BLE (GATT) support for Web Bluetooth."
      );
    }

    bleDevice = device;
    bleCharacteristic = foundChar;

    device.addEventListener("gattserverdisconnected", () => {
      if (bleDevice === device) {
        bleDevice = null;
        bleCharacteristic = null;
        updateState({
          isConnected: false,
          method: null,
          deviceName: "",
          deviceDetails: "",
          lastError: "Bluetooth printer disconnected.",
        });
        notifyPrintStatus({ type: "info", message: "Bluetooth thermal printer disconnected." });
      }
    });

    const name = device.name?.trim() || `Bluetooth Printer (${device.id.slice(0, 8)})`;
    updateState({
      isConnected: true,
      isConnecting: false,
      method: "bluetooth",
      deviceName: name,
      deviceDetails: `Web Bluetooth (BLE) • Service ${foundServiceUuid.slice(0, 8)}`,
      lastError: null,
    });

    notifyPrintStatus({
      type: "success",
      message: `Connected ${name} via Web Bluetooth`,
    });
    return state;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const friendly = rawMsg.toLowerCase().includes("cancelled")
      ? "Bluetooth device selection was cancelled."
      : rawMsg;

    updateState({ isConnecting: false, lastError: friendly });
    throw new Error(friendly);
  }
}

export async function disconnectPrinter(silent = false): Promise<void> {
  try {
    if (usbDevice) {
      if (usbInterfaceNumber !== null && usbDevice.opened) {
        try {
          await usbDevice.releaseInterface(usbInterfaceNumber);
        } catch {
          // Ignore release errors if already unplugged
        }
      }
      if (usbDevice.opened) {
        try {
          await usbDevice.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  } finally {
    usbDevice = null;
    usbInterfaceNumber = null;
    usbEndpointNumber = null;
  }

  try {
    if (bleDevice?.gatt?.connected) {
      bleDevice.gatt.disconnect();
    }
  } finally {
    bleDevice = null;
    bleCharacteristic = null;
  }

  if (!silent) {
    savePrefs({ lastUsbVendorId: undefined, lastUsbProductId: undefined });
  }

  updateState({
    isConnected: false,
    isConnecting: false,
    method: null,
    deviceName: "",
    deviceDetails: "",
    lastError: null,
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendRawBytes(data: Uint8Array): Promise<void> {
  if (!isHardwarePrinterConnected()) {
    throw new Error("No hardware thermal printer is connected.");
  }

  if (state.method === "webusb" && usbDevice && usbEndpointNumber !== null) {
    const chunkSize = usbMaxPacketSize;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const chunk = data.slice(offset, offset + chunkSize);
      const res = await usbDevice.transferOut(usbEndpointNumber, chunk);
      if (res.status !== "ok") {
        throw new Error(`USB transfer failed with status: ${res.status}`);
      }
    }
    return;
  }

  if (state.method === "bluetooth" && bleCharacteristic) {
    // 20-byte chunks are universally safe for BLE GATT without negotiated larger MTU
    const chunkSize = 20;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const chunk = data.slice(offset, offset + chunkSize);
      if (bleCharacteristic.properties.writeWithoutResponse && bleCharacteristic.writeValueWithoutResponse) {
        await bleCharacteristic.writeValueWithoutResponse(chunk);
      } else if (bleCharacteristic.writeValueWithResponse) {
        await bleCharacteristic.writeValueWithResponse(chunk);
      } else if (bleCharacteristic.writeValue) {
        await bleCharacteristic.writeValue(chunk);
      } else {
        throw new Error("Bluetooth characteristic does not support write operations.");
      }
      await sleep(20);
    }
    return;
  }

  throw new Error("Printer connection is no longer active.");
}

// ================= ESC/POS COMMAND BUILDER =================

const ESC = 0x1b;
const GS = 0x1d;

function sanitizeAscii(text: string): string {
  return text
    .replace(/₹/g, "Rs.")
    .replace(/[•·]/g, "-")
    .replace(/[—–]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\n]/g, " ");
}

function encodeAscii(text: string): number[] {
  const clean = sanitizeAscii(text);
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    bytes.push(clean.charCodeAt(i) & 0x7f);
  }
  return bytes;
}

class EscPosBuilder {
  private bytes: number[] = [];
  private readonly cols: number;

  constructor(paperWidth: PaperWidth) {
    // Standard Font A columns: 48 chars for 80mm, 32 chars for 58mm
    this.cols = paperWidth === "58mm" ? 32 : 48;
    // ESC @ - Initialize printer
    this.bytes.push(ESC, 0x40);
  }

  align(mode: "left" | "center" | "right"): this {
    const n = mode === "center" ? 1 : mode === "right" ? 2 : 0;
    this.bytes.push(ESC, 0x61, n);
    return this;
  }

  bold(enabled: boolean): this {
    this.bytes.push(ESC, 0x45, enabled ? 1 : 0);
    return this;
  }

  size(mode: "normal" | "double-height" | "double"): this {
    const n = mode === "double" ? 0x11 : mode === "double-height" ? 0x01 : 0x00;
    this.bytes.push(GS, 0x21, n);
    return this;
  }

  line(text = ""): this {
    if (text) {
      this.bytes.push(...encodeAscii(text));
    }
    this.bytes.push(0x0a);
    return this;
  }

  divider(char = "-"): this {
    return this.line(char.repeat(this.cols));
  }

  pair(left: string, right: string): this {
    const l = sanitizeAscii(left);
    const r = sanitizeAscii(right);
    const space = this.cols - l.length - r.length;
    if (space >= 1) {
      return this.line(l + " ".repeat(space) + r);
    }
    const maxLeft = Math.max(1, this.cols - r.length - 1);
    return this.line(l.slice(0, maxLeft) + " " + r);
  }

  wrapText(text: string): this {
    const clean = sanitizeAscii(text);
    for (let i = 0; i < clean.length; i += this.cols) {
      this.line(clean.slice(i, i + this.cols));
    }
    return this;
  }

  feed(lines = 3): this {
    this.bytes.push(ESC, 0x64, Math.max(0, Math.min(255, lines)));
    return this;
  }

  rasterImage(mono: { widthBytes: number; height: number; data: Uint8Array }): this {
    const xL = mono.widthBytes & 0xff;
    const xH = (mono.widthBytes >> 8) & 0xff;
    const yL = mono.height & 0xff;
    const yH = (mono.height >> 8) & 0xff;
    // GS v 0 m xL xH yL yH d1...dk
    this.bytes.push(GS, 0x76, 0x30, 0x00, xL, xH, yL, yH);
    for (let i = 0; i < mono.data.length; i++) {
      this.bytes.push(mono.data[i]);
    }
    this.bytes.push(0x0a);
    return this;
  }

  cut(action: AutoCutterAction): this {
    if (action === "none") return this;
    // GS V m n: 65 = full cut with feed, 66 = partial cut with feed
    this.bytes.push(GS, 0x56, action === "partial" ? 66 : 65, 3);
    return this;
  }

  build(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

function formatCleanEscValue(amount: number): string {
  const n = Math.round((Number(amount) || 0) * 100) / 100;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function formatEscAmount(amount: number): string {
  return `Rs.${formatCleanEscValue(amount)}`;
}

export interface EscPosReceiptConfig {
  businessName: string;
  tagline?: string;
  address?: string;
  mobile?: string;
  email?: string;
  gstNumber?: string;
  showTagline?: boolean;
  showAddress?: boolean;
  showMobile?: boolean;
  showEmail?: boolean;
  showGstNumber?: boolean;
  showCustomerDetails?: boolean;
  showItemBarcode?: boolean;
  showStaffName?: boolean;
  showTaxBreakdown?: boolean;
  showPaymentMode?: boolean;
  footerGreeting?: string;
  returnPolicy?: string;
  terminalTag?: string;
  logoRaster?: { widthBytes: number; height: number; data: Uint8Array } | null;
}

export function buildEscPosReceipt(
  bill: SettledBill,
  paperWidth: PaperWidth = state.paperWidth,
  autoCutter: AutoCutterAction = state.autoCutter,
  config?: EscPosReceiptConfig
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  const cols = paperWidth === "58mm" ? 32 : 48;
  const dateObj = new Date(bill.timestamp || Date.now());
  const dateStr = dateObj.toLocaleDateString("en-IN");
  const timeStr = dateObj.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

  const cfg: Required<Omit<EscPosReceiptConfig, "logoRaster">> = {
    businessName: config?.businessName?.trim() || "Madhu Creations",
    tagline: config?.tagline?.trim() || "Fashion & Apparel Superstore",
    address: config?.address?.trim() || "Main Road, Secunderabad - 500003",
    mobile: config?.mobile?.trim() || "+91 9618123450",
    email: config?.email?.trim() || "",
    gstNumber: config?.gstNumber?.trim() || "36ABCDE1234F1Z5",
    showTagline: config?.showTagline ?? true,
    showAddress: config?.showAddress ?? true,
    showMobile: config?.showMobile ?? true,
    showEmail: config?.showEmail ?? false,
    showGstNumber: config?.showGstNumber ?? true,
    showCustomerDetails: config?.showCustomerDetails ?? true,
    showItemBarcode: config?.showItemBarcode ?? true,
    showStaffName: config?.showStaffName ?? true,
    showTaxBreakdown: config?.showTaxBreakdown ?? true,
    showPaymentMode: config?.showPaymentMode ?? true,
    footerGreeting: config?.footerGreeting?.trim() || "THANK YOU FOR YOUR VISIT!",
    returnPolicy:
      config?.returnPolicy?.trim() || "Goods once sold can be exchanged within 7 days with original receipt.",
    terminalTag: config?.terminalTag?.trim() || "*** MADHU CREATIONS POS ***",
  };

  b.align("center");
  if (config?.logoRaster) {
    b.rasterImage(config.logoRaster);
  }
  b.bold(true)
    .size("double-height")
    .wrapText(cfg.businessName.toUpperCase())
    .size("normal")
    .bold(false);

  if (cfg.showTagline && cfg.tagline) {
    b.wrapText(cfg.tagline.toUpperCase());
  }
  if (cfg.showAddress && cfg.address) {
    b.wrapText(cfg.address);
  }
  if (cfg.showMobile && cfg.mobile) {
    b.line(`Ph: ${cfg.mobile}`);
  }
  if (cfg.showEmail && cfg.email) {
    b.wrapText(`Email: ${cfg.email}`);
  }
  if (cfg.showGstNumber && cfg.gstNumber) {
    b.line(`GSTIN: ${cfg.gstNumber}`);
  }
  b.divider("-");

  if (bill.billType === "return" || bill.billType === "exchange") {
    b.align("center")
      .bold(true)
      .line(bill.billType === "exchange" ? "EXCHANGE CREDIT BILL" : "RETURN BILL")
      .bold(false)
      .divider("-");
  }

  b.align("left")
    .pair(`Bill: ${bill.billNo}`, `Date: ${dateStr}`)
    .pair(`Time: ${timeStr}`, `Lane: POS-01`);

  if (cfg.showCustomerDetails) {
    if (bill.customer) {
      b.wrapText(`Cust: ${bill.customer.customerName} (${bill.customer.mobile})`);
    } else {
      b.line("Cust: Walk-in Retail Buyer");
    }
  }

  b.divider("-");

  // Table header
  if (cols >= 48) {
    b.bold(true)
      .line("ITEM                      QTY   RATE     AMOUNT")
      .bold(false)
      .divider("-");
  } else {
    b.bold(true)
      .line("ITEM             QTY     AMOUNT")
      .bold(false)
      .divider("-");
  }

  let totalListValue = 0;
  let itemDiscountTotal = 0;
  let itemAdditionalTotal = 0;
  let returnDeduction = 0;
  let exchangeItemDeduction = 0;

  for (const item of bill.items) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const isRet = item.lineType === "return";
    const isExc = item.lineType === "exchange";
    const saleUnit = Math.abs(Number(item.price) || 0);
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > 0 ? item.listPrice : saleUnit;
    const effectiveList = Math.max(listUnit, saleUnit);
    const lineDisc =
      isRet || isExc
        ? 0
        : Math.max(0, effectiveList - saleUnit) * qty + (Number(item.discount) || 0);
    const lineAddDisc = isRet || isExc ? 0 : Math.max(0, Number(item.additionalDiscount) || 0);

    if (isRet) {
      returnDeduction += Math.abs(Number(item.total) || saleUnit * qty);
    } else if (isExc) {
      exchangeItemDeduction += Math.abs(Number(item.total) || saleUnit * qty);
    } else {
      totalListValue += effectiveList * qty;
      itemDiscountTotal += lineDisc;
      itemAdditionalTotal += lineAddDisc;
    }

    const qtyStr = String(item.quantity);
    const rateStr = formatCleanEscValue(saleUnit);
    const amtNum = Number(item.total) || 0;
    const amtStr = amtNum < 0 ? `-${formatCleanEscValue(Math.abs(amtNum))}` : formatCleanEscValue(amtNum);
    const typeTag = isRet ? "[RET] " : isExc ? "[EXC] " : "";
    const staffPrefix = !isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : "";
    const rawTitle = `${typeTag}${staffPrefix}${item.title || "Item"}`;

    if (cols >= 48) {
      const title = sanitizeAscii(rawTitle);
      if (title.length <= 24) {
        const line =
          title.padEnd(25, " ") +
          qtyStr.padStart(4, " ") +
          rateStr.padStart(9, " ") +
          amtStr.padStart(10, " ");
        b.line(line);
      } else {
        b.wrapText(title);
        b.line(
          "".padEnd(25, " ") +
            qtyStr.padStart(4, " ") +
            rateStr.padStart(9, " ") +
            amtStr.padStart(10, " ")
        );
      }
      const metaParts: string[] = [];
      if (!isRet && !isExc) {
        metaParts.push(`MRP:Rs.${formatCleanEscValue(listUnit)}`);
        metaParts.push(`Disc:-Rs.${formatCleanEscValue(lineDisc)}`);
        if (lineAddDisc > 0) metaParts.push(`AddDis:-Rs.${formatCleanEscValue(lineAddDisc)}`);
      }
      if (cfg.showItemBarcode && item.barcode) metaParts.push(`BC:${item.barcode}`);
      if (metaParts.length > 0) b.wrapText(`  ${metaParts.join(" ")}`);
    } else {
      b.wrapText(sanitizeAscii(rawTitle));
      b.pair(`  ${qtyStr} x ${rateStr}`, amtStr);
      if (!isRet && !isExc) {
        b.wrapText(
          `  MRP:Rs.${formatCleanEscValue(listUnit)} Disc:-Rs.${formatCleanEscValue(lineDisc)}${lineAddDisc > 0 ? ` AddDis:-Rs.${formatCleanEscValue(lineAddDisc)}` : ""}`
        );
      }
    }
  }

  const grossSubtotal =
    Math.round((typeof bill.grossSubtotal === "number" ? bill.grossSubtotal : totalListValue) * 100) /
    100;
  const additionalDiscount =
    itemAdditionalTotal > 0
      ? itemAdditionalTotal
      : typeof bill.additionalDiscountAmount === "number"
        ? Math.max(0, bill.additionalDiscountAmount)
        : 0;
  const customerDiscount = Number(bill.customerDiscountAmount) || 0;
  const couponDiscount =
    typeof bill.couponDiscountAmount === "number"
      ? bill.couponDiscountAmount
      : Math.max(0, (Number(bill.discountAmount) || 0) - customerDiscount);
  const totalDiscount = itemDiscountTotal + additionalDiscount + customerDiscount + couponDiscount;

  b.divider("-")
    .pair("Items / Qty:", `${bill.itemCount} Items / ${bill.totalQuantity} Pcs`)
    .pair("Subtotal:", formatEscAmount(grossSubtotal))
    .pair("Item Discount:", itemDiscountTotal > 0 ? `-${formatEscAmount(itemDiscountTotal)}` : "Rs.0")
    .pair(
      "Additional Discount:",
      additionalDiscount > 0 ? `-${formatEscAmount(additionalDiscount)}` : "Rs.0"
    )
    .pair("Customer Discount:", customerDiscount > 0 ? `-${formatEscAmount(customerDiscount)}` : "Rs.0")
    .pair(
      `Coupon Disc${bill.couponCode ? ` (${bill.couponCode})` : ""}:`,
      couponDiscount > 0 ? `-${formatEscAmount(couponDiscount)}` : "Rs.0"
    )
    .pair("Total Discount:", totalDiscount > 0 ? `-${formatEscAmount(totalDiscount)}` : "Rs.0");

  const resolvedReturnLess = returnDeduction > 0 ? returnDeduction : Number(bill.returnDeductionAmount) || 0;
  const resolvedExchangeLess =
    exchangeItemDeduction > 0 ? exchangeItemDeduction : Number(bill.exchangeItemDeductionAmount) || 0;

  if (resolvedReturnLess > 0) {
    b.pair("Return Items Less:", `-${formatEscAmount(resolvedReturnLess)}`);
  }
  if (resolvedExchangeLess > 0) {
    b.pair("Exchange Items Less:", `-${formatEscAmount(resolvedExchangeLess)}`);
  }

  if ((bill.exchangeAmount || 0) > 0) {
    b.pair(
      `Exchange (${bill.exchangeNo || bill.exchangeBillNo || "Credit"}):`,
      `-${formatEscAmount(bill.exchangeAmount || 0)}`
    );
  }

  const signedTotalEsc =
    bill.totalAmount < 0
      ? `-${formatEscAmount(Math.abs(bill.totalAmount))}`
      : formatEscAmount(bill.totalAmount);

  b.divider("=")
    .bold(true)
    .size("double-height")
    .pair(
      bill.billType === "exchange"
        ? "EXCHANGE VALUE:"
        : bill.billType === "return"
          ? "RETURN TOTAL:"
          : bill.totalAmount < 0
            ? "REFUND TO CUST:"
            : "NET PAYABLE:",
      signedTotalEsc
    )
    .size("normal")
    .bold(false)
    .align("center")
    .line(
      bill.billType === "exchange"
        ? `Redeemable on Mobile: ${bill.customer?.mobile || "Customer"}`
        : bill.billType === "return"
          ? "Stock & Barcode Restored"
          : bill.totalAmount < 0
            ? `Refund Paid to Customer: ${formatEscAmount(Math.abs(bill.totalAmount))}`
            : "(Inclusive of all taxes)"
    )
    .align("left")
    .divider("-");

  if (cfg.showPaymentMode) {
    b.pair("Payment Mode:", String(bill.paymentMethod || "cash").toUpperCase());
    if (bill.paymentMethod === "split" && bill.paymentSplit) {
      b.pair("  Cash:", formatEscAmount(bill.paymentSplit.cash || 0))
        .pair("  UPI:", formatEscAmount(bill.paymentSplit.upi || 0))
        .pair("  Card:", formatEscAmount(bill.paymentSplit.card || 0));
    }
    b.divider("-");
  }

  b.align("center")
    .bold(true)
    .wrapText(cfg.footerGreeting)
    .bold(false)
    .wrapText(cfg.returnPolicy)
    .wrapText(cfg.terminalTag)
    .feed(4)
    .cut(autoCutter);

  return b.build();
}

export async function printTestTicket(businessName = "MADHU CREATIONS"): Promise<void> {
  const b = new EscPosBuilder(state.paperWidth);
  const now = new Date();

  b.align("center")
    .bold(true)
    .size("double-height")
    .wrapText(businessName.toUpperCase())
    .size("normal")
    .bold(false)
    .line("HARDWARE PRINTER TEST TICKET")
    .divider("-")
    .align("left")
    .pair("Device:", state.deviceName || "Thermal Printer")
    .pair("Connection:", state.method === "bluetooth" ? "Web Bluetooth" : "WebUSB")
    .pair("Paper Width:", state.paperWidth)
    .pair("Cutter:", state.autoCutter.toUpperCase())
    .pair("Date:", now.toLocaleDateString("en-IN"))
    .pair("Time:", now.toLocaleTimeString("en-IN"))
    .divider("-")
    .align("center")
    .bold(true)
    .line("STATUS: ESC/POS OK")
    .bold(false)
    .line("Ready for POS receipts")
    .feed(4)
    .cut(state.autoCutter);

  await sendRawBytes(b.build());
  notifyPrintStatus({
    type: "success",
    message: `Test ticket printed on ${state.deviceName}`,
  });
}
