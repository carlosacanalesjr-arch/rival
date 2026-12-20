"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { computeCompletionBadges } from "@/app/lib/challengeBadges";
import { hundredDaysBadges } from "@/app/lib/hundredDays";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { computeFoundationCompleteBadge } from "@/app/lib/achievements";
import { useFoundation } from "@/app/lib/FoundationContext";
import { useAuth } from "@/app/lib/AuthContext";
import ProfileAccessSection from "@/app/components/access/ProfileAccessSection";
import { supabase } from "@/app/lib/supabase";
import { getInitials } from "@/app/lib/initials";
import { formatGoalProgress } from "@/app/lib/runningGoals";
import { formatChallengeScore } from "@/app/lib/customChallenges";
import BadgeIcon from "@/app/components/BadgeIcon";
import ReportIssueModal from "@/app/components/ReportIssueModal";
import BottomNav from "@/app/components/BottomNav";

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V4s-1 1-4 1-5-2-8-2-4 1-4 1z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 22V4" strokeLinecap="round" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path
        d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const TABS = ["Challenges", "Achievements"];

function challengeStatus(c) {
  if (c.disqualified) return "Result removed after review";
  if (c.kind === "running-goal") {
    const miles = formatGoalProgress(c.sport, c.myResult?.score, c.goalAmount);
    if (c.completed) return `${miles} · Goal reached`;
    if (c.upcoming) return `Starts ${c.startLabel}`;
    return c.ended ? `${miles} · Ended` : miles;
  }
  if (c.upcoming) return `Starts ${c.startLabel}`;
  // Strength training challenges: their progress (logs add up; "score" isn't a result).
  if (c.trainingProgress) return `${c.trainingProgress.label}${c.completed ? " · Completed" : ""}${c.ended ? " · Ended" : ""}`;
  if (c.myResult?.score != null) return `${formatChallengeScore(c, c.myResult.score)}${c.ended ? " · Ended" : ""}`;
  return c.ended ? "Ended" : "Participating";
}

