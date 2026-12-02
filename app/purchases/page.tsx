import type { Metadata } from "next";
import PurchasesView from "@/components/PurchasesView";

export const metadata: Metadata = {
  title: "Purchases | Madhu Creations",
  description: "Purchase Manager - Purchases",
};

export default function PurchasesPage() {
  return <PurchasesView />;
}
