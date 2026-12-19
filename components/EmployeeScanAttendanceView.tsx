"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  doc, 
  setDoc,
  orderBy,
  limit 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { EmployeeItem } from "@/components/EmployeesView";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { 
  QrCode, 
  Camera, 
  CheckCircle2, 
  AlertCircle, 
  ArrowLeft, 
  RefreshCw, 
  Users, 
  Volume2, 
  Clock, 
  Sparkles, 
  UserCheck, 
  Calendar,
  X,
  Keyboard
} from "lucide-react";

export default function EmployeeScanAttendanceView() {
  const [scannerActive, setScannerActive] = useState<boolean>(false);
  const [scannerError, setScannerError] = useState<string>("");
  const [lastScannedEmployee, setLastScannedEmployee] = useState<EmployeeItem | null>(null);
  const [lastScanTime, setLastScanTime] = useState<string>("");
  const [scannedTodayList, setScannedTodayList] = useState<any[]>([]);
  const [manualIdInput, setManualIdInput] = useState<string>("");
  const [manualProcessing, setManualProcessing] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const lastScannedTimeRef = useRef<number>(0);
  const lastScannedCodeRef = useRef<string>("");

  const todayDate = new Date().toISOString().split("T")[0];

  // Play audio beep using Web Audio API on successful scan
  const playSuccessBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, audioCtx.currentTime); // A5 note
      osc.frequency.exponentialRampToValueAtTime(1760, audioCtx.currentTime + 0.15); // A6 note
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } catch {
      // Audio not supported or blocked
    }
  };

  // Load today's scanned attendance list
  const loadTodayScans = useCallback(async () => {
    try {
      const coll = collection(db, "employee_attendance");
      const q = query(
        coll, 
        where("date", "==", todayDate), 
        where("status", "==", "present")
      );
      const snap = await getDocs(q);
      const list: any[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() });
      });
      list.sort((a, b) => new Date(b.markedAt || 0).getTime() - new Date(a.markedAt || 0).getTime());
      setScannedTodayList(list);
    } catch (err) {
      console.warn("Could not load today's scans:", err);
    }
  }, [todayDate]);

  useEffect(() => {
    loadTodayScans();
  }, [loadTodayScans]);

  // Mark attendance in Firestore
  const processAttendanceForEmployeeId = useCallback(async (employeeId: string) => {
    const cleanId = employeeId.trim().replace(/[^0-9]/g, "");
    if (!cleanId) return;

    // Throttle duplicate scans within 4 seconds
    const now = Date.now();
    if (lastScannedCodeRef.current === cleanId && now - lastScannedTimeRef.current < 4000) {
      return;
    }
    lastScannedCodeRef.current = cleanId;
    lastScannedTimeRef.current = now;

    try {
      // Find employee by 8-digit employeeId
      const empColl = collection(db, "employees");
      const empQ = query(empColl, where("employeeId", "==", cleanId));
      const empSnap = await getDocs(empQ);

      if (empSnap.empty) {
        setToast({ 
          type: "error", 
          message: `Employee ID "${cleanId}" not registered in the system.` 
        });
        return;
      }

      const empDoc = empSnap.docs[0];
      const empData = empDoc.data();
      const empItem: EmployeeItem = {
        id: empDoc.id,
        employeeId: empData.employeeId,
        name: empData.name || "Employee",
        mobile: empData.mobile || "",
        city: empData.city || "",
        address: empData.address || "",
        role: empData.role || "Staff",
        wageType: empData.wageType || "monthly",
        salary: empData.salary || 0,
        aadharNumber: empData.aadharNumber || "",
        panNumber: empData.panNumber || "",
        profilePicUrl: empData.profilePicUrl || "",
        emergencyContacts: empData.emergencyContacts || [
          { relation: "Contact", name: "", mobile: "" },
          { relation: "Contact", name: "", mobile: "" },
        ],
        store: empData.store || "Main Branch",
        joiningDate: empData.joiningDate || "",
        status: empData.status || "active",
        createdAt: empData.createdAt || "",
      };

      // Record attendance for today
      const docId = `${todayDate}_${cleanId}`;
      const timeStr = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

      await setDoc(doc(db, "employee_attendance", docId), {
        id: docId,
        date: todayDate,
        employeeId: cleanId,
        employeeDocId: empDoc.id,
        employeeName: empItem.name,
        employeeRole: empItem.role,
        profilePicUrl: empItem.profilePicUrl || "",
        store: empItem.store,
        status: "present",
        markedAt: new Date().toISOString(),
        markedBy: "qr_scanner",
      });

      playSuccessBeep();
      setLastScannedEmployee(empItem);
      setLastScanTime(timeStr);
      setToast({ 
        type: "success", 
        message: `Attendance MARKED PRESENT for ${empItem.name} at ${timeStr}!` 
      });

      loadTodayScans();
    } catch (err: unknown) {
      console.error("Attendance scan recording error:", err);
      const msg = err instanceof Error ? err.message : "Failed to record scan attendance.";
      setToast({ type: "error", message: msg });
    }
  }, [todayDate, loadTodayScans]);

  // Start QR Camera Scanner
  const startScanner = async () => {
    setScannerError("");
    try {
      const scanner = new Html5Qrcode("qr-reader-container", {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      html5QrCodeRef.current = scanner;

      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          processAttendanceForEmployeeId(decodedText);
        },
        () => {
          // Frame decode error (normal for empty frames)
        }
      );

      setScannerActive(true);
    } catch (err: unknown) {
      console.error("Camera scanner error:", err);
      const msg = err instanceof Error ? err.message : "Could not start camera scanner";
      setScannerError(msg + ". Ensure camera permissions are granted or use manual ID entry below.");
      setScannerActive(false);
    }
  };

  // Stop Scanner
  const stopScanner = async () => {
    if (html5QrCodeRef.current && scannerActive) {
      try {
        await html5QrCodeRef.current.stop();
        html5QrCodeRef.current.clear();
      } catch (e) {
        console.warn("Scanner stop issue:", e);
      }
      setScannerActive(false);
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
        html5QrCodeRef.current.stop().catch(() => {});
      }
    };
  }, []);

  // Handle Manual ID Input
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualIdInput.trim()) return;
    setManualProcessing(true);
    await processAttendanceForEmployeeId(manualIdInput.trim());
    setManualIdInput("");
    setManualProcessing(false);
  };

  return (
    <div className="flex flex-1 min-h-0 md:h-screen flex-col bg-[#f3f5f8] font-sans text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/employees"
              className="flex h-8 w-8 items-center justify-center rounded border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-white/85 text-[#0f172a] border border-[#cbd5e1]">
                  <QrCode className="h-4 w-4" />
                </div>
                <h1 className="text-lg font-medium tracking-tight text-white">
                  Scan QR Attendance
                </h1>
                <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                  OPTICAL SCANNER
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/employees/attendance"
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] shadow-xs"
            >
              <Calendar className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>Attendance Sheet</span>
            </Link>

            <Link
              href="/employees/id-cards"
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] shadow-xs"
            >
              <span>Employee Badges</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main Scanner Workspace */}
      <div className="flex-1 md:overflow-y-auto p-3 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full">
          {/* Left Column: Camera Viewfinder (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden text-center">
              <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Camera className="h-4 w-4 text-[#0f172a]" />
                  <span className="text-xs font-medium text-[#0f172a] uppercase tracking-wider">
                    Optical QR Code Scanner
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${scannerActive ? "bg-[#15803d]" : "bg-[#8ba9cc]"}`} />
                  <span className="text-[11px] font-mono text-[#475569]">
                    {scannerActive ? "CAMERA LIVE" : "CAMERA PAUSED"}
                  </span>
                </div>
              </div>

              <div className="p-5">
              {/* QR Reader Box */}
              <div className="relative mx-auto w-full max-w-md aspect-square rounded-[3px] border-2 border-dashed border-[#cbd5e1] bg-[#142235] flex flex-col items-center justify-center overflow-hidden shadow-inner">
                <div id="qr-reader-container" className="h-full w-full" />

                {!scannerActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#142235]/95 text-white p-6 z-10">
                    <QrCode className="h-14 w-14 text-[#72ba8e] mb-3" />
                    <h3 className="text-sm font-medium">Camera Scanner Ready</h3>
                    <p className="text-xs text-[#bfd0e2] mt-1 max-w-xs text-center">
                      Click below to activate device webcam or phone camera to scan employee badges.
                    </p>
                    <button
                      onClick={startScanner}
                      className="mt-4 flex items-center gap-2 rounded border border-[#14532d] bg-[#15803d] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#166534] shadow-md cursor-pointer transition-all active:scale-95"
                    >
                      <Camera className="h-4 w-4" />
                      <span>Start Camera Scanner</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Scanner Controls */}
              <div className="mt-4 flex items-center justify-center gap-3">
                {scannerActive ? (
                  <button
                    onClick={stopScanner}
                    className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#f4f5f7] px-4 py-2 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer shadow-xs"
                  >
                    <span>Pause Camera</span>
                  </button>
                ) : (
                  <button
                    onClick={startScanner}
                    className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer shadow-xs"
                  >
                    <Camera className="h-4 w-4" />
                    <span>Turn On Camera</span>
                  </button>
                )}
              </div>

              {scannerError && (
                <div className="mt-3 flex items-center gap-2 rounded-[3px] bg-[#fcf3cf] border border-[#e7ce7e] p-2.5 text-xs text-[#78350f] text-left">
                  <AlertCircle className="h-4 w-4 text-[#946a1c] shrink-0" />
                  <span>{scannerError}</span>
                </div>
              )}
              </div>
            </div>

            {/* Manual 8-Digit ID Input Fallback */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 shadow-xs">
              <div className="flex items-center gap-2 mb-2 text-xs font-medium text-[#0f172a]">
                <Keyboard className="h-3.5 w-3.5 text-[#475569]" />
                <span>Manual 8-Digit Employee ID Entry (Scanner Backup)</span>
              </div>
              <form onSubmit={handleManualSubmit} className="flex gap-2">
                <input
                  type="text"
                  maxLength={8}
                  placeholder="Enter 8-digit numeric ID, e.g. 84920153"
                  value={manualIdInput}
                  onChange={(e) => setManualIdInput(e.target.value.replace(/[^0-9]/g, ""))}
                  className="flex-1 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
                <button
                  type="submit"
                  disabled={manualProcessing || manualIdInput.length !== 8}
                  className="rounded border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {manualProcessing ? "Marking..." : "Mark Present"}
                </button>
              </form>
            </div>
          </div>

          {/* Right Column: Scan Success Notification & Today's Scans (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* Last Scanned Employee Spotlight Banner */}
            {lastScannedEmployee ? (
              <div className="rounded-[3px] border-2 border-[#99d8b5] bg-[#ddf7ec] p-5 shadow-xs animate-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between pb-3 border-b border-[#99d8b5]">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-[#0e6b4c]" />
                    <span className="text-xs font-medium text-[#0e6b4c] uppercase tracking-wider">
                      ATTENDANCE RECORDED!
                    </span>
                  </div>
                  <span className="font-mono text-xs font-medium text-[#0e6b4c]">
                    {lastScanTime}
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  {lastScannedEmployee.profilePicUrl ? (
                    <img
                      src={lastScannedEmployee.profilePicUrl}
                      alt={lastScannedEmployee.name}
                      className="h-14 w-14 rounded-full object-cover border-2 border-[#99d8b5] shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full bg-[#d9f0e0] text-[#0e6b4c] border border-[#99d8b5] font-medium flex items-center justify-center text-xl shrink-0">
                      {lastScannedEmployee.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <h3 className="text-sm font-medium text-[#0f172a]">
                      {lastScannedEmployee.name}
                    </h3>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-[#0f172a] bg-white px-1.5 py-0.2 rounded border border-[#99d8b5]">
                        ID: {lastScannedEmployee.employeeId}
                      </span>
                      <span className="text-xs text-[#334155] font-medium">
                        {lastScannedEmployee.role}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#475569] block mt-0.5">
                      {lastScannedEmployee.store}
                    </span>
                  </div>
                </div>

                <div className="mt-3 rounded border border-[#99d8b5] bg-[#ddf7ec] p-2 text-center text-xs font-medium text-[#0e6b4c]">
                  STATUS: PRESENT FOR TODAY ({todayDate})
                </div>
              </div>
            ) : (
              <div className="rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center text-[#475569]">
                <UserCheck className="h-10 w-10 mx-auto mb-2 opacity-60" />
                <h4 className="text-xs font-medium text-[#0f172a]">Waiting for QR scan...</h4>
                <p className="text-[11px] text-[#475569] mt-1">
                  Point employee badge QR code at the camera.
                </p>
              </div>
            )}

            {/* Today's Scanned Log Feed */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                  <Clock className="h-3.5 w-3.5 text-[#0f172a]" />
                  <span>Scanned Today ({scannedTodayList.length})</span>
                </div>
                <span className="font-mono text-[10px] text-[#475569]">{todayDate}</span>
              </div>

              <div className="p-4">
              {scannedTodayList.length === 0 ? (
                <p className="text-xs text-[#475569] italic text-center py-4">
                  No staff members scanned today yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {scannedTodayList.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded border border-[#cbd5e1] bg-[#f4f5f7] p-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {item.profilePicUrl ? (
                          <img src={item.profilePicUrl} alt="" className="h-7 w-7 rounded-full object-cover shrink-0 border border-[#cbd5e1]" />
                        ) : (
                          <div className="h-7 w-7 rounded-full bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] font-medium flex items-center justify-center text-[10px] shrink-0">
                            {item.employeeName?.charAt(0) || "E"}
                          </div>
                        )}
                        <div>
                          <span className="font-medium text-[#0f172a] block truncate max-w-[140px]">
                            {item.employeeName}
                          </span>
                          <span className="font-mono text-[10px] text-[#475569]">
                            ID: {item.employeeId}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] text-[#0e6b4c] px-1.5 py-0.2 text-[9px] font-medium">
                          PRESENT
                        </span>
                        <span className="block text-[10px] font-mono text-[#475569] mt-0.5">
                          {item.markedAt ? new Date(item.markedAt).toLocaleTimeString() : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
