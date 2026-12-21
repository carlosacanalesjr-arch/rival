import ChallengeBrowser from "@/app/components/ChallengeBrowser";
import { filtersFromParams } from "@/app/lib/challengeLayout";

// The full challenge menu: filters, search, results by category ("See all" on the Challenges page
// and Home links here with that section's filters in the URL).
export default async function BrowseChallengesPage({ searchParams }) {
  const params = await searchParams;
  return <ChallengeBrowser initial={filtersFromParams(params)} />;
}
