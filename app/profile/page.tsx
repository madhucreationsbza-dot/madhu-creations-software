import type { Metadata } from "next";
import ProfileMenuView from "@/components/ProfileMenuView";

export const metadata: Metadata = {
  title: "Profile & All Menus | Madhu Creations",
  description: "Account details, quick printer tools, and card-based menu navigation",
};

export default function ProfilePage() {
  return <ProfileMenuView />;
}
