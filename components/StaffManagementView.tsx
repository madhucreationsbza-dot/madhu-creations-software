"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import {
  PageAccessLevel,
  PagePermissionsMap,
  SOFTWARE_PAGES,
  normalizeMobileNumber,
} from "@/lib/permissions";
import {
  Check,
  Edit3,
  Eye,
  Lock,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";

export interface StaffAccount {
  id: string;
  name: string;
  mobile: string;
  normalizedMobile: string;
  mpinHash: string;
  permissions: PagePermissionsMap;
  status: "active" | "inactive";
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export default function StaffManagementView() {
  const [staffList, setStaffList] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffAccount | null>(null);
  const [staffName, setStaffName] = useState("");
  const [mobile, setMobile] = useState("");
  const [mpin, setMpin] = useState("");
  const [status, setStatus] = useState<"active" | "inactive">("active");
  const [permissions, setPermissions] = useState<PagePermissionsMap>({});
  const [pageSearch, setPageSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchStaffRows = useCallback(async (): Promise<StaffAccount[]> => {
    let snap;
    try {
      snap = await getDocs(query(collection(db, "staff_accounts"), orderBy("createdAt", "desc")));
    } catch {
      snap = await getDocs(collection(db, "staff_accounts"));
    }
    const rows: StaffAccount[] = [];
    snap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      rows.push({
        id: d.id,
        name: String(data.name || ""),
        mobile: String(data.mobile || ""),
        normalizedMobile: String(data.normalizedMobile || ""),
        mpinHash: String(data.mpinHash || ""),
        permissions: (data.permissions || {}) as PagePermissionsMap,
        status: data.status === "inactive" ? "inactive" : "active",
        createdAt: typeof data.createdAt === "string" ? data.createdAt : undefined,
        updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : undefined,
        lastLoginAt: typeof data.lastLoginAt === "string" ? data.lastLoginAt : undefined,
      });
    });
    return rows;
  }, []);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchStaffRows();
      setStaffList(rows);
    } catch (err) {
      console.error("Error loading staff accounts:", err);
      setToast({ type: "error", message: "Failed to load staff accounts." });
    } finally {
      setLoading(false);
    }
  }, [fetchStaffRows]);

  useEffect(() => {
    let active = true;
    fetchStaffRows()
      .then((rows) => {
        if (active) setStaffList(rows);
      })
      .catch((err) => {
        console.error("Error loading staff accounts:", err);
        if (active) setToast({ type: "error", message: "Failed to load staff accounts." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchStaffRows]);

  const openAddModal = () => {
    setEditingStaff(null);
    setStaffName("");
    setMobile("");
    setMpin("");
    setStatus("active");
    setPermissions({});
    setPageSearch("");
    setIsModalOpen(true);
  };

  const openEditModal = (staff: StaffAccount) => {
    setEditingStaff(staff);
    setStaffName(staff.name);
    setMobile(staff.mobile);
    setMpin("");
    setStatus(staff.status);
    setPermissions({ ...(staff.permissions || {}) });
    setPageSearch("");
    setIsModalOpen(true);
  };

  const togglePageSelection = (pageKey: string) => {
    setPermissions((prev) => {
      const next = { ...prev };
      if (next[pageKey]) {
        delete next[pageKey];
      } else {
        next[pageKey] = "view";
      }
      return next;
    });
  };

  const setPageAccess = (pageKey: string, level: PageAccessLevel) => {
    setPermissions((prev) => ({ ...prev, [pageKey]: level }));
  };

  const selectAllPages = (level: PageAccessLevel) => {
    const next: PagePermissionsMap = {};
    SOFTWARE_PAGES.forEach((p) => {
      next[p.key] = level;
    });
    setPermissions(next);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = staffName.trim();
    const normalized = normalizeMobileNumber(mobile);
    const trimmedMpin = mpin.trim();

    if (!trimmedName) {
      setToast({ type: "error", message: "Staff Name is required." });
      return;
    }
    if (!normalized || normalized.length < 10) {
      setToast({ type: "error", message: "Enter a valid 10-digit mobile number." });
      return;
    }
    if (!editingStaff && !/^\d{4,6}$/.test(trimmedMpin)) {
      setToast({ type: "error", message: "MPIN must be 4 to 6 digits." });
      return;
    }
    if (editingStaff && trimmedMpin && !/^\d{4,6}$/.test(trimmedMpin)) {
      setToast({ type: "error", message: "MPIN must be 4 to 6 digits." });
      return;
    }
    if (Object.keys(permissions).length === 0) {
      setToast({ type: "error", message: "Select at least one page for this staff member." });
      return;
    }

    const duplicate = staffList.find(
      (s) => s.normalizedMobile === normalized && s.id !== editingStaff?.id
    );
    if (duplicate) {
      setToast({
        type: "error",
        message: `Mobile number ${normalized} is already assigned to "${duplicate.name}".`,
      });
      return;
    }

    setSaving(true);
    try {
      let mpinHashToSave = editingStaff?.mpinHash || "";

      // Re-hash MPIN on server whenever adding or when mobile/MPIN changed
      if (trimmedMpin) {
        const hashRes = await fetch("/api/auth/mpin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mobile: normalized, mpin: trimmedMpin }),
        });
        const hashData = (await hashRes.json()) as {
          mpinHash?: string;
          error?: string;
        };
        if (!hashRes.ok || !hashData.mpinHash) {
          throw new Error(hashData.error || "Failed to secure MPIN.");
        }
        mpinHashToSave = hashData.mpinHash;
      }

      if (editingStaff && !trimmedMpin && editingStaff.normalizedMobile !== normalized) {
        throw new Error("Please enter an MPIN when changing the staff member's mobile number.");
      }

      const now = new Date().toISOString();
      if (editingStaff) {
        const updatePayload = {
          name: trimmedName,
          mobile: normalized,
          normalizedMobile: normalized,
          mpinHash: mpinHashToSave,
          permissions,
          status,
          updatedAt: now,
        };
        await updateDoc(doc(db, "staff_accounts", editingStaff.id), updatePayload);
        setStaffList((prev) =>
          prev.map((s) => (s.id === editingStaff.id ? { ...s, ...updatePayload } : s))
        );
        setToast({ type: "success", message: `Staff "${trimmedName}" updated successfully!` });
      } else {
        const createPayload = {
          name: trimmedName,
          mobile: normalized,
          normalizedMobile: normalized,
          mpinHash: mpinHashToSave,
          permissions,
          status,
          createdAt: now,
          updatedAt: now,
        };
        const docRef = await addDoc(collection(db, "staff_accounts"), createPayload);
        setStaffList((prev) => [{ id: docRef.id, ...createPayload }, ...prev]);
        setToast({
          type: "success",
          message: `Staff "${trimmedName}" added! They can now log in with mobile & MPIN.`,
        });
      }

      setIsModalOpen(false);
    } catch (err) {
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to save staff account.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (staff: StaffAccount) => {
    const nextStatus = staff.status === "active" ? "inactive" : "active";
    try {
      await updateDoc(doc(db, "staff_accounts", staff.id), {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      setStaffList((prev) =>
        prev.map((s) => (s.id === staff.id ? { ...s, status: nextStatus } : s))
      );
      setToast({
        type: "info",
        message: `"${staff.name}" marked as ${nextStatus}.`,
      });
    } catch {
      setToast({ type: "error", message: "Failed to update staff status." });
    }
  };

  const handleDeleteStaff = async (staff: StaffAccount) => {
    if (!confirm(`Delete staff login account for "${staff.name}" (${staff.mobile})?`)) return;
    try {
      await deleteDoc(doc(db, "staff_accounts", staff.id));
      setStaffList((prev) => prev.filter((s) => s.id !== staff.id));
      setToast({ type: "success", message: `Staff "${staff.name}" deleted.` });
    } catch {
      setToast({ type: "error", message: "Failed to delete staff account." });
    }
  };

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter(
      (s) => s.name.toLowerCase().includes(q) || s.mobile.toLowerCase().includes(q)
    );
  }, [staffList, searchQuery]);

  const groupedPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    const filtered = SOFTWARE_PAGES.filter(
      (p) =>
        !q ||
        p.label.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q)
    );

    const groups: Record<string, typeof SOFTWARE_PAGES> = {};
    filtered.forEach((p) => {
      if (!groups[p.group]) groups[p.group] = [];
      groups[p.group].push(p);
    });
    return Object.entries(groups);
  }, [pageSearch]);

  const pageLabelMap = useMemo(() => {
    const m: Record<string, string> = {};
    SOFTWARE_PAGES.forEach((p) => {
      m[p.key] = p.label;
    });
    return m;
  }, []);

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-white select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Access Control</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Staff</span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">
              Staff Access &amp; Permissions
            </h1>
            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[11px] font-mono font-semibold text-zinc-700">
              {staffList.length} {staffList.length === 1 ? "account" : "accounts"}
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Create staff mobile + MPIN logins and assign page-level View or Edit permissions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStaff()}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Staff</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 bg-white text-xs">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            placeholder="Search staff by name or mobile..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-md border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
          />
        </div>
      </div>

      {/* Staff Table */}
      <div className="flex-1 md:overflow-auto bg-white">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
            <span className="text-xs">Loading staff accounts...</span>
          </div>
        ) : filteredStaff.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 mb-3 border border-zinc-200">
              <UserCheck className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-800">No staff login accounts</h3>
            <p className="text-xs text-zinc-500 max-w-xs mt-1">
              Click &ldquo;Add Staff&rdquo; to create a mobile + MPIN login and select accessible pages.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 flex items-center gap-1.5 rounded-lg bg-[#107548] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0e633d] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add First Staff</span>
            </button>
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-zinc-50/40">
            {filteredStaff.map((staff) => {
              const entries = Object.entries(staff.permissions || {});
              return (
                <div key={staff.id} className="rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-900 truncate">{staff.name}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs font-mono text-zinc-600">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3 text-zinc-400" />
                          {staff.mobile}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded bg-zinc-100 border border-zinc-200 px-1.5 py-0.2 text-[10px]">
                          <Lock className="h-2.5 w-2.5 text-zinc-400" />
                          ••••
                        </span>
                      </div>
                      {staff.lastLoginAt && (
                        <p className="text-[10px] text-zinc-400 mt-0.5 font-mono">
                          Last login: {new Date(staff.lastLoginAt).toLocaleDateString("en-IN")}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(staff)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border cursor-pointer shrink-0 ${
                        staff.status === "active"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-zinc-100 text-zinc-600 border-zinc-200"
                      }`}
                    >
                      {staff.status === "active" ? "Active" : "Inactive"}
                    </button>
                  </div>

                  {entries.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-2 border-t border-zinc-100">
                      {entries.map(([key, level]) => (
                        <span
                          key={key}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium border ${
                            level === "edit"
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-blue-50 text-blue-800 border-blue-200"
                          }`}
                        >
                          <span>{pageLabelMap[key] || key}</span>
                          <span className="font-mono font-bold uppercase text-[9px]">({level})</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => openEditModal(staff)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStaff(staff)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <table className="hidden md:table w-full min-w-[900px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-zinc-600 font-mono text-[11px] uppercase z-10">
              <tr>
                <th className="px-4 py-2.5 border-r border-zinc-200/60">Staff Name</th>
                <th className="px-4 py-2.5 border-r border-zinc-200/60">Mobile Number</th>
                <th className="px-4 py-2.5 border-r border-zinc-200/60">MPIN</th>
                <th className="px-4 py-2.5 border-r border-zinc-200/60">Assigned Pages &amp; Access</th>
                <th className="px-4 py-2.5 border-r border-zinc-200/60">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs">
              {filteredStaff.map((staff) => {
                const entries = Object.entries(staff.permissions || {});
                return (
                  <tr key={staff.id} className="hover:bg-zinc-50/80 transition-colors align-top">
                    <td className="px-4 py-3 border-r border-zinc-200/60 font-semibold text-zinc-900">
                      <div>{staff.name}</div>
                      {staff.lastLoginAt && (
                        <div className="text-[10px] font-normal text-zinc-400 mt-0.5 font-mono">
                          Last login: {new Date(staff.lastLoginAt).toLocaleDateString("en-IN")}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 border-r border-zinc-200/60 font-mono text-zinc-700">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-3 w-3 text-zinc-400" />
                        <span>{staff.mobile}</span>
                      </span>
                    </td>

                    <td className="px-4 py-3 border-r border-zinc-200/60 font-mono text-zinc-500">
                      <span className="inline-flex items-center gap-1 rounded bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[10px]">
                        <Lock className="h-3 w-3 text-zinc-400" />
                        <span>••••</span>
                      </span>
                    </td>

                    <td className="px-4 py-3 border-r border-zinc-200/60">
                      <div className="flex flex-wrap gap-1.5">
                        {entries.map(([key, level]) => (
                          <span
                            key={key}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium border ${
                              level === "edit"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-blue-50 text-blue-800 border-blue-200"
                            }`}
                          >
                            <span>{pageLabelMap[key] || key}</span>
                            <span className="font-mono font-bold uppercase text-[9px]">
                              ({level})
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="px-4 py-3 border-r border-zinc-200/60">
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(staff)}
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border cursor-pointer transition-colors ${
                          staff.status === "active"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                            : "bg-zinc-100 text-zinc-600 border-zinc-200 hover:bg-zinc-200"
                        }`}
                        title="Click to toggle active/inactive"
                      >
                        {staff.status === "active" ? "Active" : "Inactive"}
                      </button>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(staff)}
                          className="rounded p-1.5 text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Edit staff & permissions"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteStaff(staff)}
                          className="rounded p-1.5 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete staff"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => setIsModalOpen(false)}
        >
          <form
            onSubmit={handleSaveStaff}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92vh] rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col text-zinc-900"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-6 py-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">
                    {editingStaff ? `Edit Staff: ${editingStaff.name}` : "Add Staff Account"}
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Set mobile + MPIN credentials and choose View or Edit access per page
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Staff Details Row */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    Staff Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="e.g. Kiran Kumar"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    Mobile Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    MPIN (4–6 Digits) {!editingStaff && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required={!editingStaff}
                    value={mpin}
                    onChange={(e) => setMpin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder={editingStaff ? "Leave blank to keep" : "e.g. 1234"}
                    className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono tracking-widest text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Account Status</label>
                  <SearchableDropdown
                    value={status}
                    onChange={(val) => setStatus(val as "active" | "inactive")}
                    searchPlaceholder="Search status..."
                    options={[
                      { value: "active", label: "Active" },
                      { value: "inactive", label: "Inactive" },
                    ]}
                  />
                </div>
              </div>

              {/* Multi-Select Pages & View/Edit Access */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-zinc-900">
                      Page Access Permissions ({Object.keys(permissions).length} selected)
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Select pages this staff member can open and choose <strong>View</strong> (read-only) or{" "}
                      <strong>Edit</strong> (full actions)
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectAllPages("view")}
                      className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      Select All (View)
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAllPages("edit")}
                      className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      Select All (Edit)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPermissions({})}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                {/* Filter Pages */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    placeholder="Filter pages..."
                    value={pageSearch}
                    onChange={(e) => setPageSearch(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                {/* Grouped Multi-Select List */}
                <div className="space-y-4 max-h-80 overflow-y-auto pr-1">
                  {groupedPages.map(([groupName, pages]) => (
                    <div key={groupName} className="space-y-1.5">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                        {groupName}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {pages.map((page) => {
                          const assigned = permissions[page.key];
                          const isChecked = Boolean(assigned);
                          return (
                            <div
                              key={page.key}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                                isChecked
                                  ? "border-emerald-300 bg-white shadow-2xs"
                                  : "border-zinc-200 bg-white/70 hover:bg-white"
                              }`}
                            >
                              <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => togglePageSelection(page.key)}
                                  className="mt-0.5 h-4 w-4 accent-emerald-600 rounded cursor-pointer shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-zinc-900 truncate">{page.label}</div>
                                  <div className="text-[10px] text-zinc-400 font-mono truncate">{page.key}</div>
                                </div>
                              </label>

                              {isChecked && (
                                <div className="flex items-center rounded-md border border-zinc-200 bg-zinc-100 p-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setPageAccess(page.key, "view")}
                                    className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                                      assigned === "view"
                                        ? "bg-blue-600 text-white shadow-2xs"
                                        : "text-zinc-600 hover:text-zinc-900"
                                    }`}
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>View</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPageAccess(page.key, "edit")}
                                    className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                                      assigned === "edit"
                                        ? "bg-emerald-600 text-white shadow-2xs"
                                        : "text-zinc-600 hover:text-zinc-900"
                                    }`}
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    <span>Edit</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="border-t border-zinc-200 bg-zinc-50 px-6 py-3.5 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-5 py-1.5 text-xs font-semibold text-white hover:bg-[#0d603a] disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{saving ? "Saving..." : "Save Staff"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
