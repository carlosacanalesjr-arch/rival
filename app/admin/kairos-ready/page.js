import AdminReadyTest from "@/app/components/admin/AdminReadyTest";

// Admin-only (the /admin layout redirects anyone else; the save route checks the admin role).
export default function AdminKairosReadyPage() {
  return <AdminReadyTest />;
}
