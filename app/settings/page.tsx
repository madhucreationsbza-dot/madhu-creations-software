import type { Metadata } from "next";
import SettingsView from "@/components/SettingsView";

export const metadata: Metadata = {
  title: "Settings | Madhu Creations",
  description: "Business profile, thermal printer layout, and A4 invoice settings for Madhu Creations",
};

export default function SettingsPage() {
  return <SettingsView />;
}
