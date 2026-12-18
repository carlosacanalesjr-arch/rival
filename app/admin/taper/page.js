import AdminTaperRules from "@/app/components/admin/AdminTaperRules";

// Admin-only: the /admin layout redirects anyone who isn't a trainer/admin account, and the
// taper_rules table only lets the trainer write (RLS).
export default function AdminTaperPage() {
  return <AdminTaperRules />;
}
