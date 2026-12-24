"use client";

import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { CHALLENGE_CATEGORIES, canOpenChallenge, canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import CategoryIcon from "@/app/components/CategoryIcon";
import ChallengeJoinButton from "@/app/components/ChallengeJoinButton";
import ChallengesIntroCard from "@/app/components/ChallengesIntroCard";
import SafetyPrepHub from "@/app/components/safety/SafetyPrepHub";
import ReadyTestCard from "@/app/components/ready/ReadyTestCard";
import HyroxSimsSection from "@/app/components/hyrox/HyroxSimsSection";
import { SIMS_CATEGORY } from "@/app/lib/hyroxSims";
import { SAFETY_CATEGORY, SAFETY_HEADER } from "@/app/lib/safetyPrep";
import OverallRankings from "@/app/components/OverallRankings";
import { formatGoalProgress } from "@/app/lib/runningGoals";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import ChallengeListRow, { ComingSoonBadge } from "@/app/components/ChallengeListRow";
import {
  CATEGORY_FILTERS,
  CATEGORY_GROUPS,
  PREVIEW_SIZE,
  SECTION_SIZE,
  categorySlug,
  categoryUrl,
  groupOf,
  isListed,
  isPast,
  memberHiddenReason,
  collapseFormats,
  orderChallenges,
  pinRank,
  previewOf,
} from "@/app/lib/challengeLayout";

// "Aug 1, 2026" + "Aug 31, 2026" -> "Aug 1 – Aug 31, 2026"; different years keep both in full.
export function formatDateRange(startDate, endDate) {
  const [startMonthDay, startYear] = startDate.split(", ");
  const [endMonthDay, endYear] = endDate.split(", ");
  if (startYear === endYear) return `${startMonthDay} – ${endMonthDay}, ${endYear}`;
  return `${startDate} – ${endDate}`;
}

// One card in a horizontal challenge row. Deliberately minimal — icon banner, title, a one-line
// summary, dates + joined count, and the action button. Everything else (full description,
// rules, how to submit, prize, posted date) lives on the detail page.
// Also the member-card preview in Admin > Challenges (`preview`: no Join button action).
export function ChallengeCard({ challenge, onOpen, preview = false, className = "w-72 shrink-0" }) {
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => onOpen(challenge.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(challenge.id);
        }
      }}
      className={`flex cursor-pointer flex-col overflow-hidden rounded-3xl border border-border-subtle bg-surface ${className}`}
    >
      <div className={`relative flex h-28 items-center justify-center overflow-hidden bg-gradient-to-br ${challenge.accent}`}>
        {challenge.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image in the challenge-images bucket
          <img src={challenge.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur-sm">
            <CategoryIcon category={challenge.category} size={28} />
          </span>
        )}
        {challenge.paused ? (
          <span className="absolute left-3 top-3 rounded-full bg-amber-500/90 px-2.5 py-1 text-label text-black">Paused</span>
        ) : (
          !preview &&
          pinRank(challenge) >= 0 && <span className="absolute left-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-label text-white backdrop-blur-sm">Featured</span>
        )}
        <span className="absolute right-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-label text-white backdrop-blur-sm">
          {challenge.duration}
        </span>
        {!preview && memberHiddenReason(challenge) && (
          <span className="absolute bottom-3 left-3">
            <AdminPreviewBadge detail={memberHiddenReason(challenge)} className="bg-black/60" />
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <p className="truncate text-subheading text-foreground">{challenge.title}</p>
        <p className="mt-1.5 line-clamp-2 text-body text-muted">{challenge.summary}</p>
        <p className="mt-3 text-meta text-muted-2">
          {challenge.rolling
            ? "Starts when you join"
            : challenge.kind === "running-goal" || challenge.custom
              ? challenge.dateRange
              : formatDateRange(challenge.startDate, challenge.endDate)} ·{" "}
          {challenge.participants.toLocaleString()} joined
        </p>
        {isTrainingChallenge(challenge) && (
          <p className="mt-2 text-label uppercase text-sky-300">Personal · no points</p>
        )}
        {isTrainingChallenge(challenge) && challenge.joined && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-meta">
              <span className="font-semibold text-foreground">{challenge.trainingProgress.label}</span>
              {challenge.completed && <span className="font-semibold text-emerald-400">Done 🏅</span>}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
                style={{ width: `${challenge.progress}%` }}
              />
            </div>
          </div>
        )}
        {challenge.kind === "running-goal" && challenge.joined && !challenge.disqualified && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-meta">
              <span className="font-semibold text-foreground">
                {formatGoalProgress(challenge.sport, challenge.myResult?.score, challenge.goalAmount)}
              </span>
              {challenge.completed && <span className="font-semibold text-emerald-400">Goal reached 🏅</span>}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
                style={{ width: `${challenge.progress}%` }}
              />
            </div>
          </div>
        )}
        <div className="mt-auto pt-5">
          {preview ? (
            <span className="btn btn-primary pointer-events-none w-full">
              {challenge.upcoming ? `Join · Starts ${challenge.startLabel}` : "Join Challenge"}
            </span>
          ) : (
            <ChallengeJoinButton challenge={challenge} className="w-full" />
          )}
        </div>
      </div>
    </div>
  );
}

