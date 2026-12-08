import AdminPilatesClassEditor from "@/app/components/admin/pilates/AdminPilatesClassEditor";

export default async function AdminPilatesClassPage({ params }) {
  const { classType, classNumber } = await params;
  return <AdminPilatesClassEditor slug={classType} classNumber={Number(classNumber)} />;
}
