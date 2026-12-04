"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { collection, getDocs, query, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { EmployeeItem } from "@/components/EmployeesView";
import { SettledBill, formatCurrency } from "@/lib/salesTypes";
import { printThermalReceipt, printA4Invoice } from "@/lib/printReceipt";
import { 
  Users, 
  Search, 
  ArrowLeft, 
  TrendingUp, 
  ShoppingBag, 
  Receipt, 
  Phone, 
  CreditCard, 
  BadgeCheck, 
  Calendar, 
  Printer, 
  FileText, 
  Sparkles, 
  ChevronRight, 
  X,
  Layers,
  Award,
  DollarSign
} from "lucide-react";

export default function EmployeeSalesView() {
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [bills, setBills] = useState<SettledBill[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeItem | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Fetch employees and sales bills
  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        // Fetch employees
        const empSnap = await getDocs(query(collection(db, "employees"), orderBy("name", "asc")));
        const empList: EmployeeItem[] = empSnap.docs.map((d) => ({ id: d.id, ...d.data() } as EmployeeItem));
        setEmployees(empList);

        // Fetch settled bills
        const salesSnap = await getDocs(query(collection(db, "sales"), orderBy("timestamp", "desc")));
        const salesList: SettledBill[] = salesSnap.docs.map((d) => ({ ...d.data(), id: d.id } as SettledBill));
        setBills(salesList);
      } catch (err) {
        console.error("Error loading employee sales:", err);
        setToast({ type: "error", message: "Failed to load employee sales data." });
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  // Filter employees for search suggestions
  const matchingEmployees = searchQuery.trim()
    ? employees.filter((emp) => {
        const q = searchQuery.toLowerCase().trim();
        return (
          emp.name?.toLowerCase().includes(q) ||
          emp.employeeId?.includes(q) ||
          emp.mobile?.includes(q) ||
          emp.role?.toLowerCase().includes(q)
        );
      })
    : [];

  // When an employee is selected, compute their attributed sales
  const attributedBills = selectedEmployee
    ? bills
        .map((bill) => {
          // Find items sold by this employee in this bill
          const employeeItems = (bill.items || []).filter(
            (item) =>
              item.employeeId === selectedEmployee.employeeId ||
              item.employeeDocId === selectedEmployee.id
          );

          if (employeeItems.length === 0) return null;

          const employeeAttributedTotal = employeeItems.reduce((acc, item) => acc + (item.total || 0), 0);
          const employeeUnitsSold = employeeItems.reduce((acc, item) => acc + (item.quantity || 0), 0);

          return {
            bill,
            employeeItems,
            employeeAttributedTotal,
            employeeUnitsSold,
          };
        })
        .filter(Boolean) as Array<{
        bill: SettledBill;
        employeeItems: any[];
        employeeAttributedTotal: number;
        employeeUnitsSold: number;
      }>
    : [];

  // Employee KPIs
  const totalAttributedRevenue = attributedBills.reduce((acc, b) => acc + b.employeeAttributedTotal, 0);
  const totalUnitsSold = attributedBills.reduce((acc, b) => acc + b.employeeUnitsSold, 0);
  const totalBillsInvolved = attributedBills.length;
  const avgSalePerBill = totalBillsInvolved > 0 ? totalAttributedRevenue / totalBillsInvolved : 0;

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-zinc-50 font-sans text-zinc-900 select-none md:overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-4 shrink-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/sales"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200">
                  <Award className="h-4 w-4" />
                </div>
                <h1 className="text-lg font-bold tracking-tight text-zinc-900">
                  Employee Sales & Attributions
                </h1>
                <span className="rounded bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-800">
                  STAFF PERFORMANCE
                </span>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                Track retail revenue, units sold, and commission ledger attributed to each individual employee.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/pos"
              className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Open POS Billing</span>
            </Link>

            <Link
              href="/employees"
              className="flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 shadow-xs cursor-pointer"
            >
              <Users className="h-3.5 w-3.5 text-zinc-600" />
              <span>Employees List</span>
            </Link>
          </div>
        </div>

        {/* Search Bar for Employee */}
        <div className="mt-4 max-w-xl relative">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
            <input
              type="text"
              placeholder="Search employee by Name, Mobile Number, or 8-digit ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-300 bg-zinc-50/50 pl-9 pr-9 text-xs font-medium text-zinc-900 placeholder-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-hidden transition-all shadow-2xs"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick suggestions dropdown */}
          {searchQuery.trim() && matchingEmployees.length > 0 && (
            <div className="absolute left-0 right-0 top-11 z-50 rounded-xl border border-zinc-200 bg-white shadow-xl max-h-64 overflow-y-auto divide-y divide-zinc-100">
              {matchingEmployees.map((emp) => (
                <div
                  key={emp.id}
                  onClick={() => {
                    setSelectedEmployee(emp);
                    setSearchQuery("");
                  }}
                  className="p-3 hover:bg-emerald-50/70 cursor-pointer transition-colors flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center">
                      {emp.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-zinc-900">{emp.name}</div>
                      <div className="text-[10px] text-zinc-500 font-mono">
                        ID: {emp.employeeId} • Mobile: {emp.mobile}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                      {emp.role || "Staff"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Container */}
      <div className="flex-1 md:overflow-y-auto p-4 sm:p-6">
        {!selectedEmployee ? (
          /* ================= INITIAL EMPTY SEARCH STATE ================= */
          <div className="h-full flex flex-col items-center justify-center text-center p-8 rounded-2xl border-2 border-dashed border-zinc-200 bg-white">
            <div className="h-16 w-16 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mb-3 shadow-2xs">
              <Users className="h-8 w-8" />
            </div>
            <h3 className="text-base font-bold text-zinc-900">Select an Employee to View Sales</h3>
            <p className="text-xs text-zinc-500 max-w-md mt-1">
              Search by employee name, mobile number, or 8-digit numeric ID in the search box above, or choose an employee from the quick list below.
            </p>

            {/* Quick Employee Cards Grid */}
            <div className="mt-6 flex flex-wrap justify-center gap-3 max-w-2xl">
              {employees.slice(0, 6).map((emp) => (
                <button
                  key={emp.id}
                  onClick={() => setSelectedEmployee(emp)}
                  className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2.5 text-left hover:border-emerald-400 hover:bg-emerald-50/40 transition-all cursor-pointer shadow-2xs"
                >
                  <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0">
                    {emp.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-zinc-800">{emp.name}</div>
                    <div className="text-[10px] font-mono text-zinc-500">
                      {emp.employeeId} • {emp.role || "Staff"}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* ================= EMPLOYEE SELECTED DASHBOARD & BILLS ================= */
          <div className="space-y-6">
            {/* Employee Profile Header Card */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="relative h-14 w-14 rounded-full border-2 border-emerald-500 bg-emerald-50 flex items-center justify-center text-emerald-800 font-bold text-xl overflow-hidden shrink-0">
                  {selectedEmployee.profilePicUrl ? (
                    <img
                      src={selectedEmployee.profilePicUrl}
                      alt={selectedEmployee.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    selectedEmployee.name.charAt(0).toUpperCase()
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-extrabold text-zinc-900">{selectedEmployee.name}</h2>
                    <span className="rounded-md bg-emerald-100 border border-emerald-300 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                      ID: {selectedEmployee.employeeId}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                    <span className="flex items-center gap-1 font-mono">
                      <Phone className="h-3.5 w-3.5 text-zinc-400" />
                      {selectedEmployee.mobile}
                    </span>
                    <span>• Role: <strong className="text-zinc-700">{selectedEmployee.role || "Staff"}</strong></span>
                    <span>• Store: <strong className="text-zinc-700">{selectedEmployee.store || "Main Branch"}</strong></span>
                  </div>
                </div>
              </div>

              {/* Change Employee button */}
              <button
                onClick={() => setSelectedEmployee(null)}
                className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer self-start sm:self-center"
              >
                Change Employee
              </button>
            </div>

            {/* Performance KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Attributed Sales Volume
                </div>
                <div className="text-xl font-extrabold text-emerald-700 font-mono mt-0.5">
                  {formatCurrency(totalAttributedRevenue)}
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">Direct items sold by staff</div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Units Fulfilled
                </div>
                <div className="text-xl font-extrabold text-zinc-900 font-mono mt-0.5">
                  {totalUnitsSold} Pcs
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">Total product quantities</div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Bills Involved
                </div>
                <div className="text-xl font-extrabold text-zinc-900 font-mono mt-0.5">
                  {totalBillsInvolved} Bills
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">Completed transactions</div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Average Sale Per Bill
                </div>
                <div className="text-xl font-extrabold text-zinc-900 font-mono mt-0.5">
                  {formatCurrency(avgSalePerBill)}
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">Revenue per checkout</div>
              </div>
            </div>

            {/* List of Attributed Bills */}
            <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
              <div className="p-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50/70">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-xs font-bold text-zinc-900">
                    Sales Bills Attributed to {selectedEmployee.name}
                  </h3>
                </div>
                <span className="text-xs text-zinc-500 font-mono">
                  {attributedBills.length} Transactions
                </span>
              </div>

              {attributedBills.length === 0 ? (
                <div className="p-8 text-center text-zinc-400 text-xs">
                  No sales attributed to this employee yet. When ringing up products in the POS Terminal, select this employee in the item dropdown.
                </div>
              ) : (
                <div className="divide-y divide-zinc-200">
                  {attributedBills.map(({ bill, employeeItems, employeeAttributedTotal, employeeUnitsSold }) => (
                    <div key={bill.id} className="p-4 hover:bg-zinc-50/60 transition-colors space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-bold text-xs text-zinc-900 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded">
                            {bill.billNo}
                          </span>
                          <span className="text-xs text-zinc-500">
                            {new Date(bill.timestamp || bill.date).toLocaleString("en-IN")}
                          </span>
                          <span className="text-xs text-zinc-700">
                            Customer: <strong>{bill.customer ? bill.customer.customerName : "Walk-in Buyer"}</strong>
                          </span>
                        </div>

                        {/* Bill Total & Attributed Amount */}
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <span className="text-[10px] text-zinc-400 block uppercase">Staff Attribution:</span>
                            <span className="text-sm font-extrabold text-emerald-700 font-mono">
                              {formatCurrency(employeeAttributedTotal)}
                            </span>
                          </div>

                          {/* Print options */}
                          <button
                            onClick={() => printThermalReceipt(bill)}
                            className="p-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-600 cursor-pointer"
                            title="Thermal Print"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => printA4Invoice(bill)}
                            className="p-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-600 cursor-pointer"
                            title="A4 Print"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Items sold by this staff in this bill */}
                      <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5">
                        <div className="text-[10px] font-bold text-emerald-900 uppercase tracking-wider mb-1.5">
                          Items Credited ({employeeUnitsSold} Pcs):
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {employeeItems.map((item, idx) => (
                            <div key={idx} className="bg-white rounded-md p-2 border border-emerald-200/60 shadow-2xs text-xs">
                              <div className="font-semibold text-zinc-900 truncate">{item.title}</div>
                              <div className="flex justify-between items-center text-[10px] text-zinc-500 mt-1">
                                <span>Qty: <strong>{item.quantity}</strong> × ₹{item.price}</span>
                                <span className="font-bold text-emerald-800">₹{item.total.toFixed(2)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
