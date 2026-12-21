import { ChallengeCategoryScreen } from "@/app/components/ChallengesScreen";

// One category of the Challenges page (or "mine" / "past"): its challenges as full cards, grouped.
export default async function ChallengeCategoryPage({ params }) {
  const { slug } = await params;
  return <ChallengeCategoryScreen slug={slug} />;
}
