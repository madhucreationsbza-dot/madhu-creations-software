"use client";

import { useEffect } from "react";
import { CheckCircle2, AlertCircle, X, Info } from "lucide-react";

export interface ToastMessage {
  id?: string;
  type: "success" | "error" | "info";
  message: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  duration?: number;
}

export default function Toast({ toast, onClose, duration = 3500 }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [toast, onClose, duration]);

  if (!toast) return null;

  return (
    <div className="fixed top-3 inset-x-0 z-[9999] flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 shadow-lg text-xs text-[#0f172a] max-w-md animate-in fade-in slide-in-from-top-2 duration-150">
        <div className="shrink-0">
          {toast.type === "success" ? (
            <div className="flex h-6 w-6 items-center justify-center rounded-[3px] bg-[#ddf7ec] text-[#15803d] border border-[#99d8b5]">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
          ) : toast.type === "error" ? (
            <div className="flex h-6 w-6 items-center justify-center rounded-[3px] bg-[#f6dfe1] text-[#991b1b] border border-[#e2b4b4]">
              <AlertCircle className="h-3.5 w-3.5" />
            </div>
          ) : (
            <div className="flex h-6 w-6 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8]">
              <Info className="h-3.5 w-3.5" />
            </div>
          )}
        </div>

        <div className="flex-1 font-medium pr-1">
          {toast.message}
        </div>

        <button
          onClick={onClose}
          className="rounded-[3px] p-1 text-[#64748b] hover:text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer shrink-0"
          title="Dismiss"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
