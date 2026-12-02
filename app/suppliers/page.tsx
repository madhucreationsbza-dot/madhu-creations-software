import type { Metadata } from "next";
import SuppliersView from "@/components/SuppliersView";

export const metadata: Metadata = {
  title: "Suppliers | Madhu Creations",
  description: "Manage suppliers, third-party status, and commissions",
};

export default function SuppliersPage() {
  return <SuppliersView />;
}
