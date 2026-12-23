import AdminSafetyPrep from "@/app/components/admin/AdminSafetyPrep";

// Admin-only (the /admin layout redirects anyone else; the save route checks the admin role).
export default function AdminSafetyPrepPage() {
  return <AdminSafetyPrep />;
}
