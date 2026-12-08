import PilatesClassPage from "@/app/components/pilates/PilatesClassPage";

export default async function PilatesClassRoute({ params }) {
  const { classType, classNumber } = await params;
  return <PilatesClassPage slug={classType} classNumber={Number(classNumber)} />;
}
