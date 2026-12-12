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
//   - Running goals: Join on next week's / month's card (open until it starts) signs up
//     for it ("Join Next Week"); once joined, a muted "Starts Mon, Dec 14" until it starts.
// Leaving is deliberately NOT available here — that lives on the detail page behind a
// confirmation, since it deletes the athlete's results and points.
export default function ChallengeJoinButton({ challenge, size = "md", className = "" }) {
  const router = useRouter();
  const { joinChallenge } = useChallenges();
  const [joining, setJoining] = useState(false);

  const detailUrl = `/challenges/${challenge.id}`;
  let label = "Join";
  let variant = "btn-primary";
  if (challenge.disqualified) {
    label = "Result Removed";
    variant = "btn-secondary text-muted";
  } else if (challenge.ended) {
    label = challenge.joined ? "View Results" : "Ended";
    variant = "btn-secondary text-muted";
  } else if (challenge.joined && challenge.upcoming) {
    label = `Starts ${challenge.startLabel}`;
    variant = "btn-secondary text-muted";
  } else if (challenge.joined) {
    label =
      challenge.kind === "running-goal" ? "Log a Run" : challenge.kind === "strength-training" ? "Log Progress" : "Submit Results";
    variant = "btn-accent-outline";
  } else if (challenge.kind === "running-goal" && !challenge.joinable) {
    label = "Joining Closed";
    variant = "btn-secondary text-muted";
  } else if (challenge.upcoming) {
    label =
      challenge.kind !== "running-goal"
        ? `Join · Starts ${challenge.startLabel}`
        : challenge.period === "weekly"
          ? "Join Next Week"
          : "Join Next Month";
  }

  const handleClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (challenge.disqualified || challenge.ended) return router.push(detailUrl);
    if (challenge.joined) return router.push(challenge.upcoming ? detailUrl : `${detailUrl}?submit=1`);
    if (challenge.joinable === false) return router.push(detailUrl);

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
      className={`btn ${size === "sm" ? "btn-sm" : ""} ${variant} ${className}`}
    >
      {joining ? "Joining…" : label}
    </button>
  );
}
