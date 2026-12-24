import AdminHyroxSims from "@/app/components/admin/AdminHyroxSims";

// Admin-only (the /admin layout redirects anyone else; the save route checks the admin role).
export default function AdminHyroxSimsPage() {
  return <AdminHyroxSims />;
}
