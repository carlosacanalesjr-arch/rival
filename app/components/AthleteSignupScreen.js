"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AuthHeader from "@/app/components/AuthHeader";
import { useAuth } from "@/app/lib/AuthContext";
import { signupErrorMessage, useSignupInviteCode } from "@/app/components/access/SignupInviteCode";
import { inputClass, Field, ChipGroup, PasswordField } from "@/app/components/authFormKit";
import { SKILL_LEVEL_OPTIONS as SKILL_LEVELS } from "@/app/lib/sportOptions";
import { savePendingInvite } from "@/app/lib/onboarding";
import { safeNext } from "@/app/components/legal/AgreementGate";
import { GoogleIcon } from "@/app/components/LoginScreen";

const REQUIRED_FIELDS = ["firstName", "lastName", "username", "email", "password", "dob", "city", "state"];

// Signup for new members, in order:
//   1. the invite code, checked before any account exists
//   2. the account: Google, or email and password
// Then (email) the 8-digit code at /verify-email, and AgreementGate takes them through the
// agreements, the Kairos meaning screen, their main sport and the free month (app/lib/onboarding.js).
// Program access codes aren't entered here: each program asks for its own.
//
// initialCode: from ?code= in the link a member shared. next: the page they were trying to open.
export default function AthleteSignupScreen({ initialCode = "", next = "" }) {
  const router = useRouter();
  const { signUpAthlete, logInWithProvider } = useAuth();
  const invite = useSignupInviteCode(initialCode);
  // "code" until the code is accepted, then "account".
  const [step, setStep] = useState("code");
  const [checkingCode, setCheckingCode] = useState(false);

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
  const [skillLevel, setSkillLevel] = useState("");
  // Optional — only used by the Cardio Converter to pick male/female ratios (see
  // supabase/migrations/20261222000000_cardio_converter.sql). Left unset, the converter shows both M/F columns
  // instead of guessing. Not in REQUIRED_FIELDS below on purpose.
  const [sex, setSex] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Codes aren't set up yet (the migration hasn't been run): straight to the account.
  const currentStep = invite.ready && !invite.shown ? "account" : step;

  const continueWithCode = async (e) => {
    e.preventDefault();
    if (checkingCode) return;
    setCheckingCode(true);
    const ok = await invite.verify();
    setCheckingCode(false);
    if (ok) setStep("account");
  };

  const handleGoogle = async () => {
    setError("");
    // The account is made on Google's return, so the code waits on this device; the invite
    // screen uses it then (and AgreementGate keeps them there until a valid code is used).
    savePendingInvite(invite.metadata.inviteCode || "");
    try {
      await logInWithProvider("google", safeNext(next));
    } catch (err) {
      setError(err.message || "Couldn't start sign-in. Please try again.");
    }
  };

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const requiredFilled = REQUIRED_FIELDS.every((key) => form[key].trim().length > 0);
  const isValid = requiredFilled && form.password.length >= 8 && Boolean(skillLevel)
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
      await signUpAthlete({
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
        skillLevel,
        sex: sex ? sex.toLowerCase() : null,
      });
      const target = safeNext(next);
      router.push(
        `/verify-email?email=${encodeURIComponent(form.email.trim())}${target !== "/" ? `&next=${encodeURIComponent(target)}` : ""}`
      );
    } catch (err) {
      setError(signupErrorMessage(err, Boolean(invite.metadata.inviteCode)));
    } finally {
      setSubmitting(false);
    }
  };

  const loginLink = (
    <p className="mt-6 text-center text-sm text-muted-2">
      Already have an account?{" "}
      <button
        onClick={() => router.push(safeNext(next) !== "/" ? `/login?next=${encodeURIComponent(safeNext(next))}` : "/login")}
        className="font-semibold text-rival-red hover:text-red-400"
      >
        Log in
      </button>
    </p>
  );

  if (!invite.ready) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <AuthHeader showBack />
      </div>
    );
  }

  if (currentStep === "code") {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <AuthHeader showBack />
        <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
          <div className="mb-6 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">Step 1 of 2</p>
            <h2 className="mt-1 text-2xl font-extrabold text-foreground">Enter your invite code</h2>
            <p className="mt-1 text-sm text-muted-2">
              {invite.required
                ? "We check it before your account is created."
                : "Got a code from a member or the Kairos team? Enter it for its perks."}
            </p>
          </div>
          <form onSubmit={continueWithCode} className="space-y-5" data-testid="signup-code-step">
            {invite.field}
            <button
              type="submit"
              disabled={checkingCode || (invite.required && !invite.code)}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
            >
              {checkingCode ? "Checking…" : invite.code || invite.required ? "Continue" : "Continue without a code"}
            </button>
          </form>
          {loginLink}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AuthHeader showBack onBack={invite.shown ? () => setStep("code") : undefined} />
      <main className="mx-auto w-full max-w-md flex-1 px-6 pb-12">
        <div className="mb-6 text-center">
          {invite.shown && <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">Step 2 of 2</p>}
          <h2 className="mt-1 text-2xl font-extrabold text-foreground">Create your account</h2>
          {invite.code ? (
            <p className="mt-1 text-sm text-emerald-400" data-testid="signup-code-ok">
              ✓ Invite code {invite.code} accepted.{" "}
              <button type="button" onClick={() => setStep("code")} className="font-semibold text-foreground-secondary underline">
                Change
              </button>
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-2">Set up your profile and start competing.</p>
          )}
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          className="flex w-full items-center justify-center gap-2 rounded-full border border-border-subtle bg-white py-3 text-sm font-bold text-black transition hover:bg-zinc-200"
        >
          <GoogleIcon />
          Continue with Google
        </button>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-border-subtle" />
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-3">or with email</span>
          <div className="h-px flex-1 bg-border-subtle" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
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

          {error && <p className="text-sm text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white transition hover:bg-red-600 disabled:opacity-40"
          >
            {submitting ? "Creating account…" : "Create Account"}
          </button>
        </form>

        {loginLink}
      </main>
    </div>
  );
}
