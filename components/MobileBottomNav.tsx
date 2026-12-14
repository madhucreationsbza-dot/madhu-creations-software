"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Plus, Receipt, ShoppingBag, User } from "lucide-react";
import { useAuth } from "./AuthContext";

export default function MobileBottomNav() {
  const pathname = usePathname() || "/";
  const { canView } = useAuth();

  const isRouteActive = (href: string) => {
    if (href === "/dashboard") {
      return pathname === "/dashboard" || pathname === "/";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const leftItems = [
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      allowed: canView("/dashboard"),
    },
    {
      href: "/purchases",
      label: "Purchase",
      icon: ShoppingBag,
      allowed: canView("/purchases"),
    },
  ];

  const rightItems = [
    {
      href: "/sales",
      label: "Sales",
      icon: Receipt,
      allowed: canView("/sales"),
    },
    {
      href: "/profile",
      label: "Profile",
      icon: User,
      allowed: true,
    },
  ];

  const posAllowed = canView("/pos");
  const posActive = isRouteActive("/pos");

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#cbd5e1] bg-white pb-[env(safe-area-inset-bottom)] select-none"
    >
      <div className="grid grid-cols-5 items-end h-16 px-1">
        {leftItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href);
          if (!item.allowed) {
            return (
              <div
                key={item.href}
                className="flex flex-col items-center justify-center h-full text-zinc-300"
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] mt-1 font-normal">{item.label}</span>
              </div>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center h-full transition-colors active:scale-95 ${
                active ? "text-[#b85418]" : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <div
                className={`flex h-7 w-11 items-center justify-center rounded-[3px] transition-colors ${
                  active ? "bg-[#eef7fc] border border-[#83c7ed]" : ""
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.75} />
              </div>
              <span
                className={`text-[10px] mt-0.5 leading-none font-medium`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}

        {/* Center Floating + Button for POS Billing */}
        <div className="flex flex-col items-center justify-end h-full pb-1.5">
          {posAllowed ? (
            <Link
              href="/pos"
              aria-label="POS Billing"
              className="flex flex-col items-center justify-center -mt-6 group active:scale-95 transition-transform"
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-[3px] border shadow-sm ring-4 ring-white transition-colors ${
                  posActive
                    ? "border-[#14532d] bg-[#15803d] text-white"
                    : "border-[#96410f] bg-[#b85418] group-hover:bg-[#a14814] text-white"
                }`}
              >
                <Plus className="h-6 w-6" strokeWidth={2.2} />
              </span>
              <span
                className={`text-[10px] mt-1 leading-none font-medium ${
                  posActive ? "text-[#15803d]" : "text-[#0f172a]"
                }`}
              >
                POS
              </span>
            </Link>
          ) : (
            <div className="flex flex-col items-center justify-center -mt-6 opacity-40">
              <span className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-zinc-300 text-white ring-4 ring-white">
                <Plus className="h-6 w-6" />
              </span>
              <span className="text-[10px] mt-1 font-normal text-zinc-400">POS</span>
            </div>
          )}
        </div>

        {rightItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href);
          if (!item.allowed) {
            return (
              <div
                key={item.href}
                className="flex flex-col items-center justify-center h-full text-zinc-300"
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] mt-1 font-normal">{item.label}</span>
              </div>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center h-full transition-colors active:scale-95 ${
                active ? "text-[#b85418]" : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <div
                className={`flex h-7 w-11 items-center justify-center rounded-[3px] transition-colors ${
                  active ? "bg-[#eef7fc] border border-[#83c7ed]" : ""
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.75} />
              </div>
              <span className="text-[10px] mt-0.5 leading-none font-medium">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
