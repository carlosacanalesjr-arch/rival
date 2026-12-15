"use client";

import { useEffect, useState } from "react";
import CodeInput from "@/app/components/access/CodeInput";
import { useAccess } from "@/app/lib/AccessContext";
import { codeMessage, describeBenefit, fetchMyInvites, inviteLink, redeemCode } from "@/app/lib/accessCodes";

// Profile: the member's invite codes to share (and who joined with them), a box to redeem a
// code, and what their codes have given them. Hidden until the codes migration has been run.

const formatDay = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function InviteRow({ invite }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(invite.code);
  const joined = invite.joined?.[0];

  const share = async () => {
    const text = `Join me on Kairos. My invite code: ${invite.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Join me on Kairos", text, url: link });
        return;
      } catch {
        // cancelled: fall through to copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the code is on screen to copy by hand
    }
  };

  return (
    <li className="flex min-h-12 items-center gap-3 py-2">
      <span className={`font-mono text-sm font-bold tracking-widest ${invite.used ? "text-muted-3 line-through" : "text-foreground"}`}>
        {invite.code}
      </span>
      <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-2">
        {joined ? `${joined.name} joined · ${formatDay(joined.joined_at)}` : invite.active ? "" : "Turned off"}
      </span>
      {!invite.used && invite.active && (
        <button
          type="button"
          onClick={share}
          className="min-h-9 shrink-0 rounded-full border border-border-subtle px-3 text-xs font-bold text-foreground-secondary hover:border-border-strong"
        >
          {copied ? "Copied" : "Share"}
        </button>
      )}
    </li>
  );
}

function InviteFriends() {
  // { status, allowed, codes }
  const [state, setState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchMyInvites().then((r) => {
      if (!cancelled) setState(r);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state || state.status !== "ok" || state.codes.length === 0) return null;
  const left = state.codes.filter((c) => !c.used && c.active).length;

  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-foreground">Invite friends</h3>
        <span className="text-xs text-muted-2">
          {left} of {state.codes.length} left
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">Kairos is invite-only. Each code lets one friend join; share the link or the code.</p>
      <ul className="mt-2 divide-y divide-border-subtle">
        {state.codes.map((invite) => (
          <InviteRow key={invite.code} invite={invite} />
        ))}
      </ul>
    </div>
  );
}

function RedeemCode() {
  const { refresh } = useAccess();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // { ok, text }
  const [message, setMessage] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!code || busy) return;
    setBusy(true);
    setMessage(null);
    const r = await redeemCode(code);
    setBusy(false);
    if (r.status !== "ok") return setMessage({ ok: false, text: "We couldn't check that code. Try again." });
    if (!r.result?.ok) return setMessage({ ok: false, text: codeMessage(r.result) });
    setMessage({
      ok: true,
      text:
        r.result.kind === "discount"
          ? `Saved to your account: ${describeBenefit(r.result)}. It's applied when you check out.`
          : `Done: ${describeBenefit(r.result)}.`,
    });
    setCode("");
    refresh();
  };

  return (
    <form onSubmit={submit} className="rounded-2xl border border-border-subtle bg-surface p-4">
      <label htmlFor="redeem-code" className="text-sm font-bold text-foreground">
        Have a code?
      </label>
      <p className="mt-1 text-xs text-muted">Program access, free membership, or a discount.</p>
      <div className="mt-2 flex gap-2">
        <CodeInput id="redeem-code" value={code} onChange={setCode} placeholder="Enter code" invalid={message ? !message.ok : false} />
        <button
          type="submit"
          disabled={!code || busy}
          className="min-h-11 shrink-0 rounded-full bg-rival-red px-4 text-sm font-bold text-white hover:bg-red-600 disabled:opacity-40"
        >
          {busy ? "…" : "Redeem"}
        </button>
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-2 text-xs ${message.ok ? "font-semibold text-emerald-400" : "text-rival-red"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function MyBenefits() {
  const { access } = useAccess();
  const freeUntil = access?.freeUntil && Date.parse(access.freeUntil) > Date.parse(access.serverNow || 0) ? access.freeUntil : null;
  const items = [
    ...(freeUntil ? [`Free membership until ${formatDay(freeUntil)}`] : []),
    ...(access?.programs || []).map((p) => `${p.programId} unlocked until ${formatDay(p.expiresAt)}`),
    ...(access?.discounts || []).map((d) => `${d.code}: ${describeBenefit({ kind: "discount", discount_percent: d.percent, discount_months: d.months, applies_to: d.appliesTo, program_id: d.programId })} at checkout`),
  ];
  if (items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-4">
      <h3 className="text-sm font-bold text-foreground">From your codes</h3>
      <ul className="mt-1.5 space-y-1">
        {items.map((text) => (
          <li key={text} className="text-xs text-muted">
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ProfileAccessSection() {
  const { status } = useAccess();
  if (status !== "ok") return null;
  return (
    <div className="space-y-3 border-b border-border-subtle px-4 py-4">
      <MyBenefits />
      <InviteFriends />
      <RedeemCode />
    </div>
  );
}
