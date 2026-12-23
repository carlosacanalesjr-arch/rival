import AgencyScreen from "@/app/components/safety/AgencyScreen";

// Safety Prep: one agency's practice assessments (app/lib/safetyPrep.js).
export default async function AgencyPage({ params }) {
  const { agency } = await params;
  return <AgencyScreen agencyKey={agency} />;
}
