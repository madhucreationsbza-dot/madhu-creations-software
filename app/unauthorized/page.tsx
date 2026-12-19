"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthContext";
import { ArrowLeft, LogOut, ShieldAlert } from "lucide-react";

function UnauthorizedContent() {
  const searchParams = useSearchParams();
  const { user, getLandingRoute, logout } = useAuth();
  const blockedFrom = searchParams.get("from");
  const safeHome = getLandingRoute();

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f3f5f8] px-4">
      <div className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-md overflow-hidden">
        <div className="border-b border-[#96410f] bg-[#b85418] px-4 py-2 flex items-center justify-between text-white">
          <span className="text-xs font-medium text-white">Access Restricted (403)</span>
          <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.5 text-[10px] font-medium text-white">
            SECURITY GUARD
          </span>
        </div>

        <div className="p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#f6dfe1] text-[#991b1b] border border-[#e2b4b4]">
            <ShieldAlert className="h-6 w-6" />
          </div>

          <div>
            <h1 className="text-base font-medium text-[#0f172a]">
              You do not have permission to access this page
            </h1>
            <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
              {blockedFrom ? (
                <>
                  Route <code className="bg-[#eef7fc] border border-[#83c7ed] px-1.5 py-0.5 rounded-[3px] text-[#0f172a]">{blockedFrom}</code> is
                  blocked for your account{user ? ` (${user.name})` : ""}. Contact Admin to grant access.
                </>
              ) : (
                "This page is restricted based on your assigned staff permissions."
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            {safeHome !== "/unauthorized" && (
              <Link
                href={safeHome}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Go to Allowed Page</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] hover:bg-[#f0cdd0] px-4 py-2 text-xs font-medium text-[#8b1e2b] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5 text-[#991b1b]" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function UnauthorizedPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-zinc-50 text-xs text-zinc-500">
          Checking permissions...
        </div>
      }
    >
      <UnauthorizedContent />
    </Suspense>
  );
}
