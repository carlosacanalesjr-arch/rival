"use client";

import ReadyTestCard from "@/app/components/ready/ReadyTestCard";
import Link from "next/link";
import CategoryIcon from "@/app/components/CategoryIcon";
import { useSafetyPrep } from "@/app/lib/safetyClient";
import { AGENCY_LEVELS, DISCLAIMER, agencyMet, readinessBadges } from "@/app/lib/safetyPrep";

// Sections 2 and 3 of the Safety Prep page (the Fitness Challenges list is above them):
// Agency Assessments (follow agencies, open their practice tests) and Academy Readiness badges.
export function Disclaimer({ className = "" }) {
  return (
    <p className={`rounded-xl border border-border-subtle bg-surface px-3 py-2 text-meta text-muted ${className}`} data-testid="safety-disclaimer">
      {DISCLAIMER}
    </p>
  );
}

export function SectionTitle({ children, id }) {
  return (
    <h2 id={id} className="text-subheading text-foreground">
      {children}
    </h2>
  );
}

const levelLabel = (key) => AGENCY_LEVELS.find((l) => l.key === key)?.label || "";

function agencyStatus(agency, me) {
  const tests = agency.assessments.filter((a) => a.events.length > 0);
  if (!tests.length) return { text: "Standards coming soon", tone: "muted" };
  if (me && agencyMet(agency, me.attempts, me.group)) return { text: "Standards met ✓", tone: "good" };
  const tried = me?.attempts.some((t) => t.agency === agency.key);
  return { text: tried ? "In progress" : `${tests.length} practice test${tests.length === 1 ? "" : "s"}`, tone: "plain" };
}

export function AgencyRow({ agency, me, onFollow }) {
  const following = me?.following.includes(agency.key);
  const status = agencyStatus(agency, me);
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="agency-row">
      <Link href={`/safety-prep/${agency.key}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-rival-red">
          <CategoryIcon category="Safety Prep" size={20} />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-body font-semibold text-foreground">{agency.name}</span>
          <span className="block truncate text-meta text-muted-2">
            {[levelLabel(agency.level), agency.area, agency.practiceOnly ? "Practice only" : null].filter(Boolean).join(" · ")}
          </span>
          <span className={`block text-meta ${status.tone === "good" ? "text-emerald-400" : status.tone === "muted" ? "text-muted-3" : "text-foreground-secondary"}`}>{status.text}</span>
        </span>
      </Link>
      {onFollow && (
        <button
          type="button"
          onClick={() => onFollow(agency.key, !following)}
          aria-pressed={Boolean(following)}
          className={`min-h-9 shrink-0 rounded-full border px-3 text-meta font-semibold ${following ? "border-rival-red bg-rival-red text-white" : "border-border-subtle text-foreground-secondary hover:text-foreground"}`}
          data-testid="follow-agency"
        >
          {following ? "Following" : "Follow"}
        </button>
      )}
    </li>
  );
}

export function ReadinessBadges({ config, me }) {
  const badges = readinessBadges(config.thresholds);
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="readiness-badges">
        {badges.map((b) => {
          const earned = Boolean(me?.badges?.[b.key]);
          return (
            <li
              key={b.key}
              className={`rounded-2xl border p-3 ${earned ? "border-rival-red/40 bg-rival-red/10" : "border-border-subtle bg-surface"}`}
              data-testid={earned ? "badge-earned" : "badge-locked"}
            >
              <p className={`text-meta font-semibold ${earned ? "text-foreground" : "text-muted"}`}>
                {earned ? "🏅 " : ""}
                {b.title}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-2">{b.detail}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-meta text-muted-2">Your Safety Prep challenge results count too (a 1.5-mile run, push-ups and sit-ups in 1 minute, the step test).</p>
    </>
  );
}

export default function SafetyPrepHub() {
  const { config, me, error, loading, act } = useSafetyPrep();
  if (loading) return <p className="mt-10 px-4 text-meta text-muted-2">Loading assessments…</p>;
  if (error || !config) return <p className="mt-10 px-4 text-meta text-muted-2">{error || "Couldn't load the assessments."}</p>;
  const follow = (agency, on) => act({ action: "follow", agency, on });
  const agencies = [...config.agencies].sort((a, b) => Number(me?.following.includes(b.key)) - Number(me?.following.includes(a.key)));
  return (
    <div className="mt-10 space-y-10 px-4">
      <ReadyTestCard />
      <section aria-labelledby="sp-assessments" data-testid="agency-assessments">
        <SectionTitle id="sp-assessments">Agency Assessments</SectionTitle>
        <p className="mt-1 text-meta text-muted">Practice tests by agency. Follow yours, log a practice test, and see your results against each standard.</p>
        <ul className="mt-3 grid gap-2 lg:grid-cols-2">
          {agencies.map((a) => (
            <AgencyRow key={a.key} agency={a} me={me} onFollow={follow} />
          ))}
        </ul>
        <Disclaimer className="mt-3" />
      </section>

      <section aria-labelledby="sp-readiness" data-testid="academy-readiness">
        <SectionTitle id="sp-readiness">Academy Readiness</SectionTitle>
        <p className="mb-3 mt-1 text-meta text-muted">Badges for the milestones that matter on test day.</p>
        <ReadinessBadges config={config} me={me} />
        <Disclaimer className="mt-3" />
      </section>
    </div>
  );
}