const ChevronIcon = ({ className = "" }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={className} aria-hidden>
    <path d="m9 6 6 6-6 6" />
  </svg>
);

// A dashed box for an empty or Coming Soon list. The same everywhere.
function EmptyNote({ children, testId }) {
  return (
    <p className="rounded-2xl border border-dashed border-border-subtle px-4 py-6 text-center text-meta text-muted-2" data-testid={testId}>
      {children}
    </p>
  );
}

// One section of the Challenges page: the heading (opens the category's page), a short preview
// (a category: up to PREVIEW_SIZE challenges, the first of each group; My / Past Challenges: the
// first SECTION_SIZE) as compact rows, and "See all →".
function ListSection({ name, title, items, launched = true, locked = false, progress = false, onOpen, testId }) {
  const router = useRouter();
  const url = categoryUrl(name);
  const isCategory = name !== "mine" && name !== "past";
  const shown = isCategory ? previewOf(items, PREVIEW_SIZE, name) : items.slice(0, SECTION_SIZE);
  return (
    <section className="mt-10 px-4" data-testid={testId}>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle pb-2">
        <button type="button" onClick={() => router.push(url)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" data-testid={`open-${testId}`}>
          {isCategory && <CategoryIcon category={name} size={20} className="shrink-0 text-rival-red" />}
          <h2 className="min-w-0 truncate text-subheading text-foreground">{title}</h2>
          {!locked && <span className="shrink-0 text-meta text-muted-2">{items.length}</span>}
          {!launched && <ComingSoonBadge />}
          {!launched && <AdminPreviewBadge />}
        </button>
        {!locked && items.length > 0 && (
          <button
            type="button"
            onClick={() => router.push(url)}
            className="flex min-h-11 shrink-0 items-center gap-1 px-1 text-meta font-semibold text-rival-red"
            data-testid={`see-all-${testId}`}
          >
            See all →
          </button>
        )}
      </div>
      <div className="mt-3">
        {locked ? (
          <button type="button" onClick={() => router.push(url)} className="block w-full text-left">
            <EmptyNote>{title} challenges are coming soon.</EmptyNote>
          </button>
        ) : shown.length === 0 ? (
          <EmptyNote>No {title} challenges right now. Check back soon.</EmptyNote>
        ) : (
          <ul className="space-y-2">
            {shown.map((c) => (
              <ChallengeListRow key={c.id} c={c} onOpen={onOpen} progress={progress} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

const endOf = (c) => (Number.isFinite(c.endsAt) ? c.endsAt : Date.parse(c.endDate) || 0);

// What the Challenges page and a category's page list. `mine`, `past`, and per category: its
// challenges, whether it has launched, and whether this account can open it.
export function useChallengeLists() {
  const { challenges } = useChallenges();
  const { user } = useAuth();
  const isTrainer = Boolean(user?.isTrainer);
  const [now] = useState(() => Date.now());
  const visible = challenges.filter((c) => canOpenChallenge(c, isTrainer));
  const ordered = orderChallenges(visible.filter(isListed), now);
  // One entry per movement with formats ("RAM Burpees": 30 seconds | 1 minute), challengeFormats.js.
  const listed = collapseFormats(ordered);
  // The four categories, plus any other with challenges this account can see (trainer accounts).
  const names = [...CATEGORY_FILTERS, ...new Set(listed.map((c) => c.category))].filter((n, i, all) => all.indexOf(n) === i);
  const categories = names.map((name) => {
    const category = CHALLENGE_CATEGORIES.find((c) => c.name === name);
    return {
      name,
      items: listed.filter((c) => c.category === name),
      launched: category ? category.launched : true,
      locked: category ? !canOpenChallengeCategory(name, isTrainer) : false,
    };
  });
  return {
    isTrainer,
    // Each format the member joined, on its own (its own progress and result).
    mine: ordered.filter((c) => c.joined),
    // Most recently ended first.
    past: visible.filter(isPast).sort((a, b) => endOf(b) - endOf(a) || a.title.localeCompare(b.title)),
    categories,
  };
}

// The Challenges page: My Challenges (hidden if none), then each category (Running, HYROX, DEKA,
// Strength) as a heading with a count and a short preview: one challenge from each group (Weekly,
// Monthly, Daily, Max reps, For time), up to PREVIEW_SIZE. The heading or "See all →" opens the
// category's page (/challenges/<slug>); tapping a challenge opens it.
export default function ChallengesScreen() {
  const router = useRouter();
  const { points, judgingCount } = useChallenges();
  const { user } = useAuth();
  const { mine, past, categories } = useChallengeLists();
  const openChallenge = (id) => router.push(`/challenges/${id}`);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />

      {/* Phone-width column everywhere except desktop (lg+), where the page widens so the "How
          Challenges Work" steps can sit side by side. */}
      <main className="mx-auto w-full max-w-md flex-1 pb-28 lg:max-w-3xl">
        <div className="px-4 pt-8">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-display text-foreground">Challenges</h1>
            {user && (
              <span
                className="flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3.5 py-1.5 text-meta font-semibold text-rival-red"
                aria-label={`${points} points`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 3M17 6h3a3 3 0 0 1-3 3" />
                </svg>
                {points.toLocaleString()} pts
              </span>
            )}
          </div>
          <p className="mt-2 text-body text-muted">Join a challenge and climb the leaderboard.</p>
          {judgingCount > 0 && (
            // Disputes this member was picked to judge (app/judging).
            <button
              onClick={() => router.push("/judging")}
              className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left"
            >
              <span className="text-meta font-semibold text-amber-400">
                You&apos;ve been picked to judge {judgingCount === 1 ? "a disputed result" : `${judgingCount} disputed results`}.
              </span>
              <span className="shrink-0 text-meta font-bold text-foreground">Judge</span>
            </button>
          )}
        </div>

        <div className="px-4 pt-6 empty:hidden">
          <ChallengesIntroCard />
        </div>

        {mine.length > 0 && <ListSection name="mine" title="My Challenges" items={mine} progress onOpen={openChallenge} testId="section-mine" />}
        {/* The Kairos Ready Test: personal, for every member (app/lib/readyTest.js). */}
        <div className="px-4 pt-8">
          <ReadyTestCard />
        </div>
        {categories.map((cat) => (
          <ListSection key={cat.name} {...cat} title={cat.name} onOpen={openChallenge} testId={`category-${categorySlug(cat.name)}`} />
        ))}
        {past.length > 0 && <ListSection name="past" title="Past Challenges" items={past} onOpen={openChallenge} testId="section-past" />}

        <div className="mt-4">
          <OverallRankings />
        </div>
      </main>

      <BottomNav wide />
    </div>
  );
}

// The last tab used on each category's page, kept in this browser (localStorage).
const TAB_KEY = (slug) => `kairos-challenge-tab:${slug}`;
const TAB_EVENT = "kairos-challenge-tab";
function subscribeTab(callback) {
  window.addEventListener("storage", callback);
  window.addEventListener(TAB_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(TAB_EVENT, callback);
  };
}
function readTab(slug) {
  try {
    return window.localStorage.getItem(TAB_KEY(slug));
  } catch {
    return null;
  }
}
function saveTab(slug, key) {
  try {
    window.localStorage.setItem(TAB_KEY(slug), key);
  } catch {
    // Private mode: the tab just isn't remembered.
  }
  window.dispatchEvent(new Event(TAB_EVENT));
}
const useSavedTab = (slug) =>
  useSyncExternalStore(
    subscribeTab,
    () => readTab(slug),
    () => null
  );

const BackArrow = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M15 18 9 12l6-6" />
  </svg>
);

// A category's page (/challenges/<slug>, e.g. /challenges/running): a back arrow, the category's
// name, and tabs Weekly | Monthly | Daily | Max | For time (only those with challenges). Each tab
// lists its challenges in order (pinned, then easiest to hardest) as rows with their dates (or
// "Starts when you join") and Join / Joined. The last tab used is remembered per category. Every
// category's page looks the same. A category that hasn't launched shows Coming Soon to members;
// admin and trainer accounts see it in full. "mine" and "past" list My Challenges and Past
// Challenges the same way, without tabs.
export function ChallengeCategoryScreen({ slug }) {
  const router = useRouter();
  const { mine, past, categories, isTrainer } = useChallengeLists();
  const { loaded } = useChallenges();
  const savedTab = useSavedTab(slug);
  const openChallenge = (id) => router.push(`/challenges/${id}`);

  const known = CHALLENGE_CATEGORIES.find((c) => categorySlug(c.name) === slug);
  const cat =
    slug === "mine"
      ? { name: "mine", title: "My Challenges", items: mine, launched: true, locked: false, flat: true }
      : slug === "past"
        ? { name: "past", title: "Past Challenges", items: past, launched: true, locked: false, flat: true }
        : (() => {
            const found = categories.find((c) => categorySlug(c.name) === slug);
            if (found) return { ...found, title: found.name };
            // A category with nothing this account can see yet (Olympic Weightlifting).
            return known ? { name: known.name, title: known.name, items: [], launched: known.launched, locked: !canOpenChallengeCategory(known.name, isTrainer) } : null;
          })();
  const tabs = !cat || cat.flat ? [] : CATEGORY_GROUPS.map((g) => ({ ...g, items: cat.items.filter((c) => groupOf(c) === g.key) })).filter((g) => g.items.length > 0);
  const tab = tabs.find((t) => t.key === savedTab) || tabs[0] || null;
  const list = cat?.flat ? cat.items : tab?.items || [];

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 pb-28 lg:max-w-3xl">
        <div className="flex items-center gap-2 px-4 pt-6">
          <button
            type="button"
            onClick={() => router.push("/challenges")}
            aria-label="Back to Challenges"
            className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-raised hover:text-foreground"
            data-testid="category-back"
          >
            <BackArrow />
          </button>
          {cat ? (
            <h1 className="flex min-w-0 items-center gap-2.5 text-heading text-foreground" data-testid="category-title">
              {!cat.flat && <CategoryIcon category={cat.name} size={24} className="shrink-0 text-rival-red" />}
              <span className="min-w-0 truncate">{cat.title}</span>
              {!cat.launched && <ComingSoonBadge />}
              {!cat.launched && !cat.locked && <AdminPreviewBadge />}
            </h1>
          ) : (
            <h1 className="text-heading text-foreground">{loaded ? "Category not found" : "Loading…"}</h1>
          )}
        </div>
        {/* Safety Prep: its header line, then three sections (Fitness Challenges below, then
            Agency Assessments and Academy Readiness from SafetyPrepHub). */}
        {cat?.name === SAFETY_CATEGORY && (
          <>
            <p className="mt-1 px-4 text-body text-muted" data-testid="safety-header">
              {SAFETY_HEADER}
            </p>
            {!cat.locked && <h2 className="mt-6 px-4 text-subheading text-foreground">Fitness Challenges</h2>}
          </>
        )}

        {tabs.length > 0 && !cat.locked && (
          <div className="sticky top-0 z-20 mt-4 border-b border-border-subtle bg-background/95 backdrop-blur">
            <div role="tablist" aria-label={`${cat.title} challenges`} className="flex overflow-x-auto px-2 [scrollbar-width:none]">
              {tabs.map((t) => {
                const on = t.key === tab.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => saveTab(slug, t.key)}
                    className={`-mb-px flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-meta font-semibold ${
                      on ? "border-rival-red text-foreground" : "border-transparent text-muted-2 hover:text-foreground"
                    }`}
                    data-testid={`tab-${t.key}`}
                  >
                    {t.tab}
                    <span className={`rounded-full px-1.5 text-[10px] font-bold ${on ? "bg-rival-red/15 text-rival-red" : "bg-surface-raised text-muted"}`}>{t.items.length}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-5 px-4">
          {cat?.locked ? (
            <EmptyNote testId="category-coming-soon">
              <span className="block text-subheading text-foreground">Coming Soon</span>
              <span className="mt-1 block">{cat.title} challenges are on the way. Check back soon.</span>
            </EmptyNote>
          ) : cat && list.length === 0 ? (
            loaded ? (
              <EmptyNote>No {cat.flat ? cat.title : `${cat.title} challenges`} right now. Check back soon.</EmptyNote>
            ) : null
          ) : (
            cat && (
              <section data-testid={tab ? `group-${tab.key}` : "group-all"} role={tab ? "tabpanel" : undefined}>
                {tab && (
                  <h2 className="mb-3 text-label uppercase text-muted-2">
                    {tab.title} <span className="font-normal">· {tab.items.length}</span>
                  </h2>
                )}
                <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {list.map((c) => (
                    <ChallengeListRow key={c.id} c={c} onOpen={openChallenge} progress={cat.name === "mine"} action={cat.name !== "mine" && cat.name !== "past"} />
                  ))}
                </ul>
              </section>
            )
          )}
        </div>
        {cat?.name === SAFETY_CATEGORY && !cat.locked && <SafetyPrepHub />}
        {cat?.name === SIMS_CATEGORY && !cat.locked && <HyroxSimsSection />}
      </main>
      <BottomNav wide />
    </div>
  );
}
