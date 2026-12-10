"use client";

export type BarcodeConnectionMethod = "webusb" | "webserial" | "bluetooth" | null;
export type BarcodeCommandLanguage =
  | "ezpl-bitmap"
  | "ezpl"
  | "tspl-native"
  | "tspl-bitmap"
  | "escpos"
  | "zpl"
  | "cpcl";

export interface BarcodePrinterState {
  isConnected: boolean;
  isConnecting: boolean;
  method: BarcodeConnectionMethod;
  deviceName: string;
  deviceDetails: string;
  commandLanguage: BarcodeCommandLanguage;
  serialBaudRate: number;
  stickerWidthMm: number;
  stickerHeightMm: number;
  gapMm: number;
  xOffsetMm: number;
  yOffsetMm: number;
  lastError: string | null;
  lastBytesSent: number;
}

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
  transferOut(
    endpointNumber: number,
    data: BufferSource
  ): Promise<{ status: string; bytesWritten: number }>;
}

interface USBManagerLike {
  requestDevice(options: { filters: Array<Record<string, unknown>> }): Promise<USBDeviceLike>;
  getDevices(): Promise<USBDeviceLike[]>;
  addEventListener(type: "disconnect", listener: (event: { device: USBDeviceLike }) => void): void;
}

interface SerialPortLike {
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}

interface SerialManagerLike {
  requestPort(options?: { filters?: Array<Record<string, unknown>> }): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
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
  getDevices?(): Promise<BluetoothDeviceLike[]>;
}

type NavigatorBarcodeHardware = Navigator & {
  usb?: USBManagerLike;
  serial?: SerialManagerLike;
  bluetooth?: BluetoothManagerLike;
};

const STORAGE_KEY = "srk_barcode_printer_prefs_v5";
const LEGACY_STORAGE_KEY_V4 = "srk_barcode_printer_prefs_v4";
const LEGACY_STORAGE_KEY_V3 = "srk_barcode_printer_prefs_v3";
const LEGACY_STORAGE_KEY_V2 = "srk_barcode_printer_prefs_v2";
const LEGACY_STORAGE_KEY_V1 = "srk_barcode_printer_prefs_v1";

const COMMON_BLE_LABEL_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ae30-0000-1000-8000-00805f9b34fb",
];

const PREFERRED_BLE_CHARS = [
  "00002af1-0000-1000-8000-00805f9b34fb",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "0000ae01-0000-1000-8000-00805f9b34fb",
];

interface BarcodeStoredPrefs {
  commandLanguage: BarcodeCommandLanguage;
  serialBaudRate: number;
  stickerWidthMm: number;
  stickerHeightMm: number;
  gapMm: number;
  xOffsetMm?: number;
  yOffsetMm?: number;
  lastMethod?: BarcodeConnectionMethod;
  lastUsbVendorId?: number;
  lastUsbProductId?: number;
  lastSerialVendorId?: number;
  lastSerialProductId?: number;
  lastBluetoothId?: string;
  lastBluetoothName?: string;
}

const DEFAULT_PREFS: BarcodeStoredPrefs = {
  commandLanguage: "ezpl-bitmap",
  serialBaudRate: 9600,
  stickerWidthMm: 50,
  stickerHeightMm: 25,
  gapMm: 2,
  xOffsetMm: 0,
  yOffsetMm: 0,
};

