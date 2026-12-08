import PilatesClassList from "@/app/components/pilates/PilatesClassList";

export default async function PilatesClassTypePage({ params }) {
  const { classType } = await params;
  return <PilatesClassList slug={classType} />;
}
