import { redirect } from "next/navigation";

// The Board tab became the Shop; the leaderboard moved to the Challenges page.
export default function BoardPage() {
  redirect("/challenges#overall-rankings");
}
