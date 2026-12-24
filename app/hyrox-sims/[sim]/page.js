import HyroxSimScreen from "@/app/components/hyrox/HyroxSimScreen";

// A HYROX simulation (app/lib/hyroxSims.js): personal, badge only.
export default async function HyroxSimPage({ params }) {
  const { sim } = await params;
  return <HyroxSimScreen simKey={sim} />;
}
