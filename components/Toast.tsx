"use client";

import { useEffect } from "react";
import { CheckCircle2, AlertCircle, AlertTriangle, X, Info } from "lucide-react";

export interface ToastMessage {
  id?: string;
  type: "success" | "error" | "warning" | "info";
  message: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  duration?: number;
}

const TOAST_VARIANTS: Record<
  ToastMessage["type"],
  {
    container: string;
    iconBox: string;
    dismissBtn: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    container: "border-[#86efac] bg-[#dcfce7] text-[#14532d]",
    iconBox: "bg-white/85 text-[#15803d] border-[#86efac]",
    dismissBtn: "text-[#166534] hover:text-[#052e16] hover:bg-[#bbf7d0]/70",
    Icon: CheckCircle2,
  },
  error: {
    container: "border-[#fca5a5] bg-[#fee2e2] text-[#7f1d1d]",
    iconBox: "bg-white/85 text-[#b91c1c] border-[#fca5a5]",
    dismissBtn: "text-[#991b1b] hover:text-[#450a0a] hover:bg-[#fecaca]/70",
    Icon: AlertCircle,
  },
  warning: {
    container: "border-[#fdba74] bg-[#ffedd5] text-[#7c2d12]",
    iconBox: "bg-white/85 text-[#c2410c] border-[#fdba74]",
    dismissBtn: "text-[#9a3412] hover:text-[#431407] hover:bg-[#fed7aa]/70",
    Icon: AlertTriangle,
  },
  info: {
    container: "border-[#93c5fd] bg-[#dbeafe] text-[#1e3a8a]",
    iconBox: "bg-white/85 text-[#1d4ed8] border-[#93c5fd]",
    dismissBtn: "text-[#1e40af] hover:text-[#172554] hover:bg-[#bfdbfe]/70",
    Icon: Info,
  },
};

export default function Toast({ toast, onClose, duration = 3500 }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [toast, onClose, duration]);

  if (!toast) return null;

  const variant = TOAST_VARIANTS[toast.type] || TOAST_VARIANTS.info;
  const { Icon } = variant;

  return (
    <div className="fixed top-3 inset-x-0 z-[9999] flex justify-center px-4 pointer-events-none">
      <div
        className={`pointer-events-auto flex items-center gap-2.5 rounded-[3px] border px-3 py-2 shadow-lg text-xs max-w-md animate-in fade-in slide-in-from-top-2 duration-150 ${variant.container}`}
      >
        <div className="shrink-0">
          <div
            className={`flex h-6 w-6 items-center justify-center rounded-[3px] border ${variant.iconBox}`}
          >
            <Icon className="h-3.5 w-3.5" />
          </div>
        </div>

        <div className="flex-1 font-medium pr-1">
          {toast.message}
        </div>

        <button
          onClick={onClose}
          className={`rounded-[3px] p-1 transition-colors cursor-pointer shrink-0 ${variant.dismissBtn}`}
          title="Dismiss"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
