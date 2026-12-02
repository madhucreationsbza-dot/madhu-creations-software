"use client";

import Link from "next/link";
import { Building2, ShoppingBag } from "lucide-react";

export default function PurchasesView() {
  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3rem)] overflow-hidden bg-white select-none font-sans">
      {/* Top Header */}
      <div className="border-b border-zinc-200 bg-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Purchase Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Purchases</span>
          </div>
          <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Purchases</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Purchase orders and inward stock bills will be managed here
          </p>
        </div>

        <Link
          href="/suppliers"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs transition-colors"
        >
          <Building2 className="h-3.5 w-3.5 text-[#107548]" />
          <span>Manage Suppliers</span>
        </Link>
      </div>

      {/* Empty Canvas */}
      <div className="flex-1 overflow-auto bg-zinc-50/40 flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-dashed border-zinc-200 bg-white p-8 text-center shadow-2xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200/70 bg-emerald-50 text-[#107548]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <h2 className="text-sm font-semibold text-zinc-900">Purchases Page</h2>
          <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed">
            This module is currently blank and ready for future purchase entry workflows.
          </p>
        </div>
      </div>
    </div>
  );
}
