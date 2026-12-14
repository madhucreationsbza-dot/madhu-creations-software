"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { 
  collection, 
  addDoc, 
  getDocs, 
  deleteDoc, 
  doc, 
  updateDoc, 
  query, 
  orderBy, 
  limit, 
  startAfter, 
  getCountFromServer,
  type DocumentSnapshot 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import EmployeeBulkUploadModal from "@/components/EmployeeBulkUploadModal";
import SearchableDropdown from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import {
  bumpSequentialEmployeeCounter,
  peekNextSequentialEmployeeId,
  uploadFileToImageKit,
  formatINR,
  EMPLOYEE_ROLES,
} from "@/lib/employeeUtils";
import * as XLSX from "xlsx";
import { 
  Users, 
  UserPlus, 
  Plus, 
  Search, 
  Trash2, 
  Edit3, 
  RefreshCw, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Phone, 
  MapPin, 
  Building2, 
  FileSpreadsheet, 
  Sparkles, 
  AlertCircle,
  Eye,
  Camera,
  Upload,
  UploadCloud,
  CreditCard,
  FileText,
  BadgeCheck,
  QrCode,
  ShieldAlert,
  Wallet,
  Calendar,
  Image as ImageIcon
} from "lucide-react";

export interface EmergencyContact {
  relation: string;
  name: string;
  mobile: string;
}

export interface EmployeeItem {
  id: string;
  employeeId: string; // 8-digit numeric auto unique
  name: string;
  mobile: string;
  city: string;
  address: string;
  role: string;
  wageType: "monthly" | "daily";
  salary: number; // Monthly salary or daily wages in ₹

  // Identification
  aadharNumber: string;
  aadharFrontUrl?: string;
  aadharBackUrl?: string;
  panNumber: string;
  panImageUrl?: string;

  // Profile Picture
  profilePicUrl?: string;

  // Two Emergency Contacts
  emergencyContacts: [EmergencyContact, EmergencyContact];

  store: string;
  joiningDate: string;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt?: string;
}

const PAGE_SIZE = 24;

const RELATIONS = ["Father", "Mother", "Spouse", "Brother", "Sister", "Friend", "Other"];

function getDefaultEmployeeFormData(): Omit<EmployeeItem, "id"> {
  const today = new Date().toISOString().split("T")[0];
  return {
    employeeId: "1",
    name: "",
    mobile: "",
    city: "Hyderabad",
    address: "",
    role: "Sales Executive",
    wageType: "monthly",
    salary: 18000,
    aadharNumber: "",
    aadharFrontUrl: "",
    aadharBackUrl: "",
    panNumber: "",
    panImageUrl: "",
    profilePicUrl: "",
    emergencyContacts: [
      { relation: "Father", name: "", mobile: "" },
      { relation: "Spouse", name: "", mobile: "" },
    ],
    store: "Main Branch (Hyderabad)",
    joiningDate: today,
    status: "active",
    createdAt: "",
  };
}

