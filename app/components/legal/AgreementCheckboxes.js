"use client";

import { DOCUMENT_INFO, groupsFor } from "@/app/lib/legal/agreements";

// Document names open the full page in a new tab, so reading one never loses a half-filled form.
function DocLink({ doc }) {
  const { title, href } = DOCUMENT_INFO[doc];
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold text-rival-red underline-offset-2 hover:underline"
    >
      {doc === "business" ? "Terms of Service" : title}
    </a>
  );
}

const LABELS = {
  terms: (
    <>
      I am 18 or older and agree to the <DocLink doc="terms" /> and <DocLink doc="guidelines" />.
    </>
  ),
  waiver: (
    <>
      I have read the <DocLink doc="waiver" /> and voluntarily assume the risks of training.
    </>
  ),
  business: (
    <>
      I agree that my business is responsible for its listings, deals, and prizes, as described in the{" "}
      <DocLink doc="business" />.
    </>
  ),
};

// Unchecked by default; the user ticks each one themselves. `checked` is a { [groupKey]: bool }
// map. Pass `only` to show a subset of groups (the re-accept screen shows just the changed ones).
export default function AgreementCheckboxes({ isBusiness, checked, onChange, only }) {
  const groups = groupsFor(isBusiness).filter((g) => !only || only.includes(g.key));
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <label
          key={g.key}
          className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-subtle bg-surface p-3.5 text-sm leading-snug text-foreground-secondary"
        >
          <input
            type="checkbox"
            checked={Boolean(checked[g.key])}
            onChange={(e) => onChange({ ...checked, [g.key]: e.target.checked })}
            className="mt-0.5 h-4 w-4 shrink-0 accent-rival-red"
          />
          <span>{LABELS[g.key]}</span>
        </label>
      ))}
    </div>
  );
}

export function allChecked(checked, isBusiness, only) {
  return groupsFor(isBusiness)
    .filter((g) => !only || only.includes(g.key))
    .every((g) => checked[g.key]);
}
