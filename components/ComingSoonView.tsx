"use client";

import { useState } from "react";
import { 
  Sparkles, 
  Layers, 
  ArrowRight, 
  Database, 
  HardDrive, 
  Cpu, 
  Boxes, 
  Sliders, 
  FolderTree, 
  Plus, 
  Filter, 
  Search, 
  Download, 
  ExternalLink, 
  ChevronRight, 
  CheckCircle2, 
  Clock, 
  RefreshCw,
  Terminal,
  Grid3X3,
  ListFilter
} from "lucide-react";

interface ComingSoonViewProps {
  moduleName: string;
  category: string;
  path: string;
  description: string;
  badge?: string;
  itemCount?: number;
  columns?: string[];
  sampleData?: Array<Record<string, string>>;
}

export default function ComingSoonView({
  moduleName,
  category,
  path,
  description,
  badge = "COMING SOON",
  itemCount = 142,
  columns = ["id", "sku_code", "title", "category", "price", "stock_qty", "status"],
  sampleData = [
    { id: "prd_8f01a3", sku_code: "SKU-9921", title: "Organic Basmati Rice 5kg", category: "Grains & Rice", price: "₹480.00", stock_qty: "45", status: "In Stock" },
    { id: "prd_7c12b9", sku_code: "SKU-9922", title: "Premium Sunflower Oil 1L", category: "Oils & Ghee", price: "₹165.00", stock_qty: "120", status: "In Stock" },
    { id: "prd_4e98f0", sku_code: "SKU-9923", title: "Whole Wheat Atta 10kg", category: "Flours", price: "₹420.00", stock_qty: "18", status: "Low Stock" },
    { id: "prd_2a66d5", sku_code: "SKU-9924", title: "Tata Salt Crystal 1kg", category: "Spices & Seasoning", price: "₹28.00", stock_qty: "210", status: "In Stock" },
    { id: "prd_1b44c8", sku_code: "SKU-9925", title: "Brooke Bond Red Label Tea 500g", category: "Beverages", price: "₹295.00", stock_qty: "0", status: "Out of Stock" },
  ]
}: ComingSoonViewProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "table">("overview");
  const [searchFilter, setSearchFilter] = useState("");

  const filteredData = sampleData.filter((row) => 
    Object.values(row).some((val) => val.toLowerCase().includes(searchFilter.toLowerCase()))
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] font-sans">
      {/* Classic Burnt Copper Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-3 text-white shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-sm font-medium text-white tracking-tight">{moduleName}</h1>
          <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[10px] font-medium text-white">
            {category} · {badge}
          </span>
        </div>

        {/* View Mode Switcher and Quick Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-[3px] border border-[#d67a42] bg-[#9e4510] p-0.5 text-xs">
            <button
              onClick={() => setActiveTab("overview")}
              className={`rounded-[2px] px-2.5 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "overview"
                  ? "bg-white text-[#0f172a]"
                  : "text-white/90 hover:text-white"
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveTab("table")}
              className={`rounded-[2px] px-2.5 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "table"
                  ? "bg-white text-[#0f172a]"
                  : "text-white/90 hover:text-white"
              }`}
            >
              Table Preview
            </button>
          </div>

          <button className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] transition-colors cursor-pointer">
            <Download className="h-3.5 w-3.5 text-[#475569]" />
            <span>Export</span>
          </button>

          <button className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3 py-1 text-xs font-medium text-white hover:bg-[#166534] transition-colors cursor-pointer">
            <Plus className="h-3.5 w-3.5" />
            <span>Add Entry</span>
          </button>
        </div>
      </div>

      {/* Main Content Body */}
      {activeTab === "overview" ? (
        <div className="flex-1 p-4 overflow-auto">
          {/* Colorful Soft Pastel Metrics Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <div className="rounded-[3px] border border-[#bae6fd] bg-[#eef7fc] p-3">
              <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider mb-1">
                ENDPOINT ROUTE
              </div>
              <div className="text-xs font-medium text-[#0f172a] truncate">{path}</div>
              <div className="text-[11px] text-[#0369a1] mt-1.5 flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#15803d] inline-block"></span>
                <span>Active Listener</span>
              </div>
            </div>

            <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3">
              <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider mb-1">
                STORAGE STATUS
              </div>
              <div className="text-xs font-medium text-[#0e6b4c]">IndexedDB + Cloud Sync</div>
              <div className="text-[11px] text-[#157444] mt-1.5">Offline-first local cache</div>
            </div>

            <div className="rounded-[3px] border border-[#c7d2fe] bg-[#e6e8fa] p-3">
              <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider mb-1">
                CACHE REPLICAS
              </div>
              <div className="text-xs font-medium text-[#312e81]">Local POS Cache (Active)</div>
              <div className="text-[11px] text-[#4338ca] mt-1.5">Zero billing latency</div>
            </div>

            <div className="rounded-[3px] border border-[#e5d288] bg-[#fcf3cf] p-3">
              <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider mb-1">
                HARDWARE PRINTER
              </div>
              <div className="text-xs font-medium text-[#78350f]">ESC/POS Thermal 80mm</div>
              <div className="text-[11px] text-[#157444] mt-1.5 flex items-center gap-1 font-medium">
                <CheckCircle2 className="h-3 w-3" />
                <span>Auto-cutter Enabled</span>
              </div>
            </div>
          </div>

          {/* Central Desktop Module Window */}
          <div className="flex flex-col items-center justify-center py-8">
            <div className="relative group w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
              <div className="border-b border-[#60acd6] bg-[#83c7ed] px-4 py-1.5 flex items-center justify-between text-[#0f172a]">
                <span className="text-xs font-medium">{moduleName} Node</span>
                <span className="rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-0.5 text-[10px] font-medium">
                  🇮🇳 Hyderabad
                </span>
              </div>
              <div className="p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#0369a1] border border-[#83c7ed]">
                    <Database className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-[#0f172a]">{moduleName}</h3>
                    <p className="text-xs text-[#475569]">Retail Microservice · Production</p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#e2e8f0] flex items-center justify-between text-[11px] text-[#475569]">
                  <span>CPU 1.8%</span>
                  <span className="text-[#94a3b8]">·</span>
                  <span>DISK 12%</span>
                  <span className="text-[#94a3b8]">·</span>
                  <span>RAM 38%</span>
                  <span className="text-[#94a3b8]">·</span>
                  <span className="text-[#15803d] font-medium">Synced: 0ms</span>
                </div>
              </div>
            </div>

            <div className="mt-6 text-center max-w-md">
              <div className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#e5d288] bg-[#fcf3cf] px-3 py-1 text-xs font-medium text-[#78350f] mb-2.5">
                <Sparkles className="h-3.5 w-3.5 text-[#b85418]" />
                <span>Module Interface Ready</span>
              </div>
              <h2 className="text-sm font-medium text-[#0f172a]">
                {moduleName} ({itemCount} Records)
              </h2>
              <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                {description} Switch to the <span className="font-medium text-[#0f172a]">Table Preview</span> tab above to view the schema and sample rows.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col bg-white m-3 rounded-[3px] border border-[#cbd5e1] overflow-hidden">
          {/* Table Editor Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] px-3.5 py-2 bg-[#f8fafc] text-xs">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64748b]" />
                <input
                  type="text"
                  placeholder="Filter by id, title, category, or status..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full h-8 rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-3 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer">
                <ListFilter className="h-3.5 w-3.5 text-[#475569]" />
                <span>Sort</span>
              </button>
              <div className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] text-[#475569]">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#eef7fc] border border-[#83c7ed] text-[10px] font-medium text-[#0f172a]">2</span>
                <span>Policies</span>
              </div>
              <div className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] text-[#475569]">
                <span>Role</span>
                <span className="font-medium text-[#991b1b]">retail_admin</span>
              </div>
              <button className="flex items-center gap-1 rounded-[3px] border border-[#14532d] bg-[#15803d] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                <span>Insert Row</span>
              </button>
            </div>
          </div>

          {/* Data Table with Sky Cyan thead + Slate Empty Floor */}
          <div className="flex-1 md:overflow-auto bg-[#949da8]">
            {/* Mobile Card View */}
            <div className="md:hidden p-3 space-y-2.5">
              {filteredData.map((row, idx) => (
                <div key={idx} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3 space-y-1.5 text-xs">
                  {columns.map((col) => (
                    <div key={col} className="flex items-center justify-between gap-2 py-0.5 border-b border-[#e2e8f0] last:border-b-0">
                      <span className="text-[10px] uppercase tracking-wider text-[#991b1b] font-medium">{col}</span>
                      {col === "status" ? (
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-medium border ${
                          row[col] === "In Stock"
                            ? "bg-[#ddf7ec] text-[#157444] border-[#99d8b5]"
                            : row[col] === "Low Stock"
                              ? "bg-[#fcf3cf] text-[#78350f] border-[#e5d288]"
                              : "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                        }`}>
                          {row[col]}
                        </span>
                      ) : (
                        <span className="text-[#0f172a] truncate max-w-[60%] text-right">{row[col] || "—"}</span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <table className="hidden md:table w-full text-left text-xs border-collapse bg-white">
              <thead className="sticky top-0 bg-[#83c7ed] border-b border-[#60acd6] text-[#0f172a] font-medium">
                <tr>
                  <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1]">
                    <input type="checkbox" className="rounded border-[#64748b] cursor-pointer" />
                  </th>
                  {columns.map((col) => (
                    <th key={col} className="px-3 py-2 text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider font-medium">
                      <div className="flex items-center justify-between">
                        <span>{col}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8e3ec] text-[11px] text-[#0f172a]">
                {filteredData.map((row, idx) => (
                  <tr key={idx} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors`}>
                    <td className="px-3 py-2 text-center border-r border-[#e2e8f0]">
                      <input type="checkbox" className="rounded border-[#94a3b8] cursor-pointer" />
                    </td>
                    {columns.map((col) => (
                      <td key={col} className="px-3 py-2 border-r border-[#e2e8f0] truncate max-w-[200px]">
                        {col === "status" ? (
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-medium border ${
                            row[col] === "In Stock"
                              ? "bg-[#ddf7ec] text-[#157444] border-[#99d8b5]"
                              : row[col] === "Low Stock"
                                ? "bg-[#fcf3cf] text-[#78350f] border-[#e5d288]"
                                : "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                          }`}>
                            {row[col]}
                          </span>
                        ) : (
                          row[col] || "—"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination footer bar */}
          <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] flex items-center justify-between text-xs text-[#475569]">
            <div className="flex items-center gap-3">
              <span>Page 1 of 1</span>
              <span className="text-[#cbd5e1]">|</span>
              <span>100 rows</span>
              <span className="text-[#cbd5e1]">|</span>
              <span>{filteredData.length} records displayed</span>
            </div>
            <div className="flex items-center gap-1 text-[11px]">
              <span className="rounded-[3px] px-2 py-0.5 bg-white border border-[#cbd5e1] text-[#0f172a] font-medium cursor-pointer">Data View</span>
              <span className="rounded-[3px] px-2 py-0.5 text-[#475569] hover:text-[#0f172a] cursor-pointer">Definition</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