export default function EmployeesView() {
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [wageFilter, setWageFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Stores loaded from Firestore
  const [storeOptions, setStoreOptions] = useState<string[]>([
    "Main Branch (Hyderabad)",
    "Retail Outlet (Secunderabad)",
    "MADHU CREATIONS",
    "Warehouse Depot (Madhapur)",
  ]);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Omit<EmployeeItem, "id">>(getDefaultEmployeeFormData());
  const [saving, setSaving] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<string>("");
  const [formError, setFormError] = useState<string>("");

  // File states for ImageKit uploads
  const [profilePicFile, setProfilePicFile] = useState<File | null>(null);
  const [aadharFrontFile, setAadharFrontFile] = useState<File | null>(null);
  const [aadharBackFile, setAadharBackFile] = useState<File | null>(null);
  const [panImageFile, setPanImageFile] = useState<File | null>(null);

  // Local image previews
  const [profilePicPreview, setProfilePicPreview] = useState<string>("");
  const [aadharFrontPreview, setAadharFrontPreview] = useState<string>("");
  const [aadharBackPreview, setAadharBackPreview] = useState<string>("");
  const [panImagePreview, setPanImagePreview] = useState<string>("");

  // Delete confirmation
  const [employeeToDelete, setEmployeeToDelete] = useState<EmployeeItem | null>(null);

  // Pagination Cursors
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch store options
  useEffect(() => {
    async function loadStores() {
      try {
        const snap = await getDocs(collection(db, "stores"));
        const names: string[] = [];
        snap.forEach((d) => {
          const sName = d.data().name;
          if (sName && !names.includes(sName)) names.push(sName);
        });
        if (names.length > 0) {
          setStoreOptions((prev) => Array.from(new Set([...prev, ...names])));
        }
      } catch (err) {
        console.warn("Could not load stores for employee branches:", err);
      }
    }
    loadStores();
  }, []);

  // Fetch Total Count using getCountFromServer
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "employees");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for employees:", err);
      try {
        const snap = await getDocs(collection(db, "employees"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback employee count failed:", fallbackErr);
      }
    }
  }, []);

  // Fetch Page of Employees (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const coll = collection(db, "employees");
      let q;

      const prevCursor = pageSnapshotsRef.current[pageToFetch - 1];
      if (pageToFetch === 1 || !prevCursor) {
        try {
          q = query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));
        } catch {
          q = query(coll, limit(PAGE_SIZE));
        }
      } else {
        try {
          q = query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE));
        } catch {
          q = query(coll, startAfter(prevCursor), limit(PAGE_SIZE));
        }
      }

      let snap;
      try {
        snap = await getDocs(q);
      } catch (queryErr) {
        console.warn("Ordered query fallback for employees:", queryErr);
        snap = await getDocs(query(coll, limit(PAGE_SIZE)));
      }

      const items: EmployeeItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          employeeId: data.employeeId || "00000000",
          name: data.name || "Unnamed Employee",
          mobile: data.mobile || "—",
          city: data.city || "Hyderabad",
          address: data.address || "",
          role: data.role || "Sales Executive",
          wageType: (data.wageType as "monthly" | "daily") || "monthly",
          salary: Number(data.salary) || 0,
          aadharNumber: data.aadharNumber || "",
          aadharFrontUrl: data.aadharFrontUrl || "",
          aadharBackUrl: data.aadharBackUrl || "",
          panNumber: data.panNumber || "",
          panImageUrl: data.panImageUrl || "",
          profilePicUrl: data.profilePicUrl || "",
          emergencyContacts: data.emergencyContacts || [
            { relation: "Father", name: "", mobile: "" },
            { relation: "Spouse", name: "", mobile: "" },
          ],
          store: data.store || "Main Branch",
          joiningDate: data.joiningDate || "",
          status: (data.status as "active" | "inactive") || "active",
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || "",
        });
      });

      setEmployees(items);

      if (snap.docs.length > 0) {
        pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
      }
    } catch (err: unknown) {
      console.error("Error loading employees:", err);
      const msg = err instanceof Error ? err.message : "Failed to load employees";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchTotalCount();
      void fetchPage(1);
    }, 0);
    return () => window.clearTimeout(t);
  }, [fetchTotalCount, fetchPage]);

  // Open Add Modal
  const openAddModal = () => {
    setFormData(getDefaultEmployeeFormData());
    setProfilePicFile(null);
    setAadharFrontFile(null);
    setAadharBackFile(null);
    setPanImageFile(null);
    setProfilePicPreview("");
    setAadharFrontPreview("");
    setAadharBackPreview("");
    setPanImagePreview("");
    setModalMode("add");
    setEditingEmployeeId(null);
    setFormError("");
    setUploadProgress("");
    setIsModalOpen(true);
    void peekNextSequentialEmployeeId().then((nextId) => {
      setFormData((prev) => ({ ...prev, employeeId: nextId }));
    });
  };

  // Open Edit Modal
  const openEditModal = (emp: EmployeeItem) => {
    setFormData({
      employeeId: emp.employeeId,
      name: emp.name,
      mobile: emp.mobile,
      city: emp.city,
      address: emp.address,
      role: emp.role,
      wageType: emp.wageType,
      salary: emp.salary,
      aadharNumber: emp.aadharNumber,
      aadharFrontUrl: emp.aadharFrontUrl || "",
      aadharBackUrl: emp.aadharBackUrl || "",
      panNumber: emp.panNumber,
      panImageUrl: emp.panImageUrl || "",
      profilePicUrl: emp.profilePicUrl || "",
      emergencyContacts: emp.emergencyContacts || [
        { relation: "Father", name: "", mobile: "" },
        { relation: "Spouse", name: "", mobile: "" },
      ],
      store: emp.store,
      joiningDate: emp.joiningDate,
      status: emp.status,
      createdAt: emp.createdAt,
    });
    setProfilePicFile(null);
    setAadharFrontFile(null);
    setAadharBackFile(null);
    setPanImageFile(null);
    setProfilePicPreview(emp.profilePicUrl || "");
    setAadharFrontPreview(emp.aadharFrontUrl || "");
    setAadharBackPreview(emp.aadharBackUrl || "");
    setPanImagePreview(emp.panImageUrl || "");
    setModalMode("edit");
    setEditingEmployeeId(emp.id);
    setFormError("");
    setUploadProgress("");
    setIsModalOpen(true);
  };

  // Handle Save Employee (Uploads images to ImageKit first, then saves to Firestore)
  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      setFormError("Please enter the employee's full name.");
      return;
    }
    if (!formData.mobile.trim()) {
      setFormError("Please enter a valid mobile number.");
      return;
    }
    const cleanEmpId = formData.employeeId.trim();
    if (!cleanEmpId || !/^[0-9]+$/.test(cleanEmpId) || parseInt(cleanEmpId, 10) < 1) {
      setFormError("Employee ID must be a positive number starting from 1.");
      return;
    }

    setSaving(true);
    setFormError("");

    try {
      let finalProfilePicUrl = formData.profilePicUrl || "";
      let finalAadharFrontUrl = formData.aadharFrontUrl || "";
      let finalAadharBackUrl = formData.aadharBackUrl || "";
      let finalPanImageUrl = formData.panImageUrl || "";

      // 1. Upload Profile Pic to ImageKit
      if (profilePicFile) {
        setUploadProgress("Uploading employee profile picture to ImageKit...");
        const res = await uploadFileToImageKit(
          profilePicFile, 
          "/employees/profile", 
          `emp_${formData.employeeId}_profile_${Date.now()}.jpg`
        );
        finalProfilePicUrl = res.url;
      }

      // 2. Upload Aadhar Front to ImageKit
      if (aadharFrontFile) {
        setUploadProgress("Uploading Aadhar Card front to ImageKit...");
        const res = await uploadFileToImageKit(
          aadharFrontFile, 
          "/employees/aadhar", 
          `emp_${formData.employeeId}_aadhar_front_${Date.now()}.jpg`
        );
        finalAadharFrontUrl = res.url;
      }

      // 3. Upload Aadhar Back to ImageKit
      if (aadharBackFile) {
        setUploadProgress("Uploading Aadhar Card back to ImageKit...");
        const res = await uploadFileToImageKit(
          aadharBackFile, 
          "/employees/aadhar", 
          `emp_${formData.employeeId}_aadhar_back_${Date.now()}.jpg`
        );
        finalAadharBackUrl = res.url;
      }

      // 4. Upload PAN Card Image to ImageKit
      if (panImageFile) {
        setUploadProgress("Uploading PAN Card image to ImageKit...");
        const res = await uploadFileToImageKit(
          panImageFile, 
          "/employees/pan", 
          `emp_${formData.employeeId}_pan_${Date.now()}.jpg`
        );
        finalPanImageUrl = res.url;
      }

      setUploadProgress("Saving employee record to database...");
      const nowIso = new Date().toISOString();

      const payload = {
        ...formData,
        employeeId: formData.employeeId.trim(),
        name: formData.name.trim(),
        mobile: formData.mobile.trim(),
        salary: Number(formData.salary) || 0,
        aadharNumber: formData.aadharNumber.trim(),
        panNumber: formData.panNumber.trim().toUpperCase(),
        profilePicUrl: finalProfilePicUrl,
        aadharFrontUrl: finalAadharFrontUrl,
        aadharBackUrl: finalAadharBackUrl,
        panImageUrl: finalPanImageUrl,
        updatedAt: nowIso,
      };

      if (modalMode === "add") {
        payload.createdAt = nowIso;
        await addDoc(collection(db, "employees"), payload);
        try {
          await bumpSequentialEmployeeCounter(payload.employeeId);
        } catch {
          // Non-blocking counter bump
        }
        setToast({ 
          type: "success", 
          message: `Employee "${payload.name}" (ID: ${payload.employeeId}) created successfully!` 
        });
      } else if (editingEmployeeId) {
        await updateDoc(doc(db, "employees", editingEmployeeId), payload);
        setToast({ 
          type: "success", 
          message: `Employee "${payload.name}" updated successfully!` 
        });
      }

      setIsModalOpen(false);
      fetchTotalCount();
      fetchPage(1);
      setCurrentPage(1);
    } catch (err: unknown) {
      console.error("Error saving employee:", err);
      const msg = err instanceof Error ? err.message : "Failed to save employee";
      setFormError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
      setUploadProgress("");
    }
  };

  // Delete Employee
  const handleConfirmDelete = async () => {
    if (!employeeToDelete) return;
    try {
      await deleteDoc(doc(db, "employees", employeeToDelete.id));
      setToast({
        type: "success",
        message: `Employee "${employeeToDelete.name}" deleted.`,
      });
      setEmployeeToDelete(null);
      fetchTotalCount();
      fetchPage(currentPage);
    } catch (err: unknown) {
      console.error("Error deleting employee:", err);
      setToast({ type: "error", message: "Failed to delete employee." });
    }
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (employees.length === 0) {
      setToast({ type: "info", message: "No employee data to export." });
      return;
    }

    const exportRows = filteredEmployees.map((emp) => ({
      "Employee ID": emp.employeeId,
      "Full Name": emp.name,
      "Mobile Number": emp.mobile,
      "Role": emp.role,
      "Store Branch": emp.store,
      "City": emp.city,
      "Address": emp.address,
      "Wage Type": emp.wageType.toUpperCase(),
      "Salary / Wages": emp.salary,
      "Aadhar Number": emp.aadharNumber || "—",
      "PAN Number": emp.panNumber || "—",
      "Emergency Contact 1": `${emp.emergencyContacts[0]?.name || "—"} (${emp.emergencyContacts[0]?.relation}): ${emp.emergencyContacts[0]?.mobile || "—"}`,
      "Emergency Contact 2": `${emp.emergencyContacts[1]?.name || "—"} (${emp.emergencyContacts[1]?.relation}): ${emp.emergencyContacts[1]?.mobile || "—"}`,
      "Joining Date": emp.joiningDate,
      "Status": emp.status.toUpperCase(),
    }));

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Employees");
    XLSX.writeFile(wb, `Madhu-Creations-Employees-${new Date().toISOString().split("T")[0]}.xlsx`);
    setToast({ type: "success", message: "Exported employees to Excel successfully." });
  };

  // Filtered List
  const filteredEmployees = employees.filter((emp) => {
    if (roleFilter !== "all" && emp.role !== roleFilter) return false;
    if (wageFilter !== "all" && emp.wageType !== wageFilter) return false;
    if (statusFilter !== "all" && emp.status !== statusFilter) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchesName = emp.name.toLowerCase().includes(q);
      const matchesId = emp.employeeId.includes(q);
      const matchesMobile = emp.mobile.includes(q);
      const matchesCity = emp.city.toLowerCase().includes(q);
      const matchesRole = emp.role.toLowerCase().includes(q);
      if (!matchesName && !matchesId && !matchesMobile && !matchesCity && !matchesRole) {
        return false;
      }
    }

    return true;
  });

  // Pagination
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  return (
    <div className="flex flex-1 min-h-0 md:h-screen flex-col bg-[#f3f5f8] font-sans text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white/85 text-[#0f172a] border border-[#cbd5e1]">
                <Users className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-medium tracking-tight text-white">
                Employee Manager
              </h1>
              <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                STAFF & PAYROLL
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/employees/scan"
              className="flex items-center gap-1.5 rounded border border-[#c4b5eb] bg-[#e6e8fa] px-3 py-1.5 text-xs font-medium text-[#422b7d] hover:bg-[#e1d7fa] cursor-pointer transition-colors shadow-xs"
            >
              <QrCode className="h-3.5 w-3.5 text-[#422b7d]" />
              <span>Scan QR</span>
            </Link>

            <Link
              href="/employees/id-cards"
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
            >
              <BadgeCheck className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>ID Cards</span>
            </Link>

            <button
              onClick={() => {
                fetchTotalCount();
                fetchPage(currentPage);
              }}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
              title="Refresh staff list"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[#2e6f52]" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
              title="Export to Excel"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>Export</span>
            </button>

            <button
              onClick={() => setIsBulkModalOpen(true)}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
              title="Bulk import staff from Excel / CSV"
            >
              <UploadCloud className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>Bulk Import</span>
            </button>

            <button
              onClick={openAddModal}
              className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer transition-all shadow-xs active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Add Employee</span>
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#b85418]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Total Staff</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#eef7fc] text-[#b85418]">
                <Users className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0f172a]">{totalCount}</span>
              <span className="text-[10px] text-[#475569]">server count</span>
            </div>
          </div>

          <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#312e81]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Monthly Staff</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#e5defb] text-[#312e81]">
                <Building2 className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#38236e]">
                {employees.filter((e) => e.wageType === "monthly").length}
              </span>
              <span className="text-[10px] text-[#312e81]">salaried roles</span>
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#78350f]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Daily Wage Staff</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#faecc8] text-[#78350f]">
                <Wallet className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#5c3e0b]">
                {employees.filter((e) => e.wageType === "daily").length}
              </span>
              <span className="text-[10px] text-[#78350f]">daily wage basis</span>
            </div>
          </div>

          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#0e6b4c]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Active Status</span>
              <div className="flex h-2 w-2 rounded-full bg-[#15803d]" />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0e6b4c]">
                {employees.filter((e) => e.status === "active").length}
              </span>
              <span className="text-[10px] text-[#0e6b4c]">active in system</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#475569]" />
            <input
              type="text"
              placeholder="Search by name, 8-digit ID, mobile, role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder-[#5a799b] focus:border-[#0284c7] focus:outline-hidden"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#475569] hover:text-[#0f172a]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Role Filter */}
            <div className="w-40">
              <SearchableDropdown
                size="sm"
                value={roleFilter}
                onChange={(val) => setRoleFilter(val)}
                searchPlaceholder="Filter role..."
                options={[
                  { value: "all", label: "All Roles" },
                  ...EMPLOYEE_ROLES.map((r) => ({ value: r, label: r })),
                ]}
              />
            </div>

            {/* Wage Filter */}
            <div className="w-40">
              <SearchableDropdown
                size="sm"
                value={wageFilter}
                onChange={(val) => setWageFilter(val)}
                searchPlaceholder="Filter wage type..."
                options={[
                  { value: "all", label: "All Wage Types" },
                  { value: "monthly", label: "Monthly Salary" },
                  { value: "daily", label: "Daily Wages" },
                ]}
              />
            </div>

            {/* Status Filter */}
            <div className="w-36">
              <SearchableDropdown
                size="sm"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val)}
                searchPlaceholder="Filter status..."
                options={[
                  { value: "all", label: "All Status" },
                  { value: "active", label: "Active Only" },
                  { value: "inactive", label: "Inactive" },
                ]}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Table Content */}
      <div className="flex-1 md:overflow-y-auto px-3 sm:px-6 py-4">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#2e6f52]" />
            <span className="text-xs text-[#475569] font-mono">Loading staff directory (24 limit)...</span>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-[#0f172a]">No employees found</h3>
              <p className="mt-1 text-xs text-[#475569] max-w-sm">
                {searchQuery || roleFilter !== "all"
                  ? "No staff members matched your current filter criteria."
                  : "No staff records added yet. Click 'Add Employee' to register staff with ImageKit KYC documents and auto 8-digit unique ID."}
              </p>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                onClick={() => setIsBulkModalOpen(true)}
                className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3.5 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#eef7fc] cursor-pointer shadow-xs transition-colors"
              >
                <UploadCloud className="h-4 w-4 text-[#b85418]" />
                <span>Bulk Import Excel</span>
              </button>
              <button
                onClick={openAddModal}
                className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer shadow-xs transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Add First Employee</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs">
            {/* Mobile Card View */}
            <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
              {filteredEmployees.map((emp) => (
                <div key={emp.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {emp.profilePicUrl ? (
                        <img
                          src={emp.profilePicUrl}
                          alt={emp.name}
                          className="h-10 w-10 rounded-full object-cover border border-[#cbd5e1] shrink-0"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#eef7fc] text-[#b85418] font-medium border border-[#cbd5e1] shrink-0">
                          {emp.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <Link
                          href={`/employees/${emp.id}`}
                          className="text-sm font-medium text-[#0f172a] hover:text-[#2e6f52] truncate block"
                        >
                          {emp.name}
                        </Link>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="rounded bg-[#f4f5f7] px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#334155] border border-[#cbd5e1]">
                            ID: {emp.employeeId}
                          </span>
                          <span className="text-[11px] text-[#475569] truncate">{emp.role}</span>
                        </div>
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium capitalize shrink-0 ${
                      emp.status === "active"
                        ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                        : "bg-[#f4f5f7] text-[#4d6278] border border-[#cbd5e1]"
                    }`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${emp.status === "active" ? "bg-[#1e663d]" : "bg-[#8ba9cc]"}`} />
                      {emp.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#dbe6f0]">
                    <div>
                      <span className="text-[10px] text-[#475569] block">Store & Mobile</span>
                      <p className="font-medium text-[#0f172a] truncate">{emp.store}</p>
                      <p className="font-mono text-[11px] text-[#475569]">{emp.mobile}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#475569] block">Compensation</span>
                      <p className="font-mono font-medium text-[#0f172a]">{formatINR(emp.salary)}</p>
                      <span className="inline-block rounded px-1.5 py-0.2 text-[9px] font-medium uppercase bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]">
                        {emp.wageType === "monthly" ? "Monthly" : "Daily"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#dbe6f0]">
                    <div className="text-[10px] text-[#475569] truncate">
                      {emp.city} {emp.aadharNumber ? `• KYC Verified` : ""}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Link
                        href={`/employees/${emp.id}`}
                        className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f4f5f7] px-2.5 py-1 text-xs font-medium text-[#334155]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => openEditModal(emp)}
                        className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#b85418] cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmployeeToDelete(emp)}
                        className="inline-flex items-center gap-1 rounded border border-[#e2b4b4] bg-[#f6dfe1] px-2 py-1 text-xs font-medium text-[#8b1e2b] cursor-pointer"
                        title="Delete Employee"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#334155] border-collapse">
                <thead className="border-b border-[#60acd6] bg-[#83c7ed] text-[#0f172a] text-[11px] font-medium uppercase tracking-wider text-[#113147]">
                  <tr>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Employee</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Role & Store</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Mobile & City</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Compensation</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">KYC Verification</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Emergency Contacts</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] font-sans">
                  {filteredEmployees.map((emp, idx) => (
                    <tr key={emp.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                      {/* Avatar, Name, 8-digit ID */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center gap-3">
                          {emp.profilePicUrl ? (
                            <img
                              src={emp.profilePicUrl}
                              alt={emp.name}
                              className="h-9 w-9 rounded-full object-cover border border-[#cbd5e1] shrink-0"
                            />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#eef7fc] text-[#b85418] font-medium border border-[#cbd5e1] shrink-0">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <Link
                              href={`/employees/${emp.id}`}
                              className="font-medium text-[#0f172a] hover:text-[#2e6f52] transition-colors"
                            >
                              {emp.name}
                            </Link>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="rounded bg-[#f4f5f7] px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#334155] border border-[#cbd5e1]">
                                ID: {emp.employeeId}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role & Store */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="font-medium text-[#0f172a]">{emp.role}</div>
                        <div className="text-[11px] text-[#475569] flex items-center gap-1 mt-0.5">
                          <Building2 className="h-3 w-3 text-[#475569]" />
                          <span>{emp.store}</span>
                        </div>
                      </td>

                      {/* Mobile & City */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center gap-1 text-[#0f172a] font-mono">
                          <Phone className="h-3 w-3 text-[#475569]" />
                          <span>{emp.mobile}</span>
                        </div>
                        <div className="text-[11px] text-[#475569] flex items-center gap-1 mt-0.5">
                          <MapPin className="h-3 w-3 text-[#475569]" />
                          <span>{emp.city}</span>
                        </div>
                      </td>

                      {/* Compensation */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="font-mono font-medium text-[#0f172a]">
                          {formatINR(emp.salary)}
                        </div>
                        <span className={`inline-block mt-0.5 rounded px-1.5 py-0.2 text-[9px] font-medium uppercase tracking-wider border ${
                          emp.wageType === "monthly"
                            ? "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]"
                            : "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]"
                        }`}>
                          {emp.wageType === "monthly" ? "Monthly" : "Daily Wage"}
                        </span>
                      </td>

                      {/* KYC Identification */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="font-medium text-[#334155]">Aadhar:</span>
                            {emp.aadharNumber ? (
                              <span className="font-mono text-[#475569]">
                                •••• {emp.aadharNumber.slice(-4)}
                              </span>
                            ) : (
                              <span className="text-[#8ba9cc]">—</span>
                            )}
                            {emp.aadharFrontUrl && (
                              <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] text-[#0e6b4c] px-1 text-[9px] font-medium">
                                IMG
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="font-medium text-[#334155]">PAN:</span>
                            {emp.panNumber ? (
                              <span className="font-mono text-[#475569] uppercase">
                                {emp.panNumber}
                              </span>
                            ) : (
                              <span className="text-[#8ba9cc]">—</span>
                            )}
                            {emp.panImageUrl && (
                              <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] text-[#0e6b4c] px-1 text-[9px] font-medium">
                                IMG
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Emergency Contacts */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="space-y-0.5 text-[11px]">
                          {emp.emergencyContacts?.[0]?.name ? (
                            <div className="text-[#0f172a]">
                              <span className="font-medium">{emp.emergencyContacts[0].name}</span>{" "}
                              <span className="text-[#475569]">({emp.emergencyContacts[0].relation})</span>:{" "}
                              <span className="font-mono text-[#475569]">{emp.emergencyContacts[0].mobile}</span>
                            </div>
                          ) : (
                            <span className="text-[#475569]">No emergency contact 1</span>
                          )}
                          {emp.emergencyContacts?.[1]?.name && (
                            <div className="text-[#475569] text-[10px]">
                              <span>{emp.emergencyContacts[1].name}</span> ({emp.emergencyContacts[1].relation}):{" "}
                              <span className="font-mono">{emp.emergencyContacts[1].mobile}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium capitalize ${
                          emp.status === "active"
                            ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                            : "bg-[#f4f5f7] text-[#4d6278] border border-[#cbd5e1]"
                        }`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${emp.status === "active" ? "bg-[#1e663d]" : "bg-[#8ba9cc]"}`} />
                          {emp.status}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/employees/${emp.id}`}
                            className="rounded p-1 text-[#475569] hover:bg-[#ddf7ec] hover:text-[#0e6b4c] transition-colors"
                            title="View Employee Profile & Advances"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            onClick={() => openEditModal(emp)}
                            className="rounded p-1 text-[#475569] hover:bg-[#eef7fc] hover:text-[#b85418] cursor-pointer transition-colors"
                            title="Edit Employee"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setEmployeeToDelete(emp)}
                            className="rounded p-1 text-[#475569] hover:bg-[#f6dfe1] hover:text-[#8b1e2b] cursor-pointer transition-colors"
                            title="Delete Employee"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls (24 items per page) */}
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-[#cbd5e1] bg-[#f4f5f7] px-4 py-2.5 text-xs text-[#475569] gap-2">
              <div className="flex items-center gap-1.5">
                <span>Showing</span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}
                </span>
                <span>to</span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {Math.min(currentPage * PAGE_SIZE, totalCount)}
                </span>
                <span>of</span>
                <span className="font-mono font-medium text-[#0f172a]">{totalCount}</span>
                <span>staff members (Limit 24 / page)</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1 || loading}
                  className="flex items-center gap-1 rounded border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    let pageNum = i + 1;
                    if (totalPages > 5 && currentPage > 3) {
                      pageNum = currentPage - 2 + i;
                      if (pageNum > totalPages) pageNum = totalPages - (4 - i);
                    }
                    return (
                      <button
                        key={pageNum}
                        onClick={() => handlePageChange(pageNum)}
                        className={`h-7 w-7 rounded text-xs font-mono font-medium transition-colors cursor-pointer ${
                          currentPage === pageNum
                            ? "border border-[#14532d] bg-[#15803d] text-white font-medium"
                            : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage >= totalPages || loading}
                  className="flex items-center gap-1 rounded border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Employee Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative w-full max-w-3xl rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl my-6 max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-6 py-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-white text-[#b85418] border border-[#cbd5e1]">
                  <UserPlus className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-white">
                    {modalMode === "add" ? "Register New Employee" : "Edit Employee Record"}
                  </h2>
                  <p className="text-[11px] text-white/85">
                    Complete personal info, ImageKit KYC documents, wage details, and 2 emergency contacts.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto">
            {formError && (
              <div className="mb-3 flex items-center gap-2 rounded-[3px] bg-[#f6dfe1] border border-[#e2b4b4] p-2.5 text-xs text-[#8b1e2b]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#8b1e2b]" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEmployee} className="space-y-4">
              {/* Top Row: Profile Picture + 8-Digit Unique ID */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                {/* Profile Picture Upload */}
                <div className="flex flex-col items-center sm:items-start gap-2">
                  <label className="text-xs font-medium text-[#991b1b]">Profile Photo</label>
                  <div className="flex items-center gap-3">
                    <div className="relative h-16 w-16 rounded-full border-2 border-dashed border-[#cbd5e1] bg-white flex items-center justify-center overflow-hidden shrink-0">
                      {profilePicPreview ? (
                        <img src={profilePicPreview} alt="Preview" className="h-full w-full object-cover" />
                      ) : (
                        <Camera className="h-6 w-6 text-[#475569]" />
                      )}
                    </div>
                    <div>
                      <input
                        type="file"
                        accept="image/*"
                        id="profilePicInput"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setProfilePicFile(file);
                            setProfilePicPreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                      <label
                        htmlFor="profilePicInput"
                        className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer shadow-xs"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Choose Photo</span>
                      </label>
                      <p className="mt-1 text-[10px] text-[#475569]">JPG, PNG, WebP</p>
                    </div>
                  </div>
                </div>

                {/* Sequential Employee ID (1 to n) */}
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#991b1b]">
                      Employee ID (1 to n) *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        void peekNextSequentialEmployeeId().then((nextId) =>
                          setFormData((prev) => ({ ...prev, employeeId: nextId }))
                        );
                      }}
                      className="text-[10px] font-medium text-[#b85418] hover:text-[#0f172a] cursor-pointer flex items-center gap-1"
                    >
                      <Sparkles className="h-3 w-3" />
                      Auto Next ID
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      maxLength={10}
                      pattern="[0-9]+"
                      value={formData.employeeId}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
                        setFormData({ ...formData, employeeId: val });
                      }}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-sm font-mono font-medium text-[#0f172a] tracking-wider focus:border-[#0284c7] focus:outline-hidden"
                      placeholder="e.g. 1"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-1.5 py-0.5 text-[9px] font-mono font-medium">
                      SEQUENTIAL 1..N
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[#475569]">
                    Sequential employee code starting from 1, used in POS billing and attendance.
                  </p>
                </div>
              </div>

              {/* Personal Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ramesh Kumar Verma"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="e.g. 9876543210"
                    value={formData.mobile}
                    onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Location & Address */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    City *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Hyderabad, Vijayawada"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Residential Address
                  </label>
                  <input
                    type="text"
                    placeholder="Door no, street, locality, landmark"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Role, Store, and Wage Details */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Employee Role *
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={formData.role}
                    onChange={(val) => setFormData({ ...formData, role: val })}
                    searchPlaceholder="Search role..."
                    options={EMPLOYEE_ROLES.map((r) => ({ value: r, label: r }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Store Branch *
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={formData.store}
                    onChange={(val) => setFormData({ ...formData, store: val })}
                    searchPlaceholder="Search branch..."
                    options={storeOptions.map((st) => ({ value: st, label: st }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Wage Type *
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, wageType: "monthly" })}
                      className={`rounded border py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                        formData.wageType === "monthly"
                          ? "border-[#0284c7] bg-[#eef7fc] text-[#b85418] font-medium"
                          : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, wageType: "daily" })}
                      className={`rounded border py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                        formData.wageType === "daily"
                          ? "border-[#c59b41] bg-[#fcf3cf] text-[#78350f] font-medium"
                          : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      Daily
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    {formData.wageType === "monthly" ? "Monthly Salary (₹) *" : "Daily Wages (₹) *"}
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={formData.salary || ""}
                    onChange={(e) => setFormData({ ...formData, salary: parseFloat(e.target.value) || 0 })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              {/* KYC Identification: Aadhar and PAN with ImageKit Uploads */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                  <CreditCard className="h-4 w-4 text-[#b85418]" />
                  <span>KYC Identification & Documents (Saved to ImageKit)</span>
                </div>

                {/* Aadhar Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[#991b1b] mb-1">
                      Aadhar Card Number
                    </label>
                    <input
                      type="text"
                      maxLength={14}
                      placeholder="XXXX XXXX XXXX"
                      value={formData.aadharNumber}
                      onChange={(e) => setFormData({ ...formData, aadharNumber: e.target.value })}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-[#991b1b] mb-1">
                      Aadhar Front Image
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        id="aadharFrontInput"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setAadharFrontFile(file);
                            setAadharFrontPreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                      <label
                        htmlFor="aadharFrontInput"
                        className="flex-1 flex items-center justify-center gap-1 rounded border border-[#cbd5e1] bg-white py-1.5 px-2 text-xs text-[#334155] hover:bg-[#eef7fc] cursor-pointer truncate"
                      >
                        <Upload className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {aadharFrontFile ? aadharFrontFile.name : aadharFrontPreview ? "Replace Front" : "Upload Front"}
                        </span>
                      </label>
                      {aadharFrontPreview && (
                        <a href={aadharFrontPreview} target="_blank" rel="noreferrer" className="text-[#b85418] hover:underline text-[11px] shrink-0">
                          View
                        </a>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#991b1b] mb-1">
                      Aadhar Back Image
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        id="aadharBackInput"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setAadharBackFile(file);
                            setAadharBackPreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                      <label
                        htmlFor="aadharBackInput"
                        className="flex-1 flex items-center justify-center gap-1 rounded border border-[#cbd5e1] bg-white py-1.5 px-2 text-xs text-[#334155] hover:bg-[#eef7fc] cursor-pointer truncate"
                      >
                        <Upload className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {aadharBackFile ? aadharBackFile.name : aadharBackPreview ? "Replace Back" : "Upload Back"}
                        </span>
                      </label>
                      {aadharBackPreview && (
                        <a href={aadharBackPreview} target="_blank" rel="noreferrer" className="text-[#b85418] hover:underline text-[11px] shrink-0">
                          View
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* PAN Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#991b1b] mb-1">
                      PAN Card Number
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      placeholder="e.g. ABCDE1234F"
                      value={formData.panNumber}
                      onChange={(e) => setFormData({ ...formData, panNumber: e.target.value.toUpperCase() })}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium uppercase text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-[#991b1b] mb-1">
                      PAN Card Image
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        id="panImageInput"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setPanImageFile(file);
                            setPanImagePreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                      <label
                        htmlFor="panImageInput"
                        className="flex-1 flex items-center justify-center gap-1 rounded border border-[#cbd5e1] bg-white py-1.5 px-2 text-xs text-[#334155] hover:bg-[#eef7fc] cursor-pointer truncate"
                      >
                        <Upload className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {panImageFile ? panImageFile.name : panImagePreview ? "Replace PAN Img" : "Upload PAN Card"}
                        </span>
                      </label>
                      {panImagePreview && (
                        <a href={panImagePreview} target="_blank" rel="noreferrer" className="text-[#b85418] hover:underline text-[11px] shrink-0">
                          View
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Emergency Contacts (Two contacts required) */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#8b1e2b]">
                  <ShieldAlert className="h-4 w-4 text-[#8b1e2b]" />
                  <span>Two Emergency Contact Details (Mandatory)</span>
                </div>

                {/* Emergency Contact 1 */}
                <div className="rounded border border-[#cbd5e1] bg-white p-2.5">
                  <span className="text-[11px] font-medium text-[#0f172a] block mb-1.5">
                    Emergency Contact 1
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Relation</label>
                      <SearchableDropdown
                        size="sm"
                        value={formData.emergencyContacts[0]?.relation || "Father"}
                        onChange={(val) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[0] = { ...updated[0], relation: val };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        searchPlaceholder="Search relation..."
                        options={RELATIONS.map((r) => ({ value: r, label: r }))}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Contact Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Suresh Kumar"
                        value={formData.emergencyContacts[0]?.name || ""}
                        onChange={(e) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[0] = { ...updated[0], name: e.target.value };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        className="w-full rounded border border-[#cbd5e1] bg-white py-1 px-2 text-xs text-[#0f172a]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Mobile Number</label>
                      <input
                        type="tel"
                        placeholder="e.g. 9123456780"
                        value={formData.emergencyContacts[0]?.mobile || ""}
                        onChange={(e) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[0] = { ...updated[0], mobile: e.target.value };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        className="w-full rounded border border-[#cbd5e1] bg-white py-1 px-2 text-xs font-mono text-[#0f172a]"
                      />
                    </div>
                  </div>
                </div>

                {/* Emergency Contact 2 */}
                <div className="rounded border border-[#cbd5e1] bg-white p-2.5">
                  <span className="text-[11px] font-medium text-[#0f172a] block mb-1.5">
                    Emergency Contact 2
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Relation</label>
                      <SearchableDropdown
                        size="sm"
                        value={formData.emergencyContacts[1]?.relation || "Spouse"}
                        onChange={(val) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[1] = { ...updated[1], relation: val };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        searchPlaceholder="Search relation..."
                        options={RELATIONS.map((r) => ({ value: r, label: r }))}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Contact Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Sunita Devi"
                        value={formData.emergencyContacts[1]?.name || ""}
                        onChange={(e) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[1] = { ...updated[1], name: e.target.value };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        className="w-full rounded border border-[#cbd5e1] bg-white py-1 px-2 text-xs text-[#0f172a]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-[#991b1b] mb-0.5">Mobile Number</label>
                      <input
                        type="tel"
                        placeholder="e.g. 9876543219"
                        value={formData.emergencyContacts[1]?.mobile || ""}
                        onChange={(e) => {
                          const updated = [...formData.emergencyContacts] as [EmergencyContact, EmergencyContact];
                          updated[1] = { ...updated[1], mobile: e.target.value };
                          setFormData({ ...formData, emergencyContacts: updated });
                        }}
                        className="w-full rounded border border-[#cbd5e1] bg-white py-1 px-2 text-xs font-mono text-[#0f172a]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Joining Date and Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Joining Date
                  </label>
                  <CustomDateTimePicker
                    mode="date"
                    size="sm"
                    value={formData.joiningDate}
                    onChange={(val) => setFormData({ ...formData, joiningDate: val })}
                    placeholder="Select joining date..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Employment Status
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={formData.status}
                    onChange={(val) => setFormData({ ...formData, status: val as "active" | "inactive" })}
                    searchPlaceholder="Search status..."
                    options={[
                      { value: "active", label: "Active (Full Access & Attendance)" },
                      { value: "inactive", label: "Inactive / On Leave" },
                    ]}
                  />
                </div>
              </div>

              {/* Upload Progress Indicator */}
              {uploadProgress && (
                <div className="flex items-center gap-2 rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] p-2.5 text-xs text-[#0e6b4c]">
                  <RefreshCw className="h-4 w-4 animate-spin text-[#2e6f52]" />
                  <span>{uploadProgress}</span>
                </div>
              )}

              {/* Form Actions */}
              <div className="flex items-center justify-end gap-2 border-t border-[#cbd5e1] pt-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer transition-colors shadow-xs"
                >
                  {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>{modalMode === "add" ? "Save & Upload Employee" : "Save Changes"}</span>
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {employeeToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-4 py-2.5">
              <h3 className="text-xs font-medium text-white uppercase tracking-wider">Remove Employee</h3>
              <button
                onClick={() => setEmployeeToDelete(null)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-[#f6dfe1] text-[#8b1e2b] border border-[#e2b4b4] shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-[#334155]">
                  Are you sure you want to remove <span className="font-medium text-[#0f172a]">{employeeToDelete.name}</span> (ID: <span className="font-mono">{employeeToDelete.employeeId}</span>)?
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#dbe6f0] pt-3">
              <button
                onClick={() => setEmployeeToDelete(null)}
                className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="rounded border border-[#842d31] bg-[#a64449] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#8f383d] cursor-pointer transition-colors"
              >
                Delete Record
              </button>
            </div>
            </div>
          </div>
        </div>
      )}
      {/* Employee Bulk Upload Modal */}
      <EmployeeBulkUploadModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onUploadSuccess={(count) => {
          setToast({
            type: "success",
            message: `Successfully imported ${count} staff members in bulk!`,
          });
          fetchTotalCount();
          fetchPage(1);
          setCurrentPage(1);
        }}
      />
    </div>
  );
}