function loadPrefs(): BarcodeStoredPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_PREFS };
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem(LEGACY_STORAGE_KEY_V4) ||
      localStorage.getItem(LEGACY_STORAGE_KEY_V3) ||
      localStorage.getItem(LEGACY_STORAGE_KEY_V2) ||
      localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    const isV5 = Boolean(localStorage.getItem(STORAGE_KEY));
    const isV4 = Boolean(localStorage.getItem(LEGACY_STORAGE_KEY_V4));
    const isV3 = Boolean(localStorage.getItem(LEGACY_STORAGE_KEY_V3));
    const isV2 = Boolean(localStorage.getItem(LEGACY_STORAGE_KEY_V2));
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<BarcodeStoredPrefs>;
    const lang = parsed.commandLanguage;
    // Upgrade legacy default GoDEX "ezpl" text mode once on v5 -> "ezpl-bitmap" (exact 1:1 preview match)
    const rawValidLang: BarcodeCommandLanguage =
      (isV5 || isV4 || isV3 || isV2) &&
      (lang === "ezpl-bitmap" ||
        lang === "ezpl" ||
        lang === "tspl-native" ||
        lang === "tspl-bitmap" ||
        lang === "escpos" ||
        lang === "zpl" ||
        lang === "cpcl")
        ? lang
        : "ezpl-bitmap";
    const validLang: BarcodeCommandLanguage =
      !isV5 && rawValidLang === "ezpl" ? "ezpl-bitmap" : rawValidLang;

    // Repair any accidental <=18mm height caused by mid-keystroke number clamping
    const parsedH = typeof parsed.stickerHeightMm === "number" ? parsed.stickerHeightMm : 25;
    const safeH =
      !isV5 && !isV4 && parsedH < 20
        ? 25
        : Math.max(15, Math.min(100, parsedH));

    return {
      commandLanguage: validLang,
      serialBaudRate:
        typeof parsed.serialBaudRate === "number" && parsed.serialBaudRate > 0
          ? parsed.serialBaudRate
          : 9600,
      stickerWidthMm:
        typeof parsed.stickerWidthMm === "number"
          ? Math.max(20, Math.min(120, parsed.stickerWidthMm))
          : 50,
      stickerHeightMm: safeH,
      gapMm: (isV5 || isV4 || isV3) && typeof parsed.gapMm === "number"
        ? Math.max(1, Math.min(15, parsed.gapMm))
        : 2,
      xOffsetMm:
        typeof parsed.xOffsetMm === "number"
          ? Math.max(-15, Math.min(15, parsed.xOffsetMm))
          : 0,
      yOffsetMm:
        typeof parsed.yOffsetMm === "number"
          ? Math.max(-15, Math.min(15, parsed.yOffsetMm))
          : 0,
      lastMethod:
        parsed.lastMethod === "webusb" ||
        parsed.lastMethod === "webserial" ||
        parsed.lastMethod === "bluetooth"
          ? parsed.lastMethod
          : undefined,
      lastUsbVendorId:
        typeof parsed.lastUsbVendorId === "number" ? parsed.lastUsbVendorId : undefined,
      lastUsbProductId:
        typeof parsed.lastUsbProductId === "number" ? parsed.lastUsbProductId : undefined,
      lastSerialVendorId:
        typeof parsed.lastSerialVendorId === "number" ? parsed.lastSerialVendorId : undefined,
      lastSerialProductId:
        typeof parsed.lastSerialProductId === "number" ? parsed.lastSerialProductId : undefined,
      lastBluetoothId:
        typeof parsed.lastBluetoothId === "string" ? parsed.lastBluetoothId : undefined,
      lastBluetoothName:
        typeof parsed.lastBluetoothName === "string" ? parsed.lastBluetoothName : undefined,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(patch: Partial<BarcodeStoredPrefs>) {
  if (typeof window === "undefined") return;
  try {
    const cur = loadPrefs();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    // Ignore storage errors
  }
}

const initialPrefs = loadPrefs();

// Completely isolated Barcode Sticker Printer state (never touches POS thermal bill printer)
let barcodeState: BarcodePrinterState = {
  isConnected: false,
  isConnecting: false,
  method: null,
  deviceName: "",
  deviceDetails: "",
  commandLanguage: initialPrefs.commandLanguage,
  serialBaudRate: initialPrefs.serialBaudRate,
  stickerWidthMm: initialPrefs.stickerWidthMm,
  stickerHeightMm: initialPrefs.stickerHeightMm,
  gapMm: initialPrefs.gapMm,
  xOffsetMm: initialPrefs.xOffsetMm ?? 0,
  yOffsetMm: initialPrefs.yOffsetMm ?? 0,
  lastError: null,
  lastBytesSent: 0,
};

let bcUsbDevice: USBDeviceLike | null = null;
let bcUsbInterfaceNumber: number | null = null;
let bcUsbEndpointNumber: number | null = null;
let bcUsbPacketSize = 64;

let bcSerialPort: SerialPortLike | null = null;

let bcBleDevice: BluetoothDeviceLike | null = null;
let bcBleChar: BluetoothCharacteristicLike | null = null;

let bcDisconnectBound = false;
let bcAutoReconnectInFlight: Promise<void> | null = null;

const listeners = new Set<(s: BarcodePrinterState) => void>();

function updateBarcodeState(patch: Partial<BarcodePrinterState>) {
  barcodeState = { ...barcodeState, ...patch };
  listeners.forEach((fn) => fn(barcodeState));
}

export function subscribeBarcodePrinterState(
  listener: (s: BarcodePrinterState) => void
): () => void {
  listeners.add(listener);
  listener(barcodeState);
  return () => {
    listeners.delete(listener);
  };
}

export function getBarcodePrinterState(): BarcodePrinterState {
  return barcodeState;
}

export function isBarcodePrinterConnected(): boolean {
  if (!barcodeState.isConnected) return false;
  if (barcodeState.method === "webusb") {
    return Boolean(bcUsbDevice && bcUsbDevice.opened && bcUsbEndpointNumber !== null);
  }
  if (barcodeState.method === "webserial") {
    return Boolean(bcSerialPort && bcSerialPort.writable);
  }
  if (barcodeState.method === "bluetooth") {
    return Boolean(bcBleDevice?.gatt?.connected && bcBleChar);
  }
  return false;
}

export function isBarcodeUsbSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as NavigatorBarcodeHardware).usb);
}

