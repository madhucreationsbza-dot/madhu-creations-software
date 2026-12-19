"use client";

import { useState } from "react";
import Link from "next/link";
import { 
  Database, 
  Copy, 
  Check, 
  ExternalLink, 
  Server, 
  HardDrive, 
  Boxes, 
  Printer, 
  Layers, 
  FolderTree, 
  Sparkles, 
  ArrowUpRight, 
  ShieldCheck, 
  Activity, 
  CreditCard, 
  Zap,
  TrendingUp,
  RotateCw,
  QrCode,
  FileSpreadsheet
} from "lucide-react";

export default function DashboardView() {
  const [copied, setCopied] = useState(false);
  const storeEndpoint = "madhu-creations-pos.retail.cloud";

  const handleCopy = () => {
    navigator.clipboard.writeText(storeEndpoint);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex-1 flex flex-col md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] font-sans">
      {/* Burnt Copper Classic Window Title Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-white shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="font-medium text-sm text-white">Project Overview</span>
          <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[11px] font-medium text-white">
            Retail System Telemetry
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-2.5 py-0.5">
          <span className="flex h-2 w-2 rounded-full bg-[#15803d] animate-pulse"></span>
          <span className="text-[11px] font-medium text-[#157444]">All Systems Operational</span>
        </div>
      </div>

      {/* Main Classic Desktop Canvas */}
      <div className="flex-1 p-4 overflow-y-auto">
        <div className="w-full space-y-3.5">
          {/* Branch Telemetry Header Panel */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-[3px] border border-[#cbd5e1]">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-medium text-[#991b1b] tracking-tight">Madhu Creations Main Branch</h1>
                <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium text-[#157444]">
                  ONLINE
                </span>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-xs text-[#475569]">{storeEndpoint}</span>
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1e293b] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                >
                  {copied ? <Check className="h-3 w-3 text-[#15803d]" /> : <Copy className="h-3 w-3 text-[#64748b]" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            {/* Quick Colored Metrics Boxes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 md:gap-4 border-t md:border-t-0 md:border-l border-[#e2e8f0] pt-3 md:pt-0 md:pl-5">
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#e6e8fa] px-3 py-1.5">
                <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider">
                  COMPUTE SIZE
                </div>
                <div className="mt-0.5 text-xs font-medium text-[#312e81]">
                  NANO
                </div>
              </div>

              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-3 py-1.5">
                <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider">
                  RECENT BRANCH
                </div>
                <div className="mt-0.5 text-xs font-medium text-[#0e6b4c]">
                  main (active)
                </div>
              </div>

              <div className="rounded-[3px] border border-[#e5d288] bg-[#fcf3cf] px-3 py-1.5">
                <div className="text-[10px] font-medium text-[#991b1b] uppercase tracking-wider">
                  LAST BACKUP
                </div>
                <div className="mt-0.5 text-xs font-medium text-[#78350f]">
                  12 mins ago
                </div>
              </div>
            </div>
          </div>

          {/* Primary Database & Peripheral Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {/* Primary Node Card */}
            <div className="lg:col-span-2 rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden flex flex-col">
              <div className="border-b border-[#60acd6] bg-[#83c7ed] px-3.5 py-1.5 flex items-center justify-between text-[#0f172a]">
                <span className="text-xs font-medium">Primary Retail Database</span>
                <span className="rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-0.5 text-[10px] font-medium text-[#0f172a]">
                  🇮🇳 Branch #01
                </span>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-[3px] border border-[#83c7ed] bg-[#eef7fc] text-[#0369a1]">
                      <Database className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-medium text-[#0f172a]">Firestore Retail Cluster</h3>
                        <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] text-[#157444] text-[10px] font-medium px-1.5 py-0.5">
                          Healthy
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] mt-0.5">South Asia (Hyderabad Retail Cluster)</p>
                      <p className="text-[11px] text-[#64748b]">ap-south-1 · t3.nano</p>
                    </div>
                  </div>
                </div>

                {/* Colored Pastel Resource Readouts matching Tax Invoice Footer */}
                <div className="mt-4 pt-3 border-t border-[#e2e8f0] grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="bg-[#eef7fc] rounded-[3px] p-2.5 border border-[#bae6fd]">
                    <span className="text-[#991b1b] text-[10px] block font-medium">CPU UTILIZATION</span>
                    <span className="text-[#0f172a] font-medium text-sm">2.4%</span>
                  </div>
                  <div className="bg-[#e6e8fa] rounded-[3px] p-2.5 border border-[#c7d2fe]">
                    <span className="text-[#991b1b] text-[10px] block font-medium">STORAGE DISK</span>
                    <span className="text-[#312e81] font-medium text-sm">15%</span>
                  </div>
                  <div className="bg-[#f6dfe1] rounded-[3px] p-2.5 border border-[#fecdd3]">
                    <span className="text-[#991b1b] text-[10px] block font-medium">MEMORY RAM</span>
                    <span className="text-[#8b1e2b] font-medium text-sm">48%</span>
                  </div>
                  <div className="bg-[#ddf7ec] rounded-[3px] p-2.5 border border-[#99d8b5]">
                    <span className="text-[#991b1b] text-[10px] block font-medium">POS TERMINALS</span>
                    <span className="text-[#0e6b4c] font-medium text-sm">4 / 50</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Status & Hardware Card */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden flex flex-col justify-between">
              <div className="border-b border-[#60acd6] bg-[#83c7ed] px-3.5 py-1.5 flex items-center justify-between text-[#0f172a]">
                <h3 className="text-xs font-medium">Peripheral Hardware</h3>
                <span className="flex h-2 w-2 rounded-full bg-[#15803d]"></span>
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between">
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3]">
                    <div className="flex items-center gap-2">
                      <Printer className="h-4 w-4 text-[#15803d]" />
                      <span className="font-medium text-[#0f172a]">Thermal Printer</span>
                    </div>
                    <span className="text-[11px] text-[#157444] bg-white px-2 py-0.5 rounded-[3px] border border-[#99d8b5] font-medium">
                      ESC/POS Ready
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded-[3px] border border-[#bae6fd] bg-[#eef7fc]">
                    <div className="flex items-center gap-2">
                      <QrCode className="h-4 w-4 text-[#0369a1]" />
                      <span className="font-medium text-[#0f172a]">Barcode Scanner</span>
                    </div>
                    <span className="text-[11px] text-[#0369a1] bg-white px-2 py-0.5 rounded-[3px] border border-[#bae6fd] font-medium">
                      HID USB Ready
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded-[3px] border border-[#c7d2fe] bg-[#e6e8fa]">
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-[#312e81]" />
                      <span className="font-medium text-[#0f172a]">UPI / Card Terminal</span>
                    </div>
                    <span className="text-[11px] text-[#312e81] bg-white px-2 py-0.5 rounded-[3px] border border-[#c7d2fe] font-medium">
                      Dynamic QR
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#e2e8f0] mt-3">
                  <Link
                    href="/products"
                    className="flex w-full items-center justify-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] text-white py-2 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <span>Open Product Catalog</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* Fast Access Quick Modules */}
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
            <div className="border-b border-[#60acd6] bg-[#83c7ed] px-3.5 py-1.5">
              <div className="text-xs font-medium text-[#0f172a]">
                Fast Access Quick Modules
              </div>
            </div>
            <div className="p-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                { title: "Products", subtitle: "Manage catalog items", icon: Boxes, href: "/products", cardCls: "border-[#bae6fd] bg-[#eef7fc] hover:bg-[#dff1fb]", iconCls: "text-[#0369a1]" },
                { title: "Categories", subtitle: "Groups & tax slabs", icon: FolderTree, href: "/categories", cardCls: "border-[#e5d288] bg-[#fcf3cf] hover:bg-[#faecc0]", iconCls: "text-[#78350f]" },
                { title: "Variants", subtitle: "Sizes, colors, designs", icon: Layers, href: "/variants", cardCls: "border-[#c7d2fe] bg-[#e6e8fa] hover:bg-[#dadcf7]", iconCls: "text-[#312e81]" },
                { title: "POS Terminal", subtitle: "Cashier billing lane", icon: CreditCard, href: "/pos", cardCls: "border-[#99d8b5] bg-[#ddf7ec] hover:bg-[#ceefe2]", iconCls: "text-[#15803d]" },
                { title: "Stock Audit", subtitle: "Inventory stock check", icon: HardDrive, href: "/inventory", cardCls: "border-[#fed7aa] bg-[#fde7d6] hover:bg-[#fbd7bc]", iconCls: "text-[#b85418]" },
                { title: "Receipts", subtitle: "Thermal printer setup", icon: Printer, href: "/settings", cardCls: "border-[#fecdd3] bg-[#f6dfe1] hover:bg-[#f0cdd0]", iconCls: "text-[#991b1b]" },
              ].map((item) => (
                <Link
                  key={item.title}
                  href={item.href}
                  className={`group flex flex-col p-3 rounded-[3px] border ${item.cardCls} transition-colors text-left cursor-pointer`}
                >
                  <item.icon className={`h-5 w-5 ${item.iconCls} mb-2`} />
                  <span className="text-xs font-medium text-[#0f172a]">
                    {item.title}
                  </span>
                  <span className="text-[10px] text-[#475569] mt-0.5 leading-tight">
                    {item.subtitle}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
