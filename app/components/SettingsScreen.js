"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useTheme } from "@/app/lib/ThemeContext";
import { supabase } from "@/app/lib/supabase";
import SportPicker from "@/app/components/SportPicker";
import FriendsPrivacySection from "@/app/components/social/FriendsPrivacySection";
import { readSports, interestsToSave } from "@/app/lib/homeSports";
import ProfilePhotoSection from "@/app/components/ProfilePhotoSection";
import NotificationSettingsSection from "@/app/components/NotificationSettingsSection";
import PushNotificationsGuide from "@/app/components/PushNotificationsGuide";
import { Field, ChipGroup } from "@/app/components/authFormKit";
import { SKILL_LEVEL_OPTIONS } from "@/app/lib/sportOptions";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";
import { isMissingColumnError } from "@/app/lib/notificationPrefs";
import { authFetch } from "@/app/lib/authFetch";

const THEME_OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

// Always visible regardless of auth state (appearance isn't tied to an account) — placed above
// the login-gated Sport Profile/Interests sections below.
function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  return (
    <section>
      <h2 className="text-lg font-extrabold text-foreground">Appearance</h2>
      <p className="mt-1 text-sm text-muted-2">Choose how Kairos looks on this device.</p>
      <div className="mt-3 flex gap-2">
        {THEME_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => setTheme(opt.value)}
            aria-pressed={theme === opt.value}
            className={`min-h-11 flex-1 rounded-full border text-sm font-bold transition ${
              theme === opt.value
                ? "border-rival-red bg-rival-red/15 text-rival-red"
                : "border-border-subtle text-muted hover:border-border-strong"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Birth years to pick from: 1920 up to 10 years ago, newest first.
const BIRTH_YEARS = Array.from({ length: new Date().getFullYear() - 10 - 1920 + 1 }, (_, i) => String(new Date().getFullYear() - 10 - i));

export default function SettingsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  // profiles.sport_interests as saved (kept so older answers aren't lost), and the main / extra
  // sports Home uses (app/lib/homeSports.js).
  const [selected, setSelected] = useState([]);
  const [sports, setSports] = useState({ main: null, extras: [] });
  const [skillLevel, setSkillLevel] = useState("");
  // Used by the Cardio Converter to pick male/female ratios (see
  // supabase/migrations/20261222000000_cardio_converter.sql) — "" means not set, shown as both M/F there.
  const [sex, setSex] = useState("");
  // profiles.sex comes with 20261222000000_cardio_converter.sql: hidden until it's run.
  const [sexAvailable, setSexAvailable] = useState(true);
  // Birth year, for HYROX machine test age groups. Kept in its own owner-only table
  // (member_birth_years, supabase/migrations/20270102000000_hyrox_machine_tests.sql): leaderboards
  // only ever show the age group. Hidden until that migration is run.
  const [birthYear, setBirthYear] = useState("");
  const [birthYearAvailable, setBirthYearAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user || user.isBusiness) return;
    let cancelled = false;
    (async () => {
      const read = (columns) => supabase.from("profiles").select(columns).eq("id", user.id).single();
      let [{ data, error: fetchError }, { data: authData }, birth] = await Promise.all([
        read("sport_interests, sex"),
        supabase.auth.getUser(),
        supabase.from("member_birth_years").select("birth_year").eq("user_id", user.id).maybeSingle(),
      ]);
      if (isMissingColumnError(fetchError)) {
        ({ data, error: fetchError } = await read("sport_interests"));
        if (!cancelled) setSexAvailable(false);
      }
      if (cancelled) return;
      if (fetchError) {
        // TODO: non-blocking until the Supabase schema-cache bug (profiles.sport_interests
        // not recognized by PostgREST — see open support ticket) is resolved. Re-enable
        // strict error handling (surface as a blocking error) once that's fixed.
        console.error("Failed to load sport_interests:", fetchError);
        setWarning("Couldn't load your saved sport interests right now.");
        setSelected([]);
      } else {
        setSelected(data?.sport_interests || []);
        setSex(data?.sex ? data.sex.charAt(0).toUpperCase() + data.sex.slice(1) : "");
      }
      if (birth.error) {
        setBirthYearAvailable(false);
      } else {
        // Not saved yet: start from the date of birth given at sign-up, if any (saved on Save).
        const signupYear = String(authData?.user?.user_metadata?.dob || "").slice(0, 4);
        setBirthYear(birth.data?.birth_year ? String(birth.data.birth_year) : /^\d{4}$/.test(signupYear) ? signupYear : "");
      }
      setSports(readSports({ metadata: authData?.user?.user_metadata, interests: fetchError ? [] : data?.sport_interests }));
      setSkillLevel(authData?.user?.user_metadata?.skillLevel || "");
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleSave = async () => {
    setError("");
    setWarning("");
    setSaved(false);
    setSaving(true);
    const { error: metadataError } = await supabase.auth.updateUser({
      data: { primarySport: sports.main || "", extraSports: sports.extras, skillLevel },
    });
    // TODO: sport_interests save is non-blocking until the Supabase schema-cache bug
    // (profiles.sport_interests not recognized by PostgREST — see open support ticket)
    // is resolved. Re-enable strict error handling (block on failure, show red error)
    // once that's fixed.
    const interests = interestsToSave(sports.main, sports.extras, selected);
    const { error: updateError } = await supabase
      .from("profiles")
      .update(sexAvailable ? { sport_interests: interests, sex: sex ? sex.toLowerCase() : null } : { sport_interests: interests })
      .eq("id", user.id);
    if (updateError) {
      // Same non-blocking treatment as sport_interests above — if this is a fresh
      // `alter table profiles add column sex` (see supabase/migrations/20261222000000_cardio_converter.sql),
      // PostgREST's schema cache may need a moment (or a manual "Reload schema" in the
      // Supabase dashboard) before it recognizes the new column.
      console.error("Failed to save sport_interests/sex:", updateError);
      setWarning("Some changes couldn't be saved right now, but your other changes were.");
    }
    if (birthYearAvailable) {
      const year = Number(birthYear);
      const { error: birthError } = birthYear
        ? await supabase.from("member_birth_years").upsert({ user_id: user.id, birth_year: year })
        : await supabase.from("member_birth_years").delete().eq("user_id", user.id);
      if (birthError) {
        console.error("Failed to save birth year:", birthError);
        setWarning("Some changes couldn't be saved right now, but your other changes were.");
      }
    }
    // The Men / Women and age-group leaderboard views (display only) follow the new gender / birth
    // year on every challenge that hasn't ended. Best effort: the next submission updates it anyway.
    if (sexAvailable || birthYearAvailable) authFetch("/api/challenges/divisions", { method: "POST" }).catch(() => {});
    if (metadataError) {
      setError(metadataError.message || "Couldn't save your sports / skill level. Please try again.");
    } else {
      setSaved(true);
    }
    setSaving(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="text-base font-bold text-foreground">Settings</h1>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-6 py-6">
        <AppearanceSection />

        {user && (
          <Link
            href="/business"
            className="mt-8 flex items-center justify-between rounded-2xl border border-border-subtle bg-surface px-4 py-3 hover:border-border-strong"
            data-testid="settings-business"
          >
            <span>
              <span className="block text-sm font-bold text-foreground">Kairos for business</span>
              <span className="block text-[11px] text-muted-2">Host events or advertise as a Kairos partner</span>
            </span>
            <span className="text-rival-red">→</span>
          </Link>
        )}

        {user && !user.isBusiness && (
          <div className="mt-8 empty:hidden">
            <ProfilePhotoSection user={user} />
          </div>
        )}

        {user && !user.isBusiness && (
          <div className="mt-8 scroll-mt-20" id="notifications">
            <NotificationSettingsSection user={user} />
            <PushNotificationsGuide />
          </div>
        )}

        <div className="mt-8">
          {!user ? (
            <p className="text-sm text-muted-2">You need to be logged in to view the rest of your settings.</p>
          ) : user.isBusiness ? (
            <p className="text-sm text-muted-2">There&apos;s nothing else to configure here yet for business accounts.</p>
          ) : loading ? (
            <p className="text-sm text-muted-2">Loading…</p>
          ) : (
          <section>
            <h2 className="text-lg font-extrabold text-foreground">Sport Profile</h2>
            <p className="mt-1 text-sm text-muted-2">Your sports and skill level.</p>

            <div className="mt-4 space-y-4" id="sports">
              <SportPicker main={sports.main} extras={sports.extras} onChange={setSports} />
              <p className="-mt-2 text-[11px] text-muted-2">Home shows challenges for these sports. The Challenges page shows everything.</p>
              <Field label="Skill level">
                <ChipGroup options={SKILL_LEVEL_OPTIONS} value={skillLevel} onChange={setSkillLevel} />
              </Field>
              {sexAvailable && (
                <Field label="Gender">
                  <ChipGroup options={["Male", "Female"]} value={sex} onChange={setSex} />
                  <p className="mt-1.5 text-[11px] text-muted-2">
                    Your division (Men or Women) on HYROX test leaderboards, and the Cardio Converter&apos;s ratios.
                  </p>
                </Field>
              )}
              {birthYearAvailable && (
                <Field label="Birth year (optional)">
                  <select
                    value={birthYear}
                    onChange={(e) => setBirthYear(e.target.value)}
                    aria-label="Birth year"
                    className="w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground"
                  >
                    <option value="">Not set</option>
                    {BIRTH_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[11px] text-muted-2">
                    Puts you in an age group (under 30, 30–39, 40–49, 50+) on HYROX test leaderboards. Only the age group is shown, never
                    your birth year.
                  </p>
                </Field>
              )}
            </div>

            {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
            {warning && <p className="mt-3 text-sm text-amber-400">{warning}</p>}
            {saved && <p className="mt-3 text-sm text-emerald-400">Saved.</p>}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="mt-5 w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </section>
          )}
        </div>

        {user && !user.isBusiness && (
          <div className="mt-10 scroll-mt-20" id="friends">
            <FriendsPrivacySection />
          </div>
        )}

        <Link
          href="/about"
          className="mt-10 flex min-h-12 items-center justify-between border-t border-border-subtle pt-4 text-sm font-bold text-foreground hover:text-rival-red"
        >
          {KAIROS_COPY.about.title}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted-3" aria-hidden>
            <path d="m9 18 6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      </main>
    </div>
  );
}
