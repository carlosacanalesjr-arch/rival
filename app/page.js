import TopBar from "@/app/components/TopBar";
import StoriesRow from "@/app/components/StoriesRow";
import SponsoredBanner from "@/app/components/SponsoredBanner";
import MyChallenges from "@/app/components/ChallengeCards";
import HomeChallenges from "@/app/components/HomeChallenges";
import FriendsFeed from "@/app/components/social/FriendsFeed";
import Leaderboard from "@/app/components/Leaderboard";
import BottomNav from "@/app/components/BottomNav";

// Home, top to bottom: Sponsored slot → My Challenges (once joined) → the rotating "for you"
// challenge card → Friends feed → stories and the leaderboard.
export default function Home() {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-24">
        <SponsoredBanner />
        <MyChallenges />
        <HomeChallenges />
        <FriendsFeed />
        <div className="mt-8">
          <StoriesRow />
        </div>
        <Leaderboard />
      </main>
      <BottomNav />
    </div>
  );
}
