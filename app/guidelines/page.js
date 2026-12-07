import LegalPage, { Heading } from "@/app/components/legal/LegalPage";

export const metadata = { title: "Community Guidelines · Kairos" };

// Text from legal-agreements.md, "Community Guidelines and Content Rules". Bump
// AGREEMENT_VERSIONS.guidelines whenever it changes.
const NOT_ALLOWED = [
  "Nudity, sexual content, or sexually suggestive content",
  "Harassment, bullying, threats, or body-shaming",
  "Hate speech or attacks based on race, religion, gender, sexual orientation, disability, or national origin",
  "Violence, self-harm content, or dangerous challenges that could get someone hurt",
  "Illegal activity, including selling drugs or steroids",
  "Spam, scams, fake accounts, or impersonating another person or business",
  "Sharing someone's private information, such as their address or phone number",
  "Posting photos or videos of people who did not agree to be filmed",
  "Music, videos, or images you don't own or have permission to use",
  "Fake or edited challenge results",
];

const ENFORCEMENT = [
  ["1. Content removal + warning", "First minor violation", "The post is removed and you get an in-app warning"],
  ["2. Temporary suspension", "Repeat violations", "Posting is locked for 7 days"],
  ["3. Permanent ban", "Continued violations, or any severe one", "Account closed; paid subscriptions end with no refund"],
  [
    "Immediate ban",
    "Sexual content involving minors, credible threats, illegal sales, fraud",
    "Account closed right away; we report to authorities when the law requires",
  ],
];

function Para({ title, children }) {
  return (
    <p>
      <strong className="font-bold text-foreground">{title}</strong> {children}
    </p>
  );
}

export default function GuidelinesPage() {
  return (
    <LegalPage doc="guidelines">
      <p>
        Kairos is a place to train, compete, and support each other. These rules cover everything you post, including
        Stories, photos, videos, challenge proof, comments, and profiles.
      </p>

      <Heading>Not allowed:</Heading>
      <ul className="space-y-2">
        {NOT_ALLOWED.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span className="text-rival-red">•</span>
            {item}
          </li>
        ))}
      </ul>

      <Para title="Your content.">
        You own what you post. By posting, you give Kairos a non-exclusive, royalty-free, worldwide license to host,
        display, and share it within the app and in Kairos promotion. You confirm you have the rights to everything you
        post. Stories are removed from view after 24 hours.
      </Para>
      <Para title="Tagging.">
        Only tag people and places that are real and relevant. Anyone tagged can remove the tag. Blocked users cannot tag
        you.
      </Para>
      <Para title="Copyright complaints.">
        Copyright owners can send takedown notices to our designated agent at [copyright email]. We remove infringing
        content and close accounts of repeat infringers. [Register a DMCA agent with the U.S. Copyright Office before
        launch.]
      </Para>
      <Para title="Reporting.">
        Every post, Story, and profile has a Report option. We review reports and aim to act within 24 hours.
      </Para>

      <Heading id="enforcement">Enforcement</Heading>
      <p>
        We decide the step based on how serious the violation is. Severe violations can skip straight to a permanent ban.
      </p>
      <div className="overflow-x-auto rounded-xl border border-border-subtle">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-muted-2">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Step</th>
              <th className="px-3 py-2.5 font-semibold">When it applies</th>
              <th className="px-3 py-2.5 font-semibold">What happens</th>
            </tr>
          </thead>
          <tbody>
            {ENFORCEMENT.map(([step, when, what]) => (
              <tr key={step} className="border-t border-border-subtle align-top">
                <td className="px-3 py-2.5 font-semibold text-foreground">{step}</td>
                <td className="px-3 py-2.5">{when}</td>
                <td className="px-3 py-2.5">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>You can appeal a suspension or ban by emailing [support email] within 30 days.</p>
    </LegalPage>
  );
}