// Your own profile ("/profile/you"): name, username and home gym from Supabase, the challenges
// you've joined, and the badges you've earned. There are no other member profiles yet.
export default function ProfileScreen({ id }) {
  const router = useRouter();
  const { challenges } = useChallenges();
  const { user, initializing } = useAuth();
  const { foundationCompletedIds, isFoundationComplete } = useFoundation();
  const [activeTab, setActiveTab] = useState("Challenges");
  const [showReportIssue, setShowReportIssue] = useState(false);
  const [realProfile, setRealProfile] = useState(null);

  const isSelf = id === "you";

  useEffect(() => {
    if (!isSelf || !user) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("username, full_name, home_gym")
        .eq("id", user.id)
        .single();
      if (cancelled) return;
      if (error) {
        console.error(error);
        setRealProfile({});
      } else {
        setRealProfile(data || {});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSelf, user]);

  if (!isSelf || (!initializing && !user)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-bold text-foreground">{isSelf ? "Log in to see your profile" : "Athlete not found"}</p>
        <button
          onClick={() => router.push(isSelf ? "/login" : "/")}
          className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
        >
          {isSelf ? "Log In" : "Back to Home"}
        </button>
      </div>
    );
  }

  const profileLoading = initializing || realProfile === null;
  const displayName = realProfile?.full_name || user?.firstName || "Athlete";
  const displayHandle = realProfile?.username ? `@${realProfile.username}` : "Add a username";
  const displayHomeGym = realProfile?.home_gym || "Add your home gym";
  const displayInitials = getInitials({ firstName: displayName, email: user?.email });

  // Active and upcoming first, then past ones.
  const joinedChallenges = challenges.filter((c) => c.joined).sort((a, b) => Number(a.ended) - Number(b.ended));

  const foundationBadge = computeFoundationCompleteBadge({
    started: foundationCompletedIds.size > 0,
    complete: isFoundationComplete,
  });
  // The 100-day challenge (app/lib/hundredDays.js): a badge per milestone, with the version.
  const hundred = challenges.find((c) => c.hundredDays && c.joined);
  const achievements = [
    ...(hundred ? hundredDaysBadges(hundred, hundred.trainingProgress?.hundred, hundred.myResult?.version) : []),
    ...computeCompletionBadges({
      challenges,
      completedChallengeIds: challenges
        .filter((c) => (c.kind === "running-goal" || isTrainingChallenge(c)) && c.completed && !c.hundredDays)
        .map((c) => c.id),
    }),
    ...(foundationBadge ? [foundationBadge] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{profileLoading ? "" : displayHandle}</h1>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 pb-24">
        <div className="border-b border-border-subtle bg-surface px-4 pb-5 pt-6">
          <div className="flex items-start gap-4">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rival-red to-rival-red-dim text-2xl font-extrabold text-white">
              {profileLoading ? "" : displayInitials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-extrabold text-foreground">{profileLoading ? "Loading…" : displayName}</p>
              {!profileLoading && realProfile?.username && <p className="truncate text-sm text-muted-2">{displayHandle}</p>}
              <p className="mt-1 flex items-center gap-1 truncate text-xs text-muted">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 21h18M6 21V9l6-5 6 5v12M10 21v-6h4v6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {profileLoading ? "" : displayHomeGym}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => router.push("/settings")}
                aria-label="Edit profile"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border-subtle text-foreground-secondary transition hover:bg-surface-raised hover:text-foreground"
              >
                <PencilIcon />
              </button>
              <button
                onClick={() => setShowReportIssue(true)}
                aria-label="Report an issue"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border-subtle text-muted transition hover:bg-surface-raised hover:text-foreground"
              >
                <FlagIcon />
              </button>
            </div>
          </div>
        </div>

        <ProfileAccessSection />

        <Link
          href="/calendar"
          className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3 hover:bg-surface-raised"
          data-testid="profile-calendar"
        >
          <div className="min-w-0">
            <p className="text-sm font-bold text-foreground">My calendar</p>
            <p className="text-[11px] text-muted-2">Your events, tapers, recovery days and workouts</p>
          </div>
          <span className="shrink-0 text-muted" aria-hidden>
            →
          </span>
        </Link>

        <div className="sticky top-[49px] z-20 flex border-b border-border-subtle bg-background/95 backdrop-blur">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 border-b-2 py-3 text-sm font-bold transition ${
                activeTab === tab ? "border-rival-red text-foreground" : "border-transparent text-muted-2"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {activeTab === "Challenges" && (
          <div className="space-y-3 p-4">
            {joinedChallenges.length === 0 && <p className="text-sm text-muted-2">Not participating in any challenges yet.</p>}
            {joinedChallenges.map((challenge) => (
              <Link
                key={challenge.id}
                href={`/challenges/${challenge.id}`}
                className="block rounded-xl border border-border-subtle bg-surface p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-bold text-foreground">{challenge.title}</p>
                  <span className="shrink-0 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
                    {challenge.category}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-2">
                  {challenge.kind === "running-goal" ? `${challenge.dateRange} · ` : ""}
                  {challengeStatus(challenge)}
                </p>
              </Link>
            ))}
          </div>
        )}

        {activeTab === "Achievements" && (
          <div className="p-4">
            {achievements.length === 0 ? (
              <p className="text-sm text-muted-2">No badges yet. Reach a Running goal or finish a Strength training challenge to earn your first one.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {achievements.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-4 text-center ${
                      a.earned ? "border-rival-red/40 bg-rival-red/5" : "border-border-subtle bg-surface opacity-50"
                    }`}
                  >
                    <BadgeIcon id={a.iconId ?? a.id} earned={a.earned} />
                    <p className="mt-2 text-sm font-bold text-foreground">{a.title}</p>
                    <p className="mt-1 text-[11px] text-muted-2">{a.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {showReportIssue && <ReportIssueModal onClose={() => setShowReportIssue(false)} />}

      <BottomNav />
    </div>
  );
}
