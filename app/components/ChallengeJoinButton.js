"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";

// The one Join / Submit Results button every challenge card uses (home "Active Challenges" row
// and the Challenges tab rows), so the flow is identical everywhere:
//   - Not joined → "Join": joins (+1 point), then goes straight to the challenge's detail page so
//     the athlete sees the full workout, rules, how to submit, and deadline. Signed-out users
//     are sent to log in.
//   - Joined → "Submit Results": opens the detail page with the submit screen already up
//     (ChallengeDetail reads `?submit=1`).
//   - Ended or removed after review → a muted button that just opens the detail page.
// Leaving is deliberately NOT available here — that lives on the detail page behind a
// confirmation, since it deletes the athlete's results and points.
export default function ChallengeJoinButton({ challenge, className = "" }) {
  const router = useRouter();
  const { joinChallenge } = useChallenges();
  const [joining, setJoining] = useState(false);

  const detailUrl = `/challenges/${challenge.id}`;
  let label = "Join";
  let style = "bg-rival-red text-white hover:bg-red-600";
  if (challenge.disqualified) {
    label = "Result Removed";
    style = "border border-border-subtle text-muted-2";
  } else if (challenge.ended) {
    label = challenge.joined ? "View Results" : "Ended";
    style = "border border-border-subtle text-muted-2";
  } else if (challenge.joined) {
    label = "Submit Results";
    style = "border border-rival-red text-rival-red hover:bg-rival-red/10";
  }

  const handleClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (challenge.disqualified || challenge.ended) return router.push(detailUrl);
    if (challenge.joined) return router.push(`${detailUrl}?submit=1`);

    setJoining(true);
    const result = await joinChallenge(challenge.id);
    setJoining(false);
    if (result.needsLogin) return router.push("/login");
    // On failure the detail page still shows its own Join button, so the athlete can retry there.
    router.push(detailUrl);
  };

  return (
    <button
      onClick={handleClick}
      disabled={joining}
      className={`flex min-h-11 items-center justify-center rounded-full font-bold transition disabled:opacity-60 ${style} ${className}`}
    >
      {joining ? "Joining…" : label}
    </button>
  );
}