export function isBarcodeSerialSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as NavigatorBarcodeHardware).serial);
}

export function isBarcodeBluetoothSupported(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean((navigator as NavigatorBarcodeHardware).bluetooth);
}

export function setBarcodeCommandLanguage(commandLanguage: BarcodeCommandLanguage) {
  savePrefs({ commandLanguage });
  updateBarcodeState({ commandLanguage });
}

export function setBarcodeSerialBaudRate(serialBaudRate: number) {
  savePrefs({ serialBaudRate });
  updateBarcodeState({ serialBaudRate });
}

export function setBarcodeLabelDimensions(patch: {
  stickerWidthMm?: number;
  stickerHeightMm?: number;
  gapMm?: number;
  xOffsetMm?: number;
  yOffsetMm?: number;
}) {
  savePrefs(patch);
  updateBarcodeState(patch);
}

function findUsbOutEndpoint(device: USBDeviceLike) {
  const config = device.configuration || device.configurations[0];
  if (!config) return null;

  for (const preferPrinterClass of [true, false]) {
    for (const iface of config.interfaces) {
      for (const alt of iface.alternates) {
        if (preferPrinterClass && alt.interfaceClass !== 7) continue;
        const bulkOut = alt.endpoints.find(
          (ep) => ep.direction === "out" && ep.type === "bulk"
        );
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

async function openAndClaimBarcodeUsb(device: USBDeviceLike): Promise<void> {
  await disconnectBarcodePrinter(true);

  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration) {
    const first = device.configurations[0];
    if (!first) throw new Error("USB barcode printer has no active configuration.");
    await device.selectConfiguration(first.configurationValue);
  }

  const ep = findUsbOutEndpoint(device);
  if (!ep) {
    throw new Error(
      "No OUT data endpoint found on this USB device. Make sure you picked your Barcode Sticker Printer."
    );
  }

  await device.claimInterface(ep.interfaceNumber);
  if (ep.alternateSetting !== 0) {
    await device.selectAlternateInterface(ep.interfaceNumber, ep.alternateSetting);
  }

  bcUsbDevice = device;
  bcUsbInterfaceNumber = ep.interfaceNumber;
  bcUsbEndpointNumber = ep.endpointNumber;
  bcUsbPacketSize = Math.max(64, Math.min(512, ep.packetSize || 64));

  const usb = (navigator as NavigatorBarcodeHardware).usb;
  if (usb && !bcDisconnectBound) {
    bcDisconnectBound = true;
    usb.addEventListener("disconnect", (event) => {
      if (bcUsbDevice && event.device === bcUsbDevice) {
        bcUsbDevice = null;
        bcUsbInterfaceNumber = null;
        bcUsbEndpointNumber = null;
        updateBarcodeState({
          isConnected: false,
          method: null,
          deviceName: "",
          deviceDetails: "",
          lastError: "USB barcode printer unplugged.",
        });
      }
    });
  }

  const label =
    device.productName?.trim() ||
    device.manufacturerName?.trim() ||
    `USB Barcode Printer (${device.vendorId.toString(16).padStart(4, "0")}:${device.productId
      .toString(16)
      .padStart(4, "0")})`;

  savePrefs({
    lastMethod: "webusb",
    lastUsbVendorId: device.vendorId,
    lastUsbProductId: device.productId,
  });

  updateBarcodeState({
    isConnected: true,
    isConnecting: false,
    method: "webusb",
    deviceName: label,
    deviceDetails: `WebUSB • VID:${device.vendorId.toString(16).toUpperCase()} PID:${device.productId
      .toString(16)
      .toUpperCase()} • EP ${ep.endpointNumber}`,
    lastError: null,
  });
}

async function openAndClaimBarcodeSerial(port: SerialPortLike): Promise<void> {
  await disconnectBarcodePrinter(true);
  if (!port.writable) {
    await port.open({ baudRate: barcodeState.serialBaudRate || 9600 });
  }

  bcSerialPort = port;
  const info = port.getInfo?.();
  savePrefs({
    lastMethod: "webserial",
    lastSerialVendorId: info?.usbVendorId,
    lastSerialProductId: info?.usbProductId,
  });

  const name = info?.usbVendorId
    ? `USB Serial Printer (VID:${info.usbVendorId.toString(16).toUpperCase()})`
    : "USB Serial Barcode Printer (COM)";

  updateBarcodeState({
    isConnected: true,
    isConnecting: false,
    method: "webserial",
    deviceName: name,
    deviceDetails: `Web Serial • ${barcodeState.serialBaudRate || 9600} baud`,
    lastError: null,
  });
}

async function openAndClaimBarcodeBluetooth(device: BluetoothDeviceLike): Promise<void> {
  if (!device.gatt) {
    throw new Error("Selected Bluetooth barcode printer has no GATT service.");
  }

  await disconnectBarcodePrinter(true);
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();

  const writableChars: Array<{ serviceUuid: string; char: BluetoothCharacteristicLike }> = [];
  for (const srv of services) {
    try {
      const chars = await srv.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.write || ch.properties.writeWithoutResponse) {
          writableChars.push({ serviceUuid: srv.uuid, char: ch });
        }
      }
    } catch {
      // Skip locked services
    }
  }

  let chosen = writableChars.find((entry) =>
    PREFERRED_BLE_CHARS.includes(entry.char.uuid.toLowerCase())
  );
  if (!chosen && writableChars.length > 0) {
    chosen = writableChars[0];
  }
  if (!chosen) {
    server.disconnect();
    throw new Error("No printable BLE characteristic found on this Bluetooth label printer.");
  }

  bcBleDevice = device;
  bcBleChar = chosen.char;

  device.addEventListener("gattserverdisconnected", () => {
    if (bcBleDevice === device) {
      bcBleDevice = null;
      bcBleChar = null;
      updateBarcodeState({
        isConnected: false,
        method: null,
        deviceName: "",
        deviceDetails: "",
        lastError: "Bluetooth barcode printer disconnected.",
      });
    }
  });

  const name = device.name?.trim() || `BLE Label Printer (${device.id.slice(0, 6)})`;
  savePrefs({
    lastMethod: "bluetooth",
    lastBluetoothId: device.id,
    lastBluetoothName: name,
  });

  updateBarcodeState({
    isConnected: true,
    isConnecting: false,
    method: "bluetooth",
    deviceName: name,
    deviceDetails: `Web Bluetooth • Service ${chosen.serviceUuid.slice(0, 8)}`,
    lastError: null,
  });
}

export async function tryAutoReconnectBarcodePrinter(): Promise<void> {
  if (isBarcodePrinterConnected()) return;
  if (bcAutoReconnectInFlight) return bcAutoReconnectInFlight;

  const runReconnect = async () => {
    const prefs = loadPrefs();
    const tryUsb = async () => {
      if (!isBarcodeUsbSupported()) return false;
      try {
        const usb = (navigator as NavigatorBarcodeHardware).usb;
        if (!usb) return false;
        const devices = await usb.getDevices();
        const matched =
          (prefs.lastUsbVendorId && prefs.lastUsbProductId
            ? devices.find(
                (d) =>
                  d.vendorId === prefs.lastUsbVendorId &&
                  d.productId === prefs.lastUsbProductId
              )
            : undefined) || (prefs.lastMethod === "webusb" ? devices[0] : undefined);
        if (matched) {
          await openAndClaimBarcodeUsb(matched);
          return true;
        }
      } catch {
        // Silent best-effort auto reconnect
      }
      return false;
    };

    const trySerial = async () => {
      if (!isBarcodeSerialSupported()) return false;
      try {
        const serial = (navigator as NavigatorBarcodeHardware).serial;
        if (!serial) return false;
        const ports = await serial.getPorts();
        const matched =
          (prefs.lastSerialVendorId
            ? ports.find((p) => {
                const info = p.getInfo?.();
                return (
                  info?.usbVendorId === prefs.lastSerialVendorId &&
                  (!prefs.lastSerialProductId ||
                    info?.usbProductId === prefs.lastSerialProductId)
                );
              })
            : undefined) || (prefs.lastMethod === "webserial" ? ports[0] : undefined);
        if (matched) {
          await openAndClaimBarcodeSerial(matched);
          return true;
        }
      } catch {
        // Silent best-effort auto reconnect
      }
      return false;
    };

    const tryBluetooth = async () => {
      if (!isBarcodeBluetoothSupported()) return false;
      try {
        const bt = (navigator as NavigatorBarcodeHardware).bluetooth;
        if (!bt?.getDevices) return false;
        const devices = await bt.getDevices();
        const matched =
          (prefs.lastBluetoothId
            ? devices.find((d) => d.id === prefs.lastBluetoothId)
            : undefined) ||
          (prefs.lastBluetoothName
            ? devices.find((d) => d.name === prefs.lastBluetoothName)
            : undefined) ||
          (prefs.lastMethod === "bluetooth" ? devices[0] : undefined);
        if (matched) {
          await openAndClaimBarcodeBluetooth(matched);
          return true;
        }
      } catch {
        // Silent best-effort auto reconnect
      }
      return false;
    };

    const orderedAttempts =
      prefs.lastMethod === "webserial"
        ? [trySerial, tryUsb, tryBluetooth]
        : prefs.lastMethod === "bluetooth"
          ? [tryBluetooth, trySerial, tryUsb]
          : [tryUsb, trySerial, tryBluetooth];

    for (const attempt of orderedAttempts) {
      if (isBarcodePrinterConnected()) break;
      const connected = await attempt();
      if (connected) break;
    }
  };

  bcAutoReconnectInFlight = runReconnect().finally(() => {
    bcAutoReconnectInFlight = null;
  });
  return bcAutoReconnectInFlight;
}

export async function connectBarcodeUsb(): Promise<BarcodePrinterState> {
  const usb = (navigator as NavigatorBarcodeHardware).usb;
  if (!usb) {
    const msg = "WebUSB is only supported in Chrome / Edge over HTTPS or localhost.";
    updateBarcodeState({ lastError: msg, isConnecting: false });
    throw new Error(msg);
  }

  updateBarcodeState({ isConnecting: true, lastError: null });
  try {
    const device = await usb.requestDevice({ filters: [] });
    await openAndClaimBarcodeUsb(device);
    return barcodeState;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    let friendly = raw;
    if (raw.toLowerCase().includes("no device selected")) {
      friendly = "No USB barcode printer was selected.";
    } else if (
      raw.toLowerCase().includes("claiminterface") ||
      raw.toLowerCase().includes("access denied") ||
      raw.toLowerCase().includes("unable to claim")
    ) {
      friendly =
        "Windows printer driver is locking WebUSB access. Try 'USB Serial (COM Port)' below, or install WinUSB driver (Zadig) for direct WebUSB.";
    }
    updateBarcodeState({ isConnecting: false, lastError: friendly });
    throw new Error(friendly);
  }
}

export async function connectBarcodeSerial(): Promise<BarcodePrinterState> {
  const serial = (navigator as NavigatorBarcodeHardware).serial;
  if (!serial) {
    const msg = "Web Serial is not supported in this browser. Use Chrome or Microsoft Edge.";
    updateBarcodeState({ lastError: msg, isConnecting: false });
    throw new Error(msg);
  }

  updateBarcodeState({ isConnecting: true, lastError: null });
  try {
    const port = await serial.requestPort();
    await openAndClaimBarcodeSerial(port);
    return barcodeState;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const friendly = raw.toLowerCase().includes("no port selected")
      ? "No serial port was selected."
      : raw;
    updateBarcodeState({ isConnecting: false, lastError: friendly });
    throw new Error(friendly);
  }
}

export async function connectBarcodeBluetooth(): Promise<BarcodePrinterState> {
  const bt = (navigator as NavigatorBarcodeHardware).bluetooth;
  if (!bt) {
    const msg = "Web Bluetooth is not supported in this browser.";
    updateBarcodeState({ lastError: msg, isConnecting: false });
    throw new Error(msg);
  }

  updateBarcodeState({ isConnecting: true, lastError: null });
  try {
    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: COMMON_BLE_LABEL_SERVICES,
    });
    await openAndClaimBarcodeBluetooth(device);
    return barcodeState;
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const friendly = raw.toLowerCase().includes("cancelled")
      ? "Bluetooth device selection cancelled."
      : raw;
    updateBarcodeState({ isConnecting: false, lastError: friendly });
    throw new Error(friendly);
  }
}

