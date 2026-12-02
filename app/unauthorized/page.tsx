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
    <div className="min-h-screen flex items-center justify-center bg-zinc-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 shadow-xl text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
          <ShieldAlert className="h-7 w-7" />
        </div>

        <div>
          <span className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[10px] font-mono font-bold uppercase text-rose-700">
            Access Restricted (403)
          </span>
          <h1 className="text-lg font-bold text-zinc-900 mt-2">
            You do not have permission to access this page
          </h1>
          <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
            {blockedFrom ? (
              <>
                Route <code className="font-mono bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-800">{blockedFrom}</code> is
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
              className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-4 py-2 text-xs font-semibold text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Go to Allowed Page</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-700 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 text-rose-600" />
            <span>Sign Out</span>
          </button>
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
