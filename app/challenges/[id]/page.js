import ChallengeDetail from "@/app/components/ChallengeDetail";
import { ChallengeCategoryScreen } from "@/app/components/ChallengesScreen";
import { CHALLENGE_CATEGORIES } from "@/app/lib/challengeCategories";
import { categorySlug } from "@/app/lib/challengeLayout";

// /challenges/<category> (running, hyrox, deka, strength, …, plus "mine" and "past") is that
// category's page; anything else is a challenge id. No challenge id is a bare category slug.
const CATEGORY_SLUGS = new Set([...CHALLENGE_CATEGORIES.map((c) => categorySlug(c.name)), "mine", "past"]);

// `?submit=1` is how the "Submit Results" button on challenge cards deep-links straight into
// the submit screen (see ChallengeJoinButton.js).
export default async function ChallengePage({ params, searchParams }) {
  const { id } = await params;
  if (CATEGORY_SLUGS.has(id)) return <ChallengeCategoryScreen slug={id} />;
  const { submit } = await searchParams;
  return <ChallengeDetail id={id} openSubmit={submit === "1"} />;
}
