import type { Metadata } from "next";
import PurchaseAnalyticsView from "@/components/PurchaseAnalyticsView";

export const metadata: Metadata = {
  title: "Purchase Analytics | Madhu Creations",
  description: "Monthly purchase spend, supplier breakdown, and commission analytics",
};

export default function PurchaseAnalyticsPage() {
  return <PurchaseAnalyticsView />;
}
