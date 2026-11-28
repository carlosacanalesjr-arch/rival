import ChallengeDetail from "@/app/components/ChallengeDetail";

// `?submit=1` is how the "Submit Results" button on challenge cards deep-links straight into
// the submit screen (see ChallengeJoinButton.js).
export default async function ChallengePage({ params, searchParams }) {
  const { id } = await params;
  const { submit } = await searchParams;
  return <ChallengeDetail id={id} openSubmit={submit === "1"} />;
}
