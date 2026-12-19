"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { 
  doc, 
  getDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  addDoc, 
  updateDoc, 
  orderBy,
  deleteDoc
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import { formatINR } from "@/lib/employeeUtils";
import type { EmployeeItem, EmergencyContact } from "@/components/EmployeesView";
import SearchableDropdown from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import QRCode from "qrcode";
import { 
  User, 
  Users, 
  Phone, 
  MapPin, 
  Building2, 
  CreditCard, 
  Calendar, 
  ArrowLeft, 
  QrCode, 
  Wallet, 
  Plus, 
  RefreshCw, 
  CheckCircle2, 
  AlertCircle, 
  ShieldAlert, 
  ChevronRight, 
  Eye, 
  X, 
  Download, 
  FileText, 
  History, 
  Check, 
  Clock, 
  Layers,
  Sparkles
} from "lucide-react";

export interface AdvanceInstallment {
  id: string;
  installmentNo: number;
  amount: number;
  paidDate: string;
  paymentMethod: "salary_deduction" | "cash" | "upi" | "bank_transfer";
  remarks?: string;
  recordedAt: string;
}

export interface EmployeeAdvance {
  id: string;
  employeeDocId: string;
  employeeId: string;
  employeeName: string;
  amount: number;
  reason: string;
  date: string;
  totalInstallments: number;
  paidAmount: number;
  remainingAmount: number;
  status: "active" | "repaid";
  installments: AdvanceInstallment[];
  createdAt: string;
  updatedAt?: string;
}

interface EmployeeDetailViewProps {
  employeeDocId: string;
}

