import type { Metadata } from "next";
import StaffManagementView from "@/components/StaffManagementView";

export const metadata: Metadata = {
  title: "Staff & Permissions | Madhu Creations",
  description: "Manage staff MPIN logins and page-level View/Edit permissions",
};

export default function StaffPage() {
  return <StaffManagementView />;
}
