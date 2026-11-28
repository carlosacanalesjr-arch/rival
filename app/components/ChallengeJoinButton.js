"use client";

import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";

// The one Join / Submit Results button every challenge card uses (home "Active Challenges" row
// and the Challenges tab rows), so the flow is identical everywhere:
//   - Not joined → "Join": joins, then goes straight to the challenge's detail page so the
//     athlete sees the full workout, rules, how to submit, and deadline.
//   - Joined → "Submit Results": opens the detail page with the submit screen already up
//     (ChallengeDetail reads `?submit=1`).
// Leaving is deliberately NOT available here — that lives on the detail page behind a
// confirmation, since it deletes the athlete's results.
export default function ChallengeJoinButton({ challenge, className = "" }) {
  const router = useRouter();
  const { joinChallenge } = useChallenges();

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (challenge.joined) {
      router.push(`/challenges/${challenge.id}?submit=1`);
    } else {
      joinChallenge(challenge.id);
      router.push(`/challenges/${challenge.id}`);
    }
  };

  return (
    <button
      onClick={handleClick}
      className={`flex min-h-11 items-center justify-center rounded-full font-bold transition ${
        challenge.joined
          ? "border border-rival-red text-rival-red hover:bg-rival-red/10"
          : "bg-rival-red text-white hover:bg-red-600"
      } ${className}`}
    >
      {challenge.joined ? "Submit Results" : "Join"}
    </button>
  );
}
