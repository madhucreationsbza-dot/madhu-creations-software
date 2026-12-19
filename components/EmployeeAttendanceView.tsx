"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import { 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  query, 
  orderBy, 
  limit, 
  startAfter, 
  getCountFromServer,
  where,
  type DocumentSnapshot 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { EmployeeItem } from "@/components/EmployeesView";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import { 
  Calendar, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Users, 
  RefreshCw, 
  Search, 
  ChevronLeft, 
  ChevronRight, 
  QrCode, 
  Save, 
  Sparkles, 
  ArrowLeft,
  Building2,
  Check,
  X
} from "lucide-react";

type AttendanceStatus = "present" | "absent" | "half_day";

interface DailyAttendanceState {
  [employeeId: string]: AttendanceStatus;
}

const PAGE_SIZE = 24;

export default function EmployeeAttendanceView() {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split("T")[0]
  );
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [storeFilter, setStoreFilter] = useState<string>("all");

  // Attendance map for the selected date: employeeId -> status
  const [attendanceMap, setAttendanceMap] = useState<DailyAttendanceState>({});
  const [saving, setSaving] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Pagination cursors
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch Total Count using getCountFromServer
  const fetchTotalEmployeesCount = useCallback(async () => {
    try {
      const coll = collection(db, "employees");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for attendance:", err);
      try {
        const snap = await getDocs(collection(db, "employees"));
        setTotalCount(snap.size);
      } catch (e) {
        console.error("Count failed:", e);
      }
    }
  }, []);

  // Fetch Employees Page (Limit 24)
  const fetchEmployeesPage = useCallback(async (pageToFetch: number) => {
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

      const snap = await getDocs(q);
      const items: EmployeeItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          employeeId: data.employeeId || "00000000",
          name: data.name || "Unnamed",
          mobile: data.mobile || "—",
          city: data.city || "—",
          address: data.address || "",
          role: data.role || "Sales",
          wageType: data.wageType || "monthly",
          salary: data.salary || 0,
          aadharNumber: data.aadharNumber || "",
          panNumber: data.panNumber || "",
          profilePicUrl: data.profilePicUrl || "",
          emergencyContacts: data.emergencyContacts || [
            { relation: "Father", name: "", mobile: "" },
            { relation: "Spouse", name: "", mobile: "" },
          ],
          store: data.store || "Main Branch",
          joiningDate: data.joiningDate || "",
          status: data.status || "active",
          createdAt: data.createdAt || "",
        });
      });

      setEmployees(items);

      if (snap.docs.length > 0) {
        pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
      }
    } catch (err) {
      console.error("Error loading employees for attendance:", err);
      setToast({ type: "error", message: "Failed to load employees." });
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch Attendance records for the selected date
  const fetchDateAttendance = useCallback(async () => {
    try {
      const coll = collection(db, "employee_attendance");
      const q = query(coll, where("date", "==", selectedDate));
      const snap = await getDocs(q);

      const map: DailyAttendanceState = {};
      snap.forEach((d) => {
        const data = d.data();
        if (data.employeeId && data.status) {
          map[data.employeeId] = data.status as AttendanceStatus;
        }
      });

      setAttendanceMap(map);
    } catch (err) {
      console.error("Error loading attendance records for date:", err);
    }
  }, [selectedDate]);

  // Initial load & date changes
  useEffect(() => {
    fetchTotalEmployeesCount();
    fetchEmployeesPage(1);
  }, [fetchTotalEmployeesCount, fetchEmployeesPage]);

  useEffect(() => {
    fetchDateAttendance();
  }, [fetchDateAttendance]);

  // Handle Marking Individual Status (Instant Auto-save to Firestore)
  const handleMarkStatus = async (emp: EmployeeItem, status: AttendanceStatus) => {
    // Optimistic UI update
    setAttendanceMap((prev) => ({
      ...prev,
      [emp.employeeId]: status,
    }));

    try {
      const docId = `${selectedDate}_${emp.employeeId}`;
      const docRef = doc(db, "employee_attendance", docId);
      await setDoc(docRef, {
        id: docId,
        date: selectedDate,
        employeeId: emp.employeeId,
        employeeDocId: emp.id,
        employeeName: emp.name,
        employeeRole: emp.role,
        profilePicUrl: emp.profilePicUrl || "",
        store: emp.store,
        status,
        markedAt: new Date().toISOString(),
        markedBy: "manual",
      });
    } catch (err) {
      console.error("Failed to save attendance:", err);
      setToast({ type: "error", message: `Failed to mark ${status} for ${emp.name}.` });
    }
  };

  // Mark all on current page as Present
  const handleMarkAllPresent = async () => {
    setSaving(true);
    try {
      const newMap = { ...attendanceMap };
      for (const emp of filteredEmployees) {
        newMap[emp.employeeId] = "present";
        const docId = `${selectedDate}_${emp.employeeId}`;
        const docRef = doc(db, "employee_attendance", docId);
        await setDoc(docRef, {
          id: docId,
          date: selectedDate,
          employeeId: emp.employeeId,
          employeeDocId: emp.id,
          employeeName: emp.name,
          employeeRole: emp.role,
          profilePicUrl: emp.profilePicUrl || "",
          store: emp.store,
          status: "present",
          markedAt: new Date().toISOString(),
          markedBy: "manual_bulk",
        });
      }
      setAttendanceMap(newMap);
      setToast({ type: "success", message: "Marked all employees as PRESENT for today." });
    } catch (err) {
      console.error("Bulk mark present error:", err);
      setToast({ type: "error", message: "Failed to mark all present." });
    } finally {
      setSaving(false);
    }
  };

  // Mark all on current page as Absent (Default state)
  const handleMarkAllAbsent = async () => {
    setSaving(true);
    try {
      const newMap = { ...attendanceMap };
      for (const emp of filteredEmployees) {
        newMap[emp.employeeId] = "absent";
        const docId = `${selectedDate}_${emp.employeeId}`;
        const docRef = doc(db, "employee_attendance", docId);
        await setDoc(docRef, {
          id: docId,
          date: selectedDate,
          employeeId: emp.employeeId,
          employeeDocId: emp.id,
          employeeName: emp.name,
          employeeRole: emp.role,
          profilePicUrl: emp.profilePicUrl || "",
          store: emp.store,
          status: "absent",
          markedAt: new Date().toISOString(),
          markedBy: "manual_bulk",
        });
      }
      setAttendanceMap(newMap);
      setToast({ type: "info", message: "Reset all employees to ABSENT." });
    } catch (err) {
      console.error("Bulk mark absent error:", err);
    } finally {
      setSaving(false);
    }
  };

  // Filtered List
  const filteredEmployees = useMemo(() => {
    return employees.filter((emp) => {
      if (storeFilter !== "all" && emp.store !== storeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          emp.name.toLowerCase().includes(q) ||
          emp.employeeId.includes(q) ||
          emp.role.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, storeFilter, searchQuery]);

  // Stats calculation
  const stats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;

    employees.forEach((emp) => {
      // BY DEFAULT ALL ARE ABSENT
      const st = attendanceMap[emp.employeeId] || "absent";
      if (st === "present") present++;
      else if (st === "half_day") halfDay++;
      else absent++;
    });

    const rate = employees.length > 0 ? Math.round(((present + halfDay * 0.5) / employees.length) * 100) : 0;

    return { present, halfDay, absent, rate };
  }, [employees, attendanceMap]);

  // Pagination navigation
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    fetchEmployeesPage(newPage);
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
                  <Calendar className="h-4 w-4" />
                </div>
                <h1 className="text-lg font-medium tracking-tight text-white">
                  Employee Daily Attendance
                </h1>
                <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                  DEFAULT: ABSENT
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/employees/scan"
              className="flex items-center gap-1.5 rounded border border-[#c4b5eb] bg-[#e6e8fa] px-3 py-1.5 text-xs font-medium text-[#422b7d] hover:bg-[#e1d7fa] shadow-xs cursor-pointer transition-colors"
            >
              <QrCode className="h-3.5 w-3.5 text-[#422b7d]" />
              <span>Launch QR Scanner</span>
            </Link>

            <button
              onClick={handleMarkAllPresent}
              disabled={saving}
              className="flex items-center gap-1.5 rounded border border-[#99d8b5] bg-[#ddf7ec] px-3 py-1.5 text-xs font-medium text-[#0e6b4c] hover:bg-[#cdebd5] shadow-xs cursor-pointer"
            >
              <Check className="h-3.5 w-3.5 text-[#0e6b4c]" />
              <span>Mark All Present</span>
            </button>

            <button
              onClick={handleMarkAllAbsent}
              disabled={saving}
              className="flex items-center gap-1.5 rounded border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-1.5 text-xs font-medium text-[#8b1e2b] hover:bg-[#f6dfe1] shadow-xs cursor-pointer"
            >
              <X className="h-3.5 w-3.5 text-[#8b1e2b]" />
              <span>Reset to Absent</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Attendance Stats Strip */}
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

          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#0e6b4c]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Present</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#d9f0e0] text-[#0e6b4c]">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0e6b4c]">{stats.present}</span>
              <span className="text-[10px] text-[#0e6b4c]">{stats.rate}% rate</span>
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#78350f]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Half Day</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#faecc8] text-[#78350f]">
                <Clock className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#5c3e0b]">{stats.halfDay}</span>
              <span className="text-[10px] text-[#78350f]">4 hrs work</span>
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#8b1e2b]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Absent (Default)</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#f6dfe1] text-[#8b1e2b]">
                <XCircle className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#8b1e2b]">{stats.absent}</span>
              <span className="text-[10px] text-[#8b1e2b]">unmarked/absent</span>
            </div>
          </div>
        </div>
      </div>

      {/* Date & Filter Bar */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            {/* Date Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#334155]">Date:</span>
              <div className="w-44">
                <CustomDateTimePicker
                  mode="date"
                  size="sm"
                  allowClear={false}
                  value={selectedDate}
                  onChange={(val) => {
                    if (val) setSelectedDate(val);
                  }}
                  placeholder="Select date..."
                />
              </div>
            </div>

            <button
              onClick={() => setSelectedDate(new Date().toISOString().split("T")[0])}
              className="rounded border border-[#cbd5e1] bg-[#eef7fc] px-2 py-0.5 text-[11px] text-[#b85418] hover:bg-[#eef7fc] font-medium cursor-pointer"
            >
              Today
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#475569]" />
              <input
                type="text"
                placeholder="Search staff name or 8-digit ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder-[#5a799b] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Attendance Sheet Table */}
      <div className="flex-1 md:overflow-y-auto px-3 sm:px-6 py-4">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#2e6f52]" />
            <span className="text-xs text-[#475569] font-mono">Loading attendance register...</span>
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center">
            <Users className="h-8 w-8 text-[#475569] mb-2" />
            <h3 className="text-xs font-medium text-[#0f172a]">No staff records found</h3>
            <p className="text-[11px] text-[#475569] mt-0.5">
              Please register employees first to mark daily attendance.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs">
            {/* Mobile Card View */}
            <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
              {filteredEmployees.map((emp) => {
                const currentStatus = attendanceMap[emp.employeeId] || "absent";
                return (
                  <div key={emp.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {emp.profilePicUrl ? (
                          <img
                            src={emp.profilePicUrl}
                            alt={emp.name}
                            className="h-9 w-9 rounded-full object-cover border border-[#cbd5e1] shrink-0"
                          />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#eef7fc] text-[#b85418] font-medium border border-[#cbd5e1] shrink-0 text-xs">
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
                          <div className="flex items-center gap-1.5 text-[11px] text-[#475569]">
                            <span className="font-mono font-medium text-[#0f172a]">#{emp.employeeId}</span>
                            <span>•</span>
                            <span className="truncate">{emp.role} ({emp.store})</span>
                          </div>
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium shrink-0 ${
                        currentStatus === "present"
                          ? "bg-[#ddf7ec] border-[#99d8b5] text-[#0e6b4c]"
                          : currentStatus === "half_day"
                            ? "bg-[#fcf3cf] border-[#e7ce7e] text-[#78350f]"
                            : "bg-[#f6dfe1] border-[#e2b4b4] text-[#8b1e2b]"
                      }`}>
                        {currentStatus === "present" ? "PRESENT" : currentStatus === "half_day" ? "HALF DAY" : "ABSENT"}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#dbe6f0]">
                      <button
                        type="button"
                        onClick={() => handleMarkStatus(emp, "present")}
                        className={`flex items-center justify-center gap-1 rounded py-1.5 text-xs font-medium cursor-pointer ${
                          currentStatus === "present"
                            ? "border border-[#14532d] bg-[#15803d] text-white shadow-xs font-medium"
                            : "border border-[#cbd5e1] bg-[#f4f5f7] text-[#334155]"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Present</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkStatus(emp, "half_day")}
                        className={`flex items-center justify-center gap-1 rounded py-1.5 text-xs font-medium cursor-pointer ${
                          currentStatus === "half_day"
                            ? "border border-[#c59b41] bg-[#faecc8] text-[#5c3e0b] shadow-xs font-medium"
                            : "border border-[#cbd5e1] bg-[#f4f5f7] text-[#334155]"
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>Half Day</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkStatus(emp, "absent")}
                        className={`flex items-center justify-center gap-1 rounded py-1.5 text-xs font-medium cursor-pointer ${
                          currentStatus === "absent"
                            ? "border border-[#842d31] bg-[#a64449] text-white shadow-xs font-medium"
                            : "border border-[#cbd5e1] bg-[#f4f5f7] text-[#334155]"
                        }`}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Absent</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <table className="hidden md:table w-full text-left text-xs text-[#334155] border-collapse">
              <thead className="border-b border-[#60acd6] bg-[#83c7ed] text-[#0f172a] text-[11px] font-medium uppercase tracking-wider text-[#113147]">
                <tr>
                  <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Employee</th>
                  <th className="px-4 py-2.5 border-r border-[#6eb8e1]">8-Digit ID</th>
                  <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Role & Store</th>
                  <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Wage Basis</th>
                  <th className="px-4 py-2.5 text-center border-r border-[#6eb8e1]">Attendance Status ({selectedDate})</th>
                  <th className="px-4 py-2.5 text-right">Current Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dbe6f0] font-sans">
                {filteredEmployees.map((emp, idx) => {
                  // By default all be absent
                  const currentStatus = attendanceMap[emp.employeeId] || "absent";
                  return (
                    <tr key={emp.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                      {/* Avatar & Name */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center gap-3">
                          {emp.profilePicUrl ? (
                            <img
                              src={emp.profilePicUrl}
                              alt={emp.name}
                              className="h-8 w-8 rounded-full object-cover border border-[#cbd5e1] shrink-0"
                            />
                          ) : (
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#eef7fc] text-[#b85418] font-medium border border-[#cbd5e1] shrink-0 text-xs">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <Link
                            href={`/employees/${emp.id}`}
                            className="font-medium text-[#0f172a] hover:text-[#2e6f52] transition-colors"
                          >
                            {emp.name}
                          </Link>
                        </div>
                      </td>

                      {/* 8-Digit ID */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <span className="rounded bg-[#f4f5f7] px-2 py-0.5 text-xs font-mono font-medium text-[#0f172a] border border-[#cbd5e1]">
                          {emp.employeeId}
                        </span>
                      </td>

                      {/* Role & Store */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="font-medium text-[#0f172a]">{emp.role}</div>
                        <div className="text-[11px] text-[#475569]">{emp.store}</div>
                      </td>

                      {/* Wage Basis */}
                      <td className="px-4 py-2.5 font-mono border-r border-[#dbe6f0]">
                        <span className="capitalize">{emp.wageType}</span>
                      </td>

                      {/* 3 Toggle Buttons: Present, Half Day, Absent */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center justify-center gap-1.5">
                          {/* Present Button */}
                          <button
                            type="button"
                            onClick={() => handleMarkStatus(emp, "present")}
                            className={`flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                              currentStatus === "present"
                                ? "border border-[#14532d] bg-[#15803d] text-white shadow-xs font-medium"
                                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#ddf7ec] hover:text-[#0e6b4c]"
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Present</span>
                          </button>

                          {/* Half Day Button */}
                          <button
                            type="button"
                            onClick={() => handleMarkStatus(emp, "half_day")}
                            className={`flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                              currentStatus === "half_day"
                                ? "border border-[#c59b41] bg-[#faecc8] text-[#5c3e0b] shadow-xs font-medium"
                                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#fcf3cf] hover:text-[#78350f]"
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            <span>Half Day</span>
                          </button>

                          {/* Absent Button (Default) */}
                          <button
                            type="button"
                            onClick={() => handleMarkStatus(emp, "absent")}
                            className={`flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                              currentStatus === "absent"
                                ? "border border-[#842d31] bg-[#a64449] text-white shadow-xs font-medium"
                                : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f6dfe1] hover:text-[#8b1e2b]"
                            }`}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Absent</span>
                          </button>
                        </div>
                      </td>

                      {/* Current Status Pill */}
                      <td className="px-4 py-2.5 text-right">
                        {currentStatus === "present" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#1e663d]" />
                            PRESENT
                          </span>
                        )}
                        {currentStatus === "half_day" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#fcf3cf] border border-[#e7ce7e] px-2 py-0.5 text-[10px] font-medium text-[#78350f]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#946a1c]" />
                            HALF DAY
                          </span>
                        )}
                        {currentStatus === "absent" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#f6dfe1] border border-[#e2b4b4] px-2 py-0.5 text-[10px] font-medium text-[#8b1e2b]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#a64449]" />
                            ABSENT
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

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
                <span>total employees (Limit 24 / page)</span>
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
    </div>
  );
}
