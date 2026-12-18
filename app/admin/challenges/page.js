import AdminChallenges from "@/app/components/admin/AdminChallenges";

// Admin-only: the /admin layout redirects anyone who isn't a trainer/admin account, and
// /api/admin/challenges (plus row-level security on the tables) checks again.
export default function AdminChallengesPage() {
  return <AdminChallenges />;
}
