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
    <div className="flex flex-1 min-h-0 flex-col bg-[#f3f5f8] font-sans text-[#0f172a] select-none md:overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 shrink-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/sales"
              className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#d67a42] bg-[#9e4510] text-white hover:bg-[#8a3a0c] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#9e4510] text-white border border-[#d67a42]">
                  <Award className="h-4 w-4" />
                </div>
                <h1 className="text-lg font-medium tracking-tight text-white">
                  Employee Sales & Attributions
                </h1>
                <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[10px] font-mono font-medium text-white">
                  STAFF PERFORMANCE
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/pos"
              className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Open POS Billing</span>
            </Link>

            <Link
              href="/employees"
              className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#1e293b] cursor-pointer"
            >
              <Users className="h-3.5 w-3.5 text-[#1e293b]" />
              <span>Employees List</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Search Bar for Employee */}
      <div className="border-b border-[#cbd5e1] bg-[#f8fafc] px-4 sm:px-6 py-2.5 shrink-0">
        <div className="max-w-xl relative">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748b]" />
            <input
              type="text"
              placeholder="Search employee by Name, Mobile Number, or 8-digit ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 rounded-[3px] border border-[#cbd5e1] bg-white pl-9 pr-9 text-xs font-medium text-[#0f172a] placeholder-[#64748b] focus:border-[#0284c7] focus:outline-hidden transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#0f172a] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick suggestions dropdown */}
          {searchQuery.trim() && matchingEmployees.length > 0 && (
            <div className="absolute left-0 right-0 top-10 z-50 rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl max-h-64 overflow-y-auto divide-y divide-[#d8e3ec]">
              {matchingEmployees.map((emp) => (
                <div
                  key={emp.id}
                  onClick={() => {
                    setSelectedEmployee(emp);
                    setSearchQuery("");
                  }}
                  className="p-3 hover:bg-[#dff1fb] cursor-pointer transition-colors flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] text-[#0e6b4c] font-medium text-xs flex items-center justify-center">
                      {emp.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-xs font-medium text-[#0f172a]">{emp.name}</div>
                      <div className="text-[10px] text-[#475569] font-mono">
                        ID: {emp.employeeId} • Mobile: {emp.mobile}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="rounded-[3px] border border-[#c5caf2] bg-[#e6e8fa] px-2 py-0.5 text-[10px] font-medium text-[#312e81]">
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
      <div className="flex-1 md:overflow-y-auto p-4 sm:p-6 bg-[#949da8]">
        {!selectedEmployee ? (
          /* ================= INITIAL EMPTY SEARCH STATE ================= */
          <div className="h-full flex flex-col items-center justify-center text-center p-8 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="h-14 w-14 rounded-[3px] bg-[#e6e8fa] border border-[#c5caf2] text-[#312e81] flex items-center justify-center mb-3">
              <Users className="h-7 w-7" />
            </div>
            <h3 className="text-base font-medium text-[#0f172a]">Select an Employee to View Sales</h3>
            <p className="text-xs text-[#475569] max-w-md mt-1">
              Search by employee name, mobile number, or 8-digit numeric ID in the search box above, or choose an employee from the quick list below.
            </p>

            {/* Quick Employee Cards Grid */}
            <div className="mt-6 flex flex-wrap justify-center gap-3 max-w-2xl">
              {employees.slice(0, 6).map((emp) => (
                <button
                  key={emp.id}
                  onClick={() => setSelectedEmployee(emp)}
                  className="flex items-center gap-2.5 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-2.5 text-left hover:border-[#60acd6] hover:bg-[#eef7fc] transition-all cursor-pointer"
                >
                  <div className="h-8 w-8 rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] text-[#0e6b4c] font-medium text-xs flex items-center justify-center shrink-0">
                    {emp.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-[#0f172a]">{emp.name}</div>
                    <div className="text-[10px] font-mono text-[#475569]">
                      {emp.employeeId} • {emp.role || "Staff"}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* ================= EMPLOYEE SELECTED DASHBOARD & BILLS ================= */
          <div className="space-y-4">
            {/* Employee Profile Header Card */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="relative h-14 w-14 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] flex items-center justify-center text-[#0e6b4c] font-medium text-xl overflow-hidden shrink-0">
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
                    <h2 className="text-base font-medium text-[#0f172a]">{selectedEmployee.name}</h2>
                    <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 font-mono text-[11px] font-medium text-[#0e6b4c]">
                      ID: {selectedEmployee.employeeId}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#475569]">
                    <span className="flex items-center gap-1 font-mono">
                      <Phone className="h-3.5 w-3.5 text-[#64748b]" />
                      {selectedEmployee.mobile}
                    </span>
                    <span>• Role: <span className="font-medium text-[#0f172a]">{selectedEmployee.role || "Staff"}</span></span>
                    <span>• Store: <span className="font-medium text-[#0f172a]">{selectedEmployee.store || "Main Branch"}</span></span>
                  </div>
                </div>
              </div>

              {/* Change Employee button */}
              <button
                onClick={() => setSelectedEmployee(null)}
                className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] transition-colors cursor-pointer self-start sm:self-center"
              >
                Change Employee
              </button>
            </div>

            {/* Performance KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b]">
                  Attributed Sales Volume
                </div>
                <div className="text-xl font-medium text-[#0e6b4c] font-mono mt-0.5">
                  {formatCurrency(totalAttributedRevenue)}
                </div>
                <div className="text-[10px] text-[#0e6b4c]/80 mt-0.5">Direct items sold by staff</div>
              </div>

              <div className="rounded-[3px] border border-[#c5caf2] bg-[#e6e8fa] p-4">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b]">
                  Units Fulfilled
                </div>
                <div className="text-xl font-medium text-[#312e81] font-mono mt-0.5">
                  {totalUnitsSold} Pcs
                </div>
                <div className="text-[10px] text-[#312e81]/80 mt-0.5">Total product quantities</div>
              </div>

              <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-4">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b]">
                  Bills Involved
                </div>
                <div className="text-xl font-medium text-[#8b1e2b] font-mono mt-0.5">
                  {totalBillsInvolved} Bills
                </div>
                <div className="text-[10px] text-[#8b1e2b]/80 mt-0.5">Completed transactions</div>
              </div>

              <div className="rounded-[3px] border border-[#ead387] bg-[#fcf3cf] p-4">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b]">
                  Average Sale Per Bill
                </div>
                <div className="text-xl font-medium text-[#78350f] font-mono mt-0.5">
                  {formatCurrency(avgSalePerBill)}
                </div>
                <div className="text-[10px] text-[#78350f]/80 mt-0.5">Revenue per checkout</div>
              </div>
            </div>

            {/* List of Attributed Bills */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#60acd6] flex items-center justify-between bg-[#83c7ed] text-[#0f172a]">
                <div className="flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#0f172a]" />
                  <h3 className="text-xs font-medium text-[#0f172a]">
                    Sales Bills Attributed to {selectedEmployee.name}
                  </h3>
                </div>
                <span className="rounded-[3px] border border-[#60acd6] bg-white px-2 py-0.5 text-[11px] text-[#0f172a] font-mono font-medium">
                  {attributedBills.length} Transactions
                </span>
              </div>

              {attributedBills.length === 0 ? (
                <div className="p-8 text-center text-[#475569] text-xs">
                  No sales attributed to this employee yet. When ringing up products in the POS Terminal, select this employee in the item dropdown.
                </div>
              ) : (
                <div className="divide-y divide-[#d8e3ec]">
                  {attributedBills.map(({ bill, employeeItems, employeeAttributedTotal, employeeUnitsSold }, idx) => (
                    <div
                      key={bill.id}
                      className={`p-4 ${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors space-y-3`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-mono font-medium text-xs text-[#312e81] bg-[#e6e8fa] border border-[#c5caf2] px-2 py-0.5 rounded-[3px]">
                            {bill.billNo}
                          </span>
                          <span className="text-xs text-[#475569]">
                            {new Date(bill.timestamp || bill.date).toLocaleString("en-IN")}
                          </span>
                          <span className="text-xs text-[#475569]">
                            Customer: <span className="font-medium text-[#0f172a]">{bill.customer ? bill.customer.customerName : "Walk-in Buyer"}</span>
                          </span>
                        </div>

                        {/* Bill Total & Attributed Amount */}
                        <div className="flex items-center gap-2">
                          <div className="text-right mr-1">
                            <span className="text-[10px] text-[#991b1b] block uppercase font-medium">Staff Attribution:</span>
                            <span className="text-sm font-medium text-[#0e6b4c] font-mono">
                              {formatCurrency(employeeAttributedTotal)}
                            </span>
                          </div>

                          {/* Print options */}
                          <button
                            onClick={() => printThermalReceipt(bill)}
                            className="p-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] cursor-pointer"
                            title="Thermal Print"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => printA4Invoice(bill)}
                            className="p-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] text-[#157444] cursor-pointer"
                            title="A4 Print"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Items sold by this staff in this bill */}
                      <div className="rounded-[3px] border border-[#99d8b5] bg-[#ecf8f1] p-2.5">
                        <div className="text-[10px] font-medium text-[#0e6b4c] uppercase tracking-wider mb-1.5">
                          Items Credited ({employeeUnitsSold} Pcs):
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {employeeItems.map((item, itemIdx) => (
                            <div key={itemIdx} className="bg-white rounded-[3px] p-2 border border-[#cbd5e1] text-xs">
                              <div className="font-medium text-[#0f172a] truncate">{item.title}</div>
                              <div className="flex justify-between items-center text-[10px] text-[#475569] mt-1">
                                <span>Qty: <span className="font-medium text-[#0f172a]">{item.quantity}</span> × ₹{item.price}</span>
                                <span className="font-medium text-[#0e6b4c]">₹{item.total.toFixed(2)}</span>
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
