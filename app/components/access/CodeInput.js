"use client";

import { normalizeCode } from "@/app/lib/accessCodes";

// Text box for a code: upper case, letters and digits only, no autocorrect.
export default function CodeInput({ value, onChange, id, placeholder = "e.g. NEWYEAR27", invalid = false, className = "", onBlur }) {
  return (
    <input
      id={id}
      value={value}
      onChange={(e) => onChange(normalizeCode(e.target.value).slice(0, 32))}
      onBlur={onBlur}
      placeholder={placeholder}
      autoCapitalize="characters"
      autoCorrect="off"
      autoComplete="off"
      spellCheck={false}
      aria-invalid={invalid || undefined}
      className={`min-h-11 w-full rounded-xl border bg-background px-3 font-mono text-base tracking-widest text-foreground placeholder:font-sans placeholder:tracking-normal placeholder:text-muted-3 focus:outline-none ${
        invalid ? "border-rival-red" : "border-border-subtle focus:border-rival-red"
      } ${className}`}
    />
  );
}