export default function EmployeeDetailView({ employeeDocId }: EmployeeDetailViewProps) {
  const [employee, setEmployee] = useState<EmployeeItem | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<"profile" | "advances" | "attendance">("profile");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Image Modal
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);

  // Advances State
  const [advances, setAdvances] = useState<EmployeeAdvance[]>([]);
  const [loadingAdvances, setLoadingAdvances] = useState<boolean>(false);
  const [isAddAdvanceModalOpen, setIsAddAdvanceModalOpen] = useState<boolean>(false);
  const [savingAdvance, setSavingAdvance] = useState<boolean>(false);
  const [advanceForm, setAdvanceForm] = useState({
    amount: 5000,
    reason: "",
    date: new Date().toISOString().split("T")[0],
    totalInstallments: 3,
  });

  // Installment Payment Modal State
  const [selectedAdvanceForPayment, setSelectedAdvanceForPayment] = useState<EmployeeAdvance | null>(null);
  const [savingInstallment, setSavingInstallment] = useState<boolean>(false);
  const [installmentForm, setInstallmentForm] = useState({
    amount: 1000,
    paidDate: new Date().toISOString().split("T")[0],
    paymentMethod: "salary_deduction" as "salary_deduction" | "cash" | "upi" | "bank_transfer",
    remarks: "Monthly deduction",
  });

  // Attendance History state
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [loadingAttendance, setLoadingAttendance] = useState<boolean>(false);

  // Fetch Employee Doc
  const loadEmployee = useCallback(async () => {
    setLoading(true);
    try {
      const docRef = doc(db, "employees", employeeDocId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const d = snap.data();
        const emp: EmployeeItem = {
          id: snap.id,
          employeeId: d.employeeId || "00000000",
          name: d.name || "Unnamed",
          mobile: d.mobile || "—",
          city: d.city || "—",
          address: d.address || "",
          role: d.role || "Sales Executive",
          wageType: d.wageType || "monthly",
          salary: Number(d.salary) || 0,
          aadharNumber: d.aadharNumber || "",
          aadharFrontUrl: d.aadharFrontUrl || "",
          aadharBackUrl: d.aadharBackUrl || "",
          panNumber: d.panNumber || "",
          panImageUrl: d.panImageUrl || "",
          profilePicUrl: d.profilePicUrl || "",
          emergencyContacts: d.emergencyContacts || [
            { relation: "Father", name: "", mobile: "" },
            { relation: "Spouse", name: "", mobile: "" },
          ],
          store: d.store || "Main Branch",
          joiningDate: d.joiningDate || "",
          status: d.status || "active",
          createdAt: d.createdAt || "",
          updatedAt: d.updatedAt || "",
        };
        setEmployee(emp);

        // Generate QR Code containing the 8-digit Employee ID
        try {
          const url = await QRCode.toDataURL(emp.employeeId, {
            width: 250,
            margin: 1.5,
            color: { dark: "#0f172a", light: "#ffffff" },
          });
          setQrCodeDataUrl(url);
        } catch (qrErr) {
          console.warn("QR code generation error:", qrErr);
        }
      } else {
        setEmployee(null);
      }
    } catch (err) {
      console.error("Error loading employee details:", err);
      setToast({ type: "error", message: "Failed to load employee details." });
    } finally {
      setLoading(false);
    }
  }, [employeeDocId]);

  // Fetch Advances for this employee
  const loadAdvances = useCallback(async () => {
    if (!employee) return;
    setLoadingAdvances(true);
    try {
      const coll = collection(db, "employee_advances");
      const q = query(coll, where("employeeDocId", "==", employee.id));
      const snap = await getDocs(q);
      const list: EmployeeAdvance[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          employeeDocId: data.employeeDocId,
          employeeId: data.employeeId,
          employeeName: data.employeeName,
          amount: Number(data.amount) || 0,
          reason: data.reason || "",
          date: data.date || "",
          totalInstallments: Number(data.totalInstallments) || 1,
          paidAmount: Number(data.paidAmount) || 0,
          remainingAmount: Number(data.remainingAmount) || 0,
          status: data.status || "active",
          installments: data.installments || [],
          createdAt: data.createdAt || "",
          updatedAt: data.updatedAt || "",
        });
      });
      // Sort client-side by date descending
      list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setAdvances(list);
    } catch (err) {
      console.error("Error loading advances:", err);
      setToast({ type: "error", message: "Failed to load advances." });
    } finally {
      setLoadingAdvances(false);
    }
  }, [employee]);

  // Fetch Attendance History
  const loadAttendance = useCallback(async () => {
    if (!employee) return;
    setLoadingAttendance(true);
    try {
      const coll = collection(db, "employee_attendance");
      const q = query(coll, where("employeeId", "==", employee.employeeId));
      const snap = await getDocs(q);
      const list: any[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() });
      });
      list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setAttendanceRecords(list);
    } catch (err) {
      console.error("Error loading attendance history:", err);
    } finally {
      setLoadingAttendance(false);
    }
  }, [employee]);

  useEffect(() => {
    loadEmployee();
  }, [loadEmployee]);

  useEffect(() => {
    if (activeTab === "advances" && employee) {
      loadAdvances();
    } else if (activeTab === "attendance" && employee) {
      loadAttendance();
    }
  }, [activeTab, employee, loadAdvances, loadAttendance]);

  // Save New Advance
  const handleCreateAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;
    if (advanceForm.amount <= 0) {
      setToast({ type: "error", message: "Advance amount must be greater than 0." });
      return;
    }
    if (!advanceForm.reason.trim()) {
      setToast({ type: "error", message: "Please specify a reason for the advance." });
      return;
    }

    setSavingAdvance(true);
    try {
      const nowIso = new Date().toISOString();
      const payload: Omit<EmployeeAdvance, "id"> = {
        employeeDocId: employee.id,
        employeeId: employee.employeeId,
        employeeName: employee.name,
        amount: Number(advanceForm.amount),
        reason: advanceForm.reason.trim(),
        date: advanceForm.date,
        totalInstallments: Number(advanceForm.totalInstallments) || 1,
        paidAmount: 0,
        remainingAmount: Number(advanceForm.amount),
        status: "active",
        installments: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await addDoc(collection(db, "employee_advances"), payload);
      setToast({ type: "success", message: `Advance of ${formatINR(payload.amount)} recorded successfully!` });
      setIsAddAdvanceModalOpen(false);
      setAdvanceForm({
        amount: 5000,
        reason: "",
        date: new Date().toISOString().split("T")[0],
        totalInstallments: 3,
      });
      loadAdvances();
    } catch (err: unknown) {
      console.error("Error creating advance:", err);
      const msg = err instanceof Error ? err.message : "Failed to record advance";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingAdvance(false);
    }
  };

  // Record Installment Payment towards an Advance
  const handleRecordInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdvanceForPayment) return;
    if (installmentForm.amount <= 0) {
      setToast({ type: "error", message: "Installment amount must be greater than 0." });
      return;
    }

    setSavingInstallment(true);
    try {
      const newPaidAmount = selectedAdvanceForPayment.paidAmount + Number(installmentForm.amount);
      const newRemaining = Math.max(0, selectedAdvanceForPayment.amount - newPaidAmount);
      const isFullyPaid = newRemaining <= 0;

      const newInstallment: AdvanceInstallment = {
        id: `inst_${Date.now()}`,
        installmentNo: selectedAdvanceForPayment.installments.length + 1,
        amount: Number(installmentForm.amount),
        paidDate: installmentForm.paidDate,
        paymentMethod: installmentForm.paymentMethod,
        remarks: installmentForm.remarks.trim() || undefined,
        recordedAt: new Date().toISOString(),
      };

      const updatedInstallments = [...selectedAdvanceForPayment.installments, newInstallment];

      await updateDoc(doc(db, "employee_advances", selectedAdvanceForPayment.id), {
        paidAmount: newPaidAmount,
        remainingAmount: newRemaining,
        status: isFullyPaid ? "repaid" : "active",
        installments: updatedInstallments,
        updatedAt: new Date().toISOString(),
      });

      setToast({ 
        type: "success", 
        message: `Installment of ${formatINR(newInstallment.amount)} recorded! Remaining: ${formatINR(newRemaining)}` 
      });
      setSelectedAdvanceForPayment(null);
      loadAdvances();
    } catch (err: unknown) {
      console.error("Error recording installment:", err);
      const msg = err instanceof Error ? err.message : "Failed to record installment";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingInstallment(false);
    }
  };

  // Advances summary calculations
  const totalAdvanceAmount = advances.reduce((acc, a) => acc + a.amount, 0);
  const totalRepaidAmount = advances.reduce((acc, a) => acc + a.paidAmount, 0);
  const totalOutstanding = advances.reduce((acc, a) => acc + a.remainingAmount, 0);

  if (loading) {
    return (
      <div className="flex flex-1 min-h-[60vh] md:h-screen items-center justify-center bg-[#f3f5f8] font-sans">
        <div className="flex flex-col items-center gap-2">
          <RefreshCw className="h-6 w-6 animate-spin text-[#2e6f52]" />
          <span className="text-xs text-[#475569] font-mono">Loading employee profile...</span>
        </div>
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="flex flex-1 min-h-[60vh] md:h-screen flex-col items-center justify-center bg-[#f3f5f8] p-6 text-center font-sans">
        <AlertCircle className="h-10 w-10 text-[#475569] mb-2" />
        <h2 className="text-base font-medium text-[#0f172a]">Employee Not Found</h2>
        <p className="text-xs text-[#475569] mt-1 max-w-sm">
          The requested employee record does not exist or has been removed.
        </p>
        <Link
          href="/employees"
          className="mt-4 flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Employee Directory</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 md:h-screen flex-col bg-[#f3f5f8] font-sans text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Breadcrumb & Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/employees"
              className="flex h-8 w-8 items-center justify-center rounded border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white transition-colors"
              title="Back to Employees"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <div className="flex items-center gap-3">
              {employee.profilePicUrl ? (
                <img
                  src={employee.profilePicUrl}
                  alt={employee.name}
                  className="h-11 w-11 rounded-full object-cover border-2 border-[#96410f] shrink-0"
                />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/85 text-[#b85418] font-medium border border-[#cbd5e1] shrink-0 text-base">
                  {employee.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-medium tracking-tight text-white">
                    {employee.name}
                  </h1>
                  <span className="rounded bg-white/85 border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                    ID: {employee.employeeId}
                  </span>
                  <span className={`inline-flex items-center gap-1 rounded px-2 py-0.2 text-[9px] font-medium capitalize ${
                    employee.status === "active"
                      ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                      : "bg-white text-[#4d6278] border border-[#cbd5e1]"
                  }`}>
                    {employee.status}
                  </span>
                </div>
                <p className="text-xs text-white/85 flex items-center gap-2 mt-0.5">
                  <span className="font-medium text-white">{employee.role}</span>
                  <span>•</span>
                  <span>{employee.store}</span>
                  <span>•</span>
                  <span className="font-mono">{employee.mobile}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/employees/id-cards"
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] shadow-xs cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>View ID Card</span>
            </Link>

            <button
              onClick={() => {
                if (activeTab === "advances") loadAdvances();
                else if (activeTab === "attendance") loadAttendance();
                else loadEmployee();
              }}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] shadow-xs cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tab Navigation Strip */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 pt-2">
        <div className="flex items-center gap-2 text-xs font-medium overflow-x-auto whitespace-nowrap">
          <button
            onClick={() => setActiveTab("profile")}
            className={`flex items-center gap-2 pb-2 px-3 border-b-2 font-medium transition-colors cursor-pointer ${
              activeTab === "profile"
                ? "border-[#14532d] text-[#0f172a]"
                : "border-transparent text-[#475569] hover:text-[#0f172a]"
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Profile & KYC Details</span>
          </button>

          <button
            onClick={() => setActiveTab("advances")}
            className={`flex items-center gap-2 pb-2 px-3 border-b-2 font-medium transition-colors cursor-pointer ${
              activeTab === "advances"
                ? "border-[#14532d] text-[#0f172a]"
                : "border-transparent text-[#475569] hover:text-[#0f172a]"
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Salary Advances & Installments</span>
            {advances.filter((a) => a.status === "active").length > 0 && (
              <span className="rounded bg-[#fcf3cf] border border-[#e7ce7e] text-[#78350f] px-1.5 py-0.2 text-[9px] font-mono font-medium">
                {advances.filter((a) => a.status === "active").length} ACTIVE
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("attendance")}
            className={`flex items-center gap-2 pb-2 px-3 border-b-2 font-medium transition-colors cursor-pointer ${
              activeTab === "attendance"
                ? "border-[#14532d] text-[#0f172a]"
                : "border-transparent text-[#475569] hover:text-[#0f172a]"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Attendance History</span>
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 md:overflow-y-auto p-3 sm:p-6">
        {/* ================= TAB 1: PROFILE & KYC DETAILS ================= */}
        {activeTab === "profile" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 w-full">
            {/* Left 2 Cols: Details & Documents */}
            <div className="lg:col-span-2 space-y-6">
              {/* Personal & Compensation Card */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#0f172a]">
                    Employment & Compensation
                  </h3>
                  <span className="rounded bg-white/85 border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-medium uppercase text-[#b85418]">
                    {employee.wageType}
                  </span>
                </div>

                <div className="p-5 grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">Role</span>
                    <span className="font-medium text-[#0f172a]">{employee.role}</span>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">Store Branch</span>
                    <span className="font-medium text-[#0f172a]">{employee.store}</span>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">
                      {employee.wageType === "monthly" ? "Monthly Salary" : "Daily Wage Rate"}
                    </span>
                    <span className="text-sm font-mono font-medium text-[#0e6b4c]">
                      {formatINR(employee.salary)}
                      <span className="text-[10px] text-[#475569] font-normal">
                        {employee.wageType === "monthly" ? " /month" : " /day"}
                      </span>
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">Mobile Number</span>
                    <a href={`tel:${employee.mobile}`} className="font-mono font-medium text-[#b85418] hover:underline">
                      {employee.mobile}
                    </a>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">City</span>
                    <span className="font-medium text-[#0f172a]">{employee.city}</span>
                  </div>

                  <div>
                    <span className="text-[11px] text-[#475569] block mb-0.5">Joining Date</span>
                    <span className="font-mono text-[#334155]">{employee.joiningDate || "—"}</span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-[11px] text-[#475569] block mb-0.5">Residential Address</span>
                    <span className="text-[#0f172a]">{employee.address || "No address provided."}</span>
                  </div>
                </div>
              </div>

              {/* KYC Identification Documents (Aadhar & PAN ImageKit) */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
                <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#0f172a]">
                    KYC Identification (ImageKit Verified)
                  </h3>
                  <CreditCard className="h-4 w-4 text-[#0f172a]" />
                </div>

                <div className="p-5 space-y-4">
                  {/* Aadhar Card Details */}
                  <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-[#0f172a]">Aadhar Card</span>
                      <span className="font-mono text-xs font-medium text-[#0f172a] tracking-wider">
                        {employee.aadharNumber || "Not Provided"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div>
                        <span className="text-[10px] font-medium text-[#475569] block mb-1">Aadhar Front</span>
                        {employee.aadharFrontUrl ? (
                          <div 
                            onClick={() => setPreviewImage({ url: employee.aadharFrontUrl!, title: `${employee.name} - Aadhar Front` })}
                            className="group relative h-28 rounded border border-[#cbd5e1] bg-white overflow-hidden cursor-pointer shadow-2xs hover:border-[#0284c7] transition-colors"
                          >
                            <img src={employee.aadharFrontUrl} alt="Aadhar Front" className="h-full w-full object-cover" />
                            <div className="absolute inset-0 bg-[#14345c]/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-medium">
                              <Eye className="h-4 w-4 mr-1" /> View Full
                            </div>
                          </div>
                        ) : (
                          <div className="h-28 rounded border border-dashed border-[#cbd5e1] bg-white flex flex-col items-center justify-center text-[#475569] text-xs">
                            <FileText className="h-5 w-5 mb-1" />
                            <span>No Front Image</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <span className="text-[10px] font-medium text-[#475569] block mb-1">Aadhar Back</span>
                        {employee.aadharBackUrl ? (
                          <div 
                            onClick={() => setPreviewImage({ url: employee.aadharBackUrl!, title: `${employee.name} - Aadhar Back` })}
                            className="group relative h-28 rounded border border-[#cbd5e1] bg-white overflow-hidden cursor-pointer shadow-2xs hover:border-[#0284c7] transition-colors"
                          >
                            <img src={employee.aadharBackUrl} alt="Aadhar Back" className="h-full w-full object-cover" />
                            <div className="absolute inset-0 bg-[#14345c]/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-medium">
                              <Eye className="h-4 w-4 mr-1" /> View Full
                            </div>
                          </div>
                        ) : (
                          <div className="h-28 rounded border border-dashed border-[#cbd5e1] bg-white flex flex-col items-center justify-center text-[#475569] text-xs">
                            <FileText className="h-5 w-5 mb-1" />
                            <span>No Back Image</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* PAN Card Details */}
                  <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-[#0f172a]">PAN Card</span>
                      <span className="font-mono text-xs font-medium uppercase text-[#0f172a] tracking-wider">
                        {employee.panNumber || "Not Provided"}
                      </span>
                    </div>

                    <div className="mt-3">
                      <span className="text-[10px] font-medium text-[#475569] block mb-1">PAN Card Image</span>
                      {employee.panImageUrl ? (
                        <div 
                          onClick={() => setPreviewImage({ url: employee.panImageUrl!, title: `${employee.name} - PAN Card` })}
                          className="group relative h-36 max-w-sm rounded border border-[#cbd5e1] bg-white overflow-hidden cursor-pointer shadow-2xs hover:border-[#0284c7] transition-colors"
                        >
                          <img src={employee.panImageUrl} alt="PAN Card" className="h-full w-full object-cover" />
                          <div className="absolute inset-0 bg-[#14345c]/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-medium">
                            <Eye className="h-4 w-4 mr-1" /> View Full Image
                          </div>
                        </div>
                      ) : (
                        <div className="h-24 max-w-sm rounded border border-dashed border-[#cbd5e1] bg-white flex flex-col items-center justify-center text-[#475569] text-xs">
                          <CreditCard className="h-5 w-5 mb-1" />
                          <span>No PAN Image Uploaded</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Emergency Contacts Card */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
                <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#0f172a]">
                    Emergency Contact Details
                  </h3>
                  <ShieldAlert className="h-4 w-4 text-[#8b1e2b]" />
                </div>

                <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Contact 1 */}
                  <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-[#0f172a]">
                        {employee.emergencyContacts?.[0]?.name || "Not specified"}
                      </span>
                      <span className="rounded bg-[#f6dfe1] border border-[#e2b4b4] text-[#8b1e2b] px-1.5 py-0.2 text-[9px] font-medium">
                        {employee.emergencyContacts?.[0]?.relation || "Primary"}
                      </span>
                    </div>
                    <a
                      href={`tel:${employee.emergencyContacts?.[0]?.mobile}`}
                      className="text-xs font-mono text-[#b85418] hover:underline flex items-center gap-1 mt-1"
                    >
                      <Phone className="h-3 w-3" />
                      <span>{employee.emergencyContacts?.[0]?.mobile || "—"}</span>
                    </a>
                  </div>

                  {/* Contact 2 */}
                  <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-[#0f172a]">
                        {employee.emergencyContacts?.[1]?.name || "Not specified"}
                      </span>
                      <span className="rounded bg-[#eef7fc] border border-[#cbd5e1] text-[#b85418] px-1.5 py-0.2 text-[9px] font-medium">
                        {employee.emergencyContacts?.[1]?.relation || "Secondary"}
                      </span>
                    </div>
                    <a
                      href={`tel:${employee.emergencyContacts?.[1]?.mobile}`}
                      className="text-xs font-mono text-[#b85418] hover:underline flex items-center gap-1 mt-1"
                    >
                      <Phone className="h-3 w-3" />
                      <span>{employee.emergencyContacts?.[1]?.mobile || "—"}</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: QR Code & ID Card Card */}
            <div className="space-y-6">
              {/* QR Code Identification Card */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden text-center">
                <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-[#0f172a]">
                    Employee QR Code
                  </h3>
                </div>

                <div className="p-5">
                <div className="mx-auto flex flex-col items-center justify-center p-3 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] max-w-[220px]">
                  {qrCodeDataUrl ? (
                    <img src={qrCodeDataUrl} alt="Employee QR Code" className="h-44 w-44 rounded bg-white p-1 border border-[#dbe6f0]" />
                  ) : (
                    <div className="h-44 w-44 flex items-center justify-center text-[#475569]">
                      <QrCode className="h-10 w-10 animate-pulse" />
                    </div>
                  )}
                  <span className="mt-2 font-mono font-medium text-sm text-[#0f172a] tracking-wider">
                    {employee.employeeId}
                  </span>
                  <span className="text-[10px] text-[#475569]">Scan for Attendance</span>
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  <a
                    href={qrCodeDataUrl}
                    download={`QR_${employee.employeeId}_${employee.name}.png`}
                    className="flex items-center justify-center gap-1.5 rounded border border-[#cbd5e1] bg-[#f4f5f7] py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] shadow-xs cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download QR Code Image</span>
                  </a>

                  <Link
                    href="/employees/id-cards"
                    className="flex items-center justify-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] py-1.5 text-xs font-medium text-white hover:bg-[#166534] shadow-xs cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Open Printable ID Card</span>
                  </Link>
                </div>
                </div>
              </div>

              {/* Quick Summary Card */}
              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 border-l-4 border-l-[#2e6f52]">
                <span className="text-xs font-medium text-[#0e6b4c] block mb-1">
                  8-Digit POS Unique Identification
                </span>
                <p className="text-[11px] text-[#334155] leading-relaxed">
                  Employee ID <span className="font-mono font-medium text-[#0f172a]">{employee.employeeId}</span> is configured for automated optical QR barcode attendance scanning and payroll advance accounting.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: SALARY ADVANCES & INSTALLMENTS ================= */}
        {activeTab === "advances" && (
          <div className="space-y-6 w-full">
            {/* Advance Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-4 shadow-xs">
                <span className="text-[11px] font-medium text-[#b85418] uppercase tracking-wider block">
                  Total Advance Given
                </span>
                <span className="mt-1 text-xl font-mono font-medium text-[#0f172a] block">
                  {formatINR(totalAdvanceAmount)}
                </span>
                <span className="text-[10px] text-[#475569]">lifetime advances</span>
              </div>

              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 shadow-xs">
                <span className="text-[11px] font-medium text-[#0e6b4c] uppercase tracking-wider block">
                  Total Repaid / Deducted
                </span>
                <span className="mt-1 text-xl font-mono font-medium text-[#0e6b4c] block">
                  {formatINR(totalRepaidAmount)}
                </span>
                <span className="text-[10px] text-[#0e6b4c]">recorded installments</span>
              </div>

              <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-4 shadow-xs">
                <span className="text-[11px] font-medium text-[#78350f] uppercase tracking-wider block">
                  Outstanding Balance
                </span>
                <span className="mt-1 text-xl font-mono font-medium text-[#5c3e0b] block">
                  {formatINR(totalOutstanding)}
                </span>
                <span className="text-[10px] text-[#78350f]">balance remaining to recover</span>
              </div>
            </div>

            {/* Header + Add Advance Button */}
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium text-[#0f172a]">Salary Advances Record</h3>
                <p className="text-xs text-[#475569]">
                  Record advance salary payments and track recovery through installments.
                </p>
              </div>

              <button
                onClick={() => setIsAddAdvanceModalOpen(true)}
                className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] shadow-xs cursor-pointer active:scale-95"
              >
                <Plus className="h-4 w-4" />
                <span>Add Advance</span>
              </button>
            </div>

            {/* Advances List */}
            {loadingAdvances ? (
              <div className="flex h-40 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white">
                <RefreshCw className="h-5 w-5 animate-spin text-[#2e6f52]" />
              </div>
            ) : advances.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center">
                <Wallet className="h-8 w-8 text-[#475569] mb-2" />
                <h4 className="text-xs font-medium text-[#0f172a]">No Salary Advances</h4>
                <p className="text-[11px] text-[#475569] mt-0.5">
                  No advances have been recorded for {employee.name}.
                </p>
                <button
                  onClick={() => setIsAddAdvanceModalOpen(true)}
                  className="mt-3 flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3 py-1 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Record First Advance</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {advances.map((adv) => {
                  const percentPaid = adv.amount > 0 ? Math.min(100, Math.round((adv.paidAmount / adv.amount) * 100)) : 0;
                  return (
                    <div
                      key={adv.id}
                      className="rounded-[3px] border border-[#cbd5e1] bg-white p-5 shadow-xs space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#dbe6f0] pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-base font-mono font-medium text-[#0f172a]">
                              {formatINR(adv.amount)}
                            </span>
                            <span className={`rounded px-2 py-0.2 text-[10px] font-medium uppercase ${
                              adv.status === "repaid"
                                ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                                : "bg-[#fcf3cf] text-[#78350f] border border-[#e7ce7e]"
                            }`}>
                              {adv.status === "repaid" ? "Fully Repaid" : "Active Recovery"}
                            </span>
                          </div>
                          <p className="text-xs text-[#334155] mt-0.5">
                            <span className="font-medium text-[#0f172a]">Reason:</span> {adv.reason}
                          </p>
                          <div className="text-[10px] text-[#475569] flex items-center gap-2 mt-0.5 font-mono">
                            <span>Given on: {adv.date}</span>
                            <span>•</span>
                            <span>Scheme: {adv.totalInstallments} Installment(s)</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {adv.status !== "repaid" && (
                            <button
                              onClick={() => {
                                setSelectedAdvanceForPayment(adv);
                                const suggested = Math.round(adv.remainingAmount / Math.max(1, (adv.totalInstallments - adv.installments.length)));
                                setInstallmentForm({
                                  amount: Math.min(adv.remainingAmount, suggested || adv.remainingAmount),
                                  paidDate: new Date().toISOString().split("T")[0],
                                  paymentMethod: "salary_deduction",
                                  remarks: `Installment #${adv.installments.length + 1}`,
                                });
                              }}
                              className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#166534] shadow-xs cursor-pointer active:scale-95"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Record Installment</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Repayment Progress Bar */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-[#475569] text-[11px]">
                            Repaid: <strong className="font-mono text-[#0e6b4c]">{formatINR(adv.paidAmount)}</strong>
                          </span>
                          <span className="text-[#475569] text-[11px]">
                            Remaining: <strong className="font-mono text-[#78350f]">{formatINR(adv.remainingAmount)}</strong> ({percentPaid}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#e2eaf2] overflow-hidden">
                          <div
                            className="h-full transition-all duration-300 bg-[#15803d]"
                            style={{ width: `${percentPaid}%` }}
                          />
                        </div>
                      </div>

                      {/* Installment History Table */}
                      <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                        <span className="text-[11px] font-medium text-[#0f172a] block mb-2">
                          Installment Payment Records ({adv.installments.length})
                        </span>

                        {adv.installments.length === 0 ? (
                          <p className="text-[11px] text-[#475569] italic">
                            No installment payments recorded yet for this advance.
                          </p>
                        ) : (
                          <>
                          {/* Mobile Installment Cards */}
                          <div className="md:hidden space-y-2">
                            {adv.installments.map((inst) => (
                              <div key={inst.id} className="rounded border border-[#cbd5e1] bg-white p-2.5 flex items-center justify-between gap-2 text-xs">
                                <div>
                                  <span className="font-mono text-[#475569]">#{inst.installmentNo}</span>
                                  <span className="mx-1.5 text-[#a9c3e2]">•</span>
                                  <span className="font-mono text-[#0f172a]">{inst.paidDate}</span>
                                  <p className="text-[11px] capitalize text-[#475569] mt-0.5">
                                    {inst.paymentMethod.replace("_", " ")} {inst.remarks ? `— ${inst.remarks}` : ""}
                                  </p>
                                </div>
                                <span className="font-mono font-medium text-[#0e6b4c] shrink-0">{formatINR(inst.amount)}</span>
                              </div>
                            ))}
                          </div>

                          <div className="hidden md:block overflow-x-auto rounded border border-[#cbd5e1] bg-white">
                            <table className="w-full text-left text-xs text-[#334155] border-collapse">
                              <thead className="bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[10px] uppercase font-medium text-[#113147]">
                                <tr>
                                  <th className="px-3 py-2 border-r border-[#6eb8e1]">#</th>
                                  <th className="px-3 py-2 border-r border-[#6eb8e1]">Date</th>
                                  <th className="px-3 py-2 border-r border-[#6eb8e1]">Amount</th>
                                  <th className="px-3 py-2 border-r border-[#6eb8e1]">Method</th>
                                  <th className="px-3 py-2">Remarks</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#dbe6f0]">
                                {adv.installments.map((inst, idx) => (
                                  <tr key={inst.id} className={`text-[11px] ${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc]`}>
                                    <td className="px-3 py-1.5 font-mono text-[#475569] border-r border-[#dbe6f0]">#{inst.installmentNo}</td>
                                    <td className="px-3 py-1.5 font-mono border-r border-[#dbe6f0]">{inst.paidDate}</td>
                                    <td className="px-3 py-1.5 font-mono font-medium text-[#0e6b4c] border-r border-[#dbe6f0]">
                                      {formatINR(inst.amount)}
                                    </td>
                                    <td className="px-3 py-1.5 capitalize border-r border-[#dbe6f0]">
                                      {inst.paymentMethod.replace("_", " ")}
                                    </td>
                                    <td className="px-3 py-1.5 text-[#475569]">{inst.remarks || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: ATTENDANCE HISTORY ================= */}
        {activeTab === "attendance" && (
          <div className="space-y-4 w-full">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium text-[#0f172a]">Attendance Log</h3>
                <p className="text-xs text-[#475569]">
                  Review historical attendance records marked manually or via QR scanner.
                </p>
              </div>

              <Link
                href="/employees/attendance"
                className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#eef7fc] shadow-xs"
              >
                <span>Daily Attendance Sheet</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {loadingAttendance ? (
              <div className="flex h-36 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white">
                <RefreshCw className="h-5 w-5 animate-spin text-[#2e6f52]" />
              </div>
            ) : attendanceRecords.length === 0 ? (
              <div className="flex h-40 flex-col items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center text-xs text-[#475569]">
                <Calendar className="h-6 w-6 text-[#475569] mb-1" />
                <span>No attendance records found yet for this employee.</span>
              </div>
            ) : (
              <div className="overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs">
                {/* Mobile Attendance Cards */}
                <div className="md:hidden p-3 space-y-2 bg-[#f3f5f8]">
                  {attendanceRecords.map((rec) => (
                    <div key={rec.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-mono font-medium text-[#0f172a]">{rec.date}</p>
                        <p className="text-[11px] text-[#475569] mt-0.5">
                          {rec.markedBy === "qr_scanner" ? "QR Scanner" : "Manual Sheet"} • {rec.markedAt ? new Date(rec.markedAt).toLocaleTimeString() : "—"}
                        </p>
                      </div>
                      <span className={`rounded border px-2.5 py-0.5 text-[10px] font-medium shrink-0 ${
                        rec.status === "present"
                          ? "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]"
                          : rec.status === "half_day"
                            ? "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]"
                            : "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                      }`}>
                        {rec.status === "present" ? "PRESENT" : rec.status === "half_day" ? "HALF DAY" : "ABSENT"}
                      </span>
                    </div>
                  ))}
                </div>

                <table className="hidden md:table w-full text-left text-xs text-[#334155] border-collapse">
                  <thead className="bg-[#83c7ed] text-[#0f172a] text-[10px] font-medium uppercase text-[#113147] border-b border-[#60acd6]">
                    <tr>
                      <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Date</th>
                      <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Status</th>
                      <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Marked By</th>
                      <th className="px-4 py-2.5">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#dbe6f0]">
                    {attendanceRecords.map((rec, idx) => (
                      <tr key={rec.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc]`}>
                        <td className="px-4 py-2.5 font-mono font-medium text-[#0f172a] border-r border-[#dbe6f0]">{rec.date}</td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                          {rec.status === "present" && (
                            <span className="rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium">
                              PRESENT
                            </span>
                          )}
                          {rec.status === "half_day" && (
                            <span className="rounded bg-[#fcf3cf] text-[#78350f] border border-[#e7ce7e] px-2 py-0.5 text-[10px] font-medium">
                              HALF DAY
                            </span>
                          )}
                          {rec.status === "absent" && (
                            <span className="rounded bg-[#f6dfe1] text-[#8b1e2b] border border-[#e2b4b4] px-2 py-0.5 text-[10px] font-medium">
                              ABSENT
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 capitalize text-[#334155] border-r border-[#dbe6f0]">
                          {rec.markedBy === "qr_scanner" ? "QR Scanner" : "Manual Sheet"}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] font-mono text-[#475569]">
                          {rec.markedAt ? new Date(rec.markedAt).toLocaleTimeString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: Add Advance */}
      {isAddAdvanceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-5 py-3">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-white text-[#b85418] border border-[#cbd5e1]">
                  <Wallet className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Add Salary Advance</h3>
                  <p className="text-[11px] text-white/85">For {employee.name} (ID: {employee.employeeId})</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddAdvanceModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAdvance} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1">
                  Advance Amount (₹) *
                </label>
                <input
                  type="number"
                  min={100}
                  required
                  value={advanceForm.amount}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, amount: parseFloat(e.target.value) || 0 })}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1">
                  Reason for Advance *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Medical emergency, Festival advance, House rent"
                  value={advanceForm.reason}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, reason: e.target.value })}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Advance Date *
                  </label>
                  <CustomDateTimePicker
                    mode="date"
                    size="sm"
                    allowClear={false}
                    value={advanceForm.date}
                    onChange={(val) => setAdvanceForm({ ...advanceForm, date: val })}
                    placeholder="Select advance date..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Recovery Installments *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    required
                    value={advanceForm.totalInstallments}
                    onChange={(e) => setAdvanceForm({ ...advanceForm, totalInstallments: parseInt(e.target.value) || 1 })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#dbe6f0] pt-3">
                <button
                  type="button"
                  onClick={() => setIsAddAdvanceModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdvance}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {savingAdvance && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Advance</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Installment Payment */}
      {selectedAdvanceForPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-5 py-3">
              <div>
                <h3 className="text-sm font-medium text-white">Record Installment Payment</h3>
                <p className="text-[11px] text-white/85">
                  Advance: {formatINR(selectedAdvanceForPayment.amount)} (Remaining: {formatINR(selectedAdvanceForPayment.remainingAmount)})
                </p>
              </div>
              <button
                onClick={() => setSelectedAdvanceForPayment(null)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordInstallment} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1">
                  Payment Amount (₹) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={selectedAdvanceForPayment.remainingAmount}
                  required
                  value={installmentForm.amount}
                  onChange={(e) => setInstallmentForm({ ...installmentForm, amount: parseFloat(e.target.value) || 0 })}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Payment Date *
                  </label>
                  <CustomDateTimePicker
                    mode="date"
                    size="sm"
                    allowClear={false}
                    value={installmentForm.paidDate}
                    onChange={(val) => setInstallmentForm({ ...installmentForm, paidDate: val })}
                    placeholder="Select payment date..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Payment Method *
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={installmentForm.paymentMethod}
                    onChange={(val) =>
                      setInstallmentForm({
                        ...installmentForm,
                        paymentMethod: val as "salary_deduction" | "cash" | "upi" | "bank_transfer",
                      })
                    }
                    searchPlaceholder="Search method..."
                    options={[
                      { value: "salary_deduction", label: "Salary Deduction" },
                      { value: "cash", label: "Cash" },
                      { value: "upi", label: "UPI" },
                      { value: "bank_transfer", label: "Bank Transfer" },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1">
                  Remarks / Note
                </label>
                <input
                  type="text"
                  placeholder="e.g. Deducted from October salary"
                  value={installmentForm.remarks}
                  onChange={(e) => setInstallmentForm({ ...installmentForm, remarks: e.target.value })}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#dbe6f0] pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedAdvanceForPayment(null)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingInstallment}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {savingInstallment && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Installment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Image Preview Lightbox */}
      {previewImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4">
          <div className="relative max-w-3xl max-h-[90vh] flex flex-col items-center">
            <div className="flex w-full items-center justify-between pb-2 text-white text-xs font-medium">
              <span>{previewImage.title}</span>
              <button
                onClick={() => setPreviewImage(null)}
                className="rounded-full bg-white/20 p-1.5 hover:bg-white/30"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewImage.url}
              alt={previewImage.title}
              className="max-h-[80vh] w-auto rounded-[3px] object-contain border border-white/20 shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
