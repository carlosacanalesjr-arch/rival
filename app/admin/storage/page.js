import AdminStorage from "@/app/components/admin/AdminStorage";

// Admin-only: the /admin layout redirects anyone who isn't a trainer/admin account, and the API
// and the database function check again.
export default function AdminStoragePage() {
  return <AdminStorage />;
}
