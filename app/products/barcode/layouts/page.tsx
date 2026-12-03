import type { Metadata } from "next";
import BarcodeLayoutsView from "@/components/BarcodeLayoutsView";

export const metadata: Metadata = {
  title: "Barcode Layouts | Madhu Creations",
  description: "Configure and save reusable barcode sticker layouts",
};

export default function BarcodeLayoutsPage() {
  return <BarcodeLayoutsView />;
}
