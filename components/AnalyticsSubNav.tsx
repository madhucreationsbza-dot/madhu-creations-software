"use client";

import Link from "next/link";
import { BarChart3, Boxes, Download, FolderTree, Receipt, RefreshCw } from "lucide-react";

export type AnalyticsSectionKey = "products" | "categories" | "sales";

interface AnalyticsSubNavProps {
  activeSection: AnalyticsSectionKey;
  title: string;
  subtitleCountLabel: string;
  loading?: boolean;
  onRefresh: () => void;
  onExportCsv: () => void;
  disableExport?: boolean;
}

const ANALYTICS_TABS: Array<{
  key: AnalyticsSectionKey;
  href: string;
  label: string;
  Icon: typeof BarChart3;
}> = [
  { key: "products", href: "/analytics/products", label: "Product Analytics", Icon: Boxes },
  { key: "categories", href: "/analytics/categories", label: "Category Analytics", Icon: FolderTree },
  { key: "sales", href: "/analytics/sales", label: "Sales Analytics", Icon: BarChart3 },
];

export default function AnalyticsSubNav({
  activeSection,
  title,
  subtitleCountLabel,
  loading = false,
  onRefresh,
  onExportCsv,
  disableExport = false,
}: AnalyticsSubNavProps) {
  return (
    <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div>
        <div className="flex items-center gap-2 text-xs text-white/85 mb-0.5">
          <span>Reports &amp; Admin</span>
          <span className="text-white/50">/</span>
          <span className="font-medium text-white">{title}</span>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-lg font-medium text-white tracking-tight">{title}</h1>
          <span className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-[11px] font-mono font-medium text-[#b85418]">
            {subtitleCountLabel}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Inline Switcher across the 3 Reports & Admin Analytics Modules */}
        <div className="flex items-center rounded-[3px] border border-[#96410f] bg-[#9e4510] p-0.5 gap-0.5">
          {ANALYTICS_TABS.map(({ key, href, label, Icon }) => {
            const isActive = activeSection === key;
            return (
              <Link
                key={key}
                href={href}
                className={`flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? "bg-white text-[#b85418]"
                    : "text-white/90 hover:bg-[#b85418] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          title="Refresh data from Firestore"
          className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#eef7fc] transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#b85418] ${loading ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>

        <button
          type="button"
          onClick={onExportCsv}
          disabled={disableExport}
          className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV</span>
        </button>

        <Link
          href="/sales"
          className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#0f172a] transition-colors cursor-pointer"
        >
          <Receipt className="h-3.5 w-3.5 text-[#b85418]" />
          <span className="hidden md:inline">Sales List</span>
        </Link>
      </div>
    </div>
  );
}
