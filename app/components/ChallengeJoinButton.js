"use client";

import { goalWords } from "@/app/lib/runningGoals";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";

// The one Join / Submit Results button every challenge card uses (home "Active Challenges" row
// and the Challenges tab rows), so the flow is identical everywhere:
//   - Not joined → "Join": opens the join screen (JoinWelcomeSheet: dates, short rules, "I agree,
//     let's go"); agreeing joins and goes to the challenge's detail page. Signed-out users are
//     sent to log in.
//   - Joined → "Submit Results": opens the detail page with the submit screen already up
//     (ChallengeDetail reads `?submit=1`).
//   - Ended or removed after review → a muted button that just opens the detail page.
//   - Running goals: Join on next week's / month's card (open until it starts) signs up
//     for it ("Join Next Week"); once joined, a muted "Starts Mon, Dec 14" until it starts.
// Leaving is deliberately NOT available here — that lives on the detail page behind a
// confirmation, since it deletes the athlete's results and points.
// `compact`: the short label for list rows that already show the dates ("Join" instead of
// "Join · Starts Jan 1" / "Join Next Week").
export default function ChallengeJoinButton({ challenge, size = "md", className = "", compact = false }) {
  const router = useRouter();
  const { user } = useAuth();
  const [showJoin, setShowJoin] = useState(false);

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
      challenge.kind === "running-goal" ? goalWords(challenge.sport).logLabel : challenge.kind === "strength-training" ? "Log Progress" : "Submit Results";
    variant = "btn-accent-outline";
  } else if (challenge.paused) {
    label = "Paused";
    variant = "btn-secondary text-muted";
  } else if ((challenge.kind === "running-goal" || challenge.custom) && !challenge.joinable) {
    label = "Joining Closed";
    variant = "btn-secondary text-muted";
  } else if (challenge.upcoming && !compact) {
    label =
      challenge.kind !== "running-goal" || challenge.custom
        ? `Join · Starts ${challenge.startLabel}`
        : challenge.period === "weekly"
          ? "Join Next Week"
          : "Join Next Month";
  }

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (challenge.disqualified || challenge.ended) return router.push(detailUrl);
    if (challenge.joined) return router.push(challenge.upcoming ? detailUrl : `${detailUrl}?submit=1`);
    if (challenge.joinable === false) return router.push(detailUrl);
    if (!user) return router.push("/login");
    setShowJoin(true);
  };

  return (
    <>
      <button onClick={handleClick} className={`btn ${size === "sm" ? "btn-sm" : ""} ${variant} ${className}`}>
        {label}
      </button>
      {showJoin &&
        createPortal(
          // React events still bubble to the card through a portal: stop them so taps in the sheet
          // don't also open the card.
          <div onClick={(e) => e.stopPropagation()}>
            <JoinWelcomeSheet challenge={challenge} onClose={() => setShowJoin(false)} onJoined={() => router.push(detailUrl)} />
          </div>,
          document.body
        )}
    </>
  );
}
