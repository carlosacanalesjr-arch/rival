import { AdminPilatesClassList } from "@/app/components/admin/pilates/AdminPilatesLists";

export default async function AdminPilatesClassTypePage({ params }) {
  const { classType } = await params;
  return <AdminPilatesClassList slug={classType} />;
}
