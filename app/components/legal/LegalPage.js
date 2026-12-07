import Link from "next/link";
import AuthHeader from "@/app/components/AuthHeader";
import { AGREEMENT_VERSIONS, DOCUMENT_INFO } from "@/app/lib/legal/agreements";

const NAV = ["terms", "waiver", "guidelines"];

// Shared shell for /terms, /waiver and /guidelines. Readable signed out, and AgreementGate
// leaves these paths open so a user can read them before accepting.
export default function LegalPage({ doc, children }) {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <AuthHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 pb-16">
        <h2 className="text-2xl font-extrabold text-foreground">{DOCUMENT_INFO[doc].title}</h2>
        <p className="mt-1 text-xs text-muted-2">Version {AGREEMENT_VERSIONS[doc]}</p>
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-foreground-secondary">{children}</div>
        <nav className="mt-10 flex flex-wrap gap-x-5 gap-y-2 border-t border-border-subtle pt-5 text-sm">
          {NAV.filter((d) => d !== doc).map((d) => (
            <Link key={d} href={DOCUMENT_INFO[d].href} className="font-semibold text-rival-red hover:underline">
              {DOCUMENT_INFO[d].title}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}

export function Heading({ id, children }) {
  return (
    <h3 id={id} className="scroll-mt-6 pt-2 text-base font-bold text-foreground">
      {children}
    </h3>
  );
}

// Numbered clauses with a bold lead-in, matching the source document's "1. **Title.** text".
export function Clauses({ items }) {
  return (
    <ol className="space-y-3">
      {items.map(({ id, title, body }, i) => (
        <li key={title} id={id} className="flex scroll-mt-6 gap-2.5">
          <span className="shrink-0 font-semibold text-foreground">{i + 1}.</span>
          <span>
            <strong className="font-bold text-foreground">{title}</strong> {body}
          </span>
        </li>
      ))}
    </ol>
  );
}
