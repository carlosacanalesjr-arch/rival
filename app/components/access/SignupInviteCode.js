"use client";

import { useEffect, useState } from "react";
import CodeInput from "@/app/components/access/CodeInput";
import { checkCode, codeMessage, describeBenefit, fetchCodesStatus } from "@/app/lib/accessCodes";

// The invite code on the signup forms. Kairos is invite-only (Admin > Codes > Settings): the code
// is checked here for a clear message, then sent with the signup, and the database uses it as the
// account is created (an email signup without a valid code is refused there too).
//
// useSignupInviteCode(initialCode) -> {
//   shown      false until checked, and while the codes migration hasn't been run (signup then
//              works as before, no code)
//   required   invite-only is on
//   code, setCode
//   verify()   -> Promise<boolean>: checks the code, sets the message; true when signup can go on
//   metadata   { inviteCode } to send with the signup, or {}
//   field      the input to render
// }
export function useSignupInviteCode(initialCode = "") {
  // { shown, required } once the database has answered.
  const [mode, setMode] = useState(null);
  const [code, setCodeState] = useState(initialCode || "");
  // { code, ok, message, benefit } for the last check.
  const [checked, setChecked] = useState(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCodesStatus().then((r) => {
      if (cancelled) return;
      setMode(r.status === "ok" ? { shown: true, required: r.inviteOnly } : { shown: false, required: false });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setCode = (next) => {
    setCodeState(next);
    if (checked && checked.code !== next) setChecked(null);
  };

  const verify = async () => {
    if (!mode?.shown) return true;
    if (!code) {
      if (!mode.required) return true;
      setChecked({ code, ok: false, message: "Enter your invite code. Kairos is invite-only for now." });
      return false;
    }
    if (checked?.code === code) return checked.ok;
    setChecking(true);
    const r = await checkCode(code, true);
    setChecking(false);
    if (r.status !== "ok") {
      // Couldn't check: let the signup try; the database decides.
      setChecked(null);
      return true;
    }
    const ok = Boolean(r.result?.ok);
    setChecked({ code, ok, message: ok ? "" : codeMessage(r.result), benefit: ok ? describeBenefit(r.result) : "" });
    return ok;
  };

  const shown = Boolean(mode?.shown);
  const field = shown ? (
    <div>
      <label htmlFor="signup-invite-code" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-2">
        Invite code{mode.required ? "" : " (optional)"}
      </label>
      <CodeInput
        id="signup-invite-code"
        value={code}
        onChange={setCode}
        placeholder="Your invite code"
        invalid={checked ? !checked.ok : false}
        onBlur={() => code && verify()}
      />
      {checking && <p className="mt-1 text-xs text-muted-2">Checking…</p>}
      {checked && !checked.ok && (
        <p role="alert" className="mt-1 text-xs text-rival-red">
          {checked.message}
        </p>
      )}
      {checked?.ok && <p className="mt-1 text-xs font-semibold text-emerald-400">✓ Code accepted: {checked.benefit}</p>}
      {!checked && mode.required && <p className="mt-1 text-xs text-muted-2">Kairos is invite-only. Use the code a member or the Kairos team sent you.</p>}
    </div>
  ) : null;

  return {
    shown,
    required: Boolean(mode?.required),
    ready: mode !== null,
    code,
    setCode,
    verify,
    checking,
    metadata: shown && code ? { inviteCode: code } : {},
    field,
  };
}

// Supabase answers a signup the database refused with this generic message.
export function signupErrorMessage(err, usedCode) {
  const message = err?.message || "";
  if (/database error saving new user/i.test(message)) {
    return usedCode
      ? "Your invite code couldn't be used. It may have just been used or expired. Check it and try again."
      : "Kairos is invite-only. Enter your invite code to join.";
  }
  return message || "Couldn't create your account. Please try again.";
}
