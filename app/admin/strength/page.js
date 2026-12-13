import AdminStrength from "@/app/components/admin/AdminStrength";

// Admin-only: the /admin layout redirects anyone who isn't a trainer/admin account; the review API
// and the plans table re-check that on the server and in the database.
export default function AdminStrengthPage() {
  return <AdminStrength />;
}
