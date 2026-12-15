"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AuthHeader from "@/app/components/AuthHeader";
import { useAuth } from "@/app/lib/AuthContext";
import { signupErrorMessage, useSignupInviteCode } from "@/app/components/access/SignupInviteCode";
import AgreementCheckboxes, { allChecked } from "@/app/components/legal/AgreementCheckboxes";
import { acceptancesFor, groupsFor } from "@/app/lib/legal/agreements";
import { recordSignupAcceptances } from "@/app/lib/legal/acceptances";
import { inputClass, Field, ChipGroup, PasswordField } from "@/app/components/authFormKit";
import { PRIMARY_SPORT_OPTIONS as SPORTS, SKILL_LEVEL_OPTIONS as SKILL_LEVELS } from "@/app/lib/sportOptions";

const REQUIRED_FIELDS = ["firstName", "lastName", "username", "email", "password", "dob", "city", "state"];

// initialCode: from ?code= in the link a member shared (app/signup/*/page.js).
export default function AthleteSignupScreen({ initialCode = "" }) {
  const router = useRouter();
  const { signUpAthlete } = useAuth();
  const invite = useSignupInviteCode(initialCode);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    username: "",
    email: "",
    password: "",
    dob: "",
    city: "",
    state: "",
    homeGym: "",
  });
  const [sport, setSport] = useState("");
  const [skillLevel, setSkillLevel] = useState("");
  // Optional — only used by the Cardio Converter to pick male/female ratios (see
  // supabase/migrations/20261222000000_cardio_converter.sql). Left unset, the converter shows both M/F columns
  // instead of guessing. Not in REQUIRED_FIELDS below on purpose.
  const [sex, setSex] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [agreements, setAgreements] = useState({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const requiredFilled = REQUIRED_FIELDS.every((key) => form[key].trim().length > 0);
  const isValid = requiredFilled && form.password.length >= 8 && Boolean(sport) && Boolean(skillLevel) && allChecked(agreements, false)
    && invite.ready && (!invite.required || Boolean(invite.code));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValid) return;
    setError("");
    setSubmitting(true);
    if (!(await invite.verify())) {
      setSubmitting(false);
      return;
    }
    try {
      const signUpData = await signUpAthlete({
        ...invite.metadata,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        username: form.username.trim(),
        email: form.email.trim(),
        password: form.password,
        dob: form.dob,
        city: form.city.trim(),
        state: form.state.trim(),
        homeGym: form.homeGym.trim() || null,
        primarySport: sport,
        skillLevel,
        sex: sex ? sex.toLowerCase() : null,
      });
      // Saved with the IP and time by the database. If this fails the account still exists, and
      // AgreementGate asks for acceptance again at first login, so it isn't worth blocking on.
      if (signUpData?.user?.id) {
        const groupKeys = groupsFor(false).map((g) => g.key);
        await recordSignupAcceptances(signUpData.user.id, acceptancesFor(groupKeys)).catch((err) =>
          console.error("Couldn't record agreement acceptance", err)
        );
      }
      router.push(`/verify-email?email=${encodeURIComponent(form.email.trim())}`);
    } catch (err) {
      setError(signupErrorMessage(err, Boolean(invite.metadata.inviteCode)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader showBack />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-extrabold text-foreground">Create your athlete account</h2>
          <p className="mt-1 text-sm text-muted-2">Set up your profile and start competing.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {invite.field}

          <div className="grid grid-cols-2 gap-3">
            <Field label="First name">
              <input
                value={form.firstName}
                onChange={update("firstName")}
                placeholder="Alex"
                autoComplete="given-name"
                className={inputClass}
              />
            </Field>
            <Field label="Last name">
              <input
                value={form.lastName}
                onChange={update("lastName")}
                placeholder="Rivera"
                autoComplete="family-name"
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Username">
            <input
              value={form.username}
              onChange={update("username")}
              placeholder="alexrivera"
              autoComplete="username"
              className={inputClass}
            />
          </Field>

          <Field label="Email">
            <input
              type="email"
              value={form.email}
              onChange={update("email")}
              placeholder="you@example.com"
              autoComplete="email"
              className={inputClass}
            />
          </Field>

          <PasswordField
            value={form.password}
            onChange={update("password")}
            showPassword={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
            placeholder="At least 8 characters"
            autoComplete="new-password"
          />

          <Field label="Date of birth">
            <input type="date" value={form.dob} onChange={update("dob")} className={inputClass} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="City">
              <input value={form.city} onChange={update("city")} placeholder="Austin" className={inputClass} />
            </Field>
            <Field label="State">
              <input value={form.state} onChange={update("state")} placeholder="TX" className={inputClass} />
            </Field>
          </div>

          <Field label="Primary sport">
            <ChipGroup options={SPORTS} value={sport} onChange={setSport} />
          </Field>

          <Field label="Skill level">
            <ChipGroup options={SKILL_LEVELS} value={skillLevel} onChange={setSkillLevel} />
          </Field>

          <Field label="Sex (optional)">
            <ChipGroup options={["Male", "Female"]} value={sex} onChange={setSex} />
          </Field>

          <Field label="Home gym (optional)">
            <input
              value={form.homeGym}
              onChange={update("homeGym")}
              placeholder="e.g. CrossFit Downtown"
              className={inputClass}
            />
          </Field>

          <AgreementCheckboxes isBusiness={false} checked={agreements} onChange={setAgreements} />

          {error && <p className="text-sm text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
          >
            {submitting ? "Creating account…" : "Create Account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-2">
          Already have an account?{" "}
          <button onClick={() => router.push("/login")} className="font-semibold text-rival-red hover:text-red-400">
            Log in
          </button>
        </p>
      </main>
    </div>
  );
}
