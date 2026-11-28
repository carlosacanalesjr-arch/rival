import AdminFlaggedResults from "@/app/components/admin/AdminFlaggedResults";

// Admin-only: the /admin layout redirects anyone who isn't a trainer/admin account, and the
// /api/challenge-flags endpoints it calls re-check that server-side.
export default function AdminFlagsPage() {
  return <AdminFlaggedResults />;
}