export async function disconnectBarcodePrinter(silent = false): Promise<void> {
  try {
    if (bcUsbDevice) {
      if (bcUsbInterfaceNumber !== null && bcUsbDevice.opened) {
        try {
          await bcUsbDevice.releaseInterface(bcUsbInterfaceNumber);
        } catch {
          // Ignore release failures
        }
      }
      if (bcUsbDevice.opened) {
        try {
          await bcUsbDevice.close();
        } catch {
          // Ignore close failures
        }
      }
    }
  } finally {
    bcUsbDevice = null;
    bcUsbInterfaceNumber = null;
    bcUsbEndpointNumber = null;
  }

  try {
    if (bcSerialPort) {
      await bcSerialPort.close();
    }
  } catch {
    // Ignore serial close failure
  } finally {
    bcSerialPort = null;
  }

  try {
    if (bcBleDevice?.gatt?.connected) {
      bcBleDevice.gatt.disconnect();
    }
  } finally {
    bcBleDevice = null;
    bcBleChar = null;
  }

  if (!silent) {
    savePrefs({
      lastMethod: undefined,
      lastUsbVendorId: undefined,
      lastUsbProductId: undefined,
      lastSerialVendorId: undefined,
      lastSerialProductId: undefined,
      lastBluetoothId: undefined,
      lastBluetoothName: undefined,
    });
  }

  updateBarcodeState({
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

export async function sendBarcodePrinterBytes(data: Uint8Array): Promise<number> {
  if (!isBarcodePrinterConnected()) {
    throw new Error("No Barcode Sticker Printer is connected.");
  }

  let totalWritten = 0;

  if (barcodeState.method === "webusb" && bcUsbDevice && bcUsbEndpointNumber !== null) {
    const chunkSize = bcUsbPacketSize;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const chunk = data.slice(offset, offset + chunkSize);
      const res = await bcUsbDevice.transferOut(bcUsbEndpointNumber, chunk);
      if (res.status !== "ok") {
        throw new Error(`USB transfer error: ${res.status}`);
      }
      totalWritten += res.bytesWritten || chunk.length;
    }
    updateBarcodeState({ lastBytesSent: totalWritten, lastError: null });
    return totalWritten;
  }

  if (barcodeState.method === "webserial" && bcSerialPort?.writable) {
    const writer = bcSerialPort.writable.getWriter();
    try {
      await writer.write(data);
      totalWritten = data.length;
    } finally {
      writer.releaseLock();
    }
    updateBarcodeState({ lastBytesSent: totalWritten, lastError: null });
    return totalWritten;
  }

  if (barcodeState.method === "bluetooth" && bcBleChar) {
    const chunkSize = 20;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const chunk = data.slice(offset, offset + chunkSize);
      if (bcBleChar.properties.writeWithoutResponse && bcBleChar.writeValueWithoutResponse) {
        await bcBleChar.writeValueWithoutResponse(chunk);
      } else if (bcBleChar.writeValueWithResponse) {
        await bcBleChar.writeValueWithResponse(chunk);
      } else if (bcBleChar.writeValue) {
        await bcBleChar.writeValue(chunk);
      } else {
        throw new Error("Bluetooth printer characteristic cannot write data.");
      }
      totalWritten += chunk.length;
      await sleep(18);
    }
    updateBarcodeState({ lastBytesSent: totalWritten, lastError: null });
    return totalWritten;
  }

  throw new Error("Barcode printer handle is unavailable.");
}

/**
 * Triggers hardware optical gap/label sensor auto-calibration on GoDEX (EZPL)
 * and TSPL thermal label printers so consecutive labels stay locked without drift.
 */
export async function calibrateBarcodePrinterSensor(): Promise<number> {
  const encoder = new TextEncoder();
  const cmd =
    barcodeState.commandLanguage === "tspl-native" ||
    barcodeState.commandLanguage === "tspl-bitmap"
      ? "GAPDETECT\r\n"
      : "~S,SENSOR\r\n";
  return sendBarcodePrinterBytes(encoder.encode(cmd));
}
