import LegalPage, { Clauses } from "@/app/components/legal/LegalPage";

export const metadata = { title: "Liability Waiver · Kairos" };

// Text from legal-agreements.md, "Assumption of Risk, Release and Liability Waiver". Texas's fair
// notice test needs the release to be conspicuous, so the bold ALL-CAPS passages stay exactly
// as written: don't restyle them. Bump AGREEMENT_VERSIONS.waiver whenever this text changes.
function Conspicuous({ children }) {
  return <strong className="font-extrabold text-foreground">{children}</strong>;
}

const CLAUSES = [
  {
    title: "Voluntary participation.",
    body: "I am choosing to use Kairos and to take part in its workouts, programs, challenges, and events of my own free will. No one has forced or pressured me to participate.",
  },
  {
    title: "Risks of exercise.",
    body: "I understand that physical training carries real risks. These include muscle strains, sprains, broken bones, joint and back injuries, heat illness, dehydration, heart attack, stroke, and in rare cases death. Running outdoors, at parks, or on roads adds risks such as traffic, falls, weather, and other people.",
  },
  {
    title: "My health.",
    body: "I confirm I am physically able to exercise. I will consult a doctor before starting, and I will stop immediately and seek medical help if I feel pain, dizziness, chest discomfort, or shortness of breath. I am responsible for choosing a level that fits my ability and for using proper form and equipment.",
  },
  {
    title: "Workouts done on my own.",
    body: "I understand Kairos coaches are not present when I train. I do workouts at my own pace, at locations I choose, and at my own risk.",
  },
  {
    title: "Assumption of risk.",
    body: (
      <Conspicuous>
        I KNOWINGLY ASSUME ALL RISKS OF INJURY, ILLNESS, DEATH, AND PROPERTY DAMAGE FROM USING KAIROS, WHETHER KNOWN OR
        UNKNOWN.
      </Conspicuous>
    ),
  },
  {
    title: "Release.",
    body: (
      <Conspicuous>
        I RELEASE, WAIVE, AND DISCHARGE [COMPANY LEGAL NAME], ITS OWNERS, COACHES, EMPLOYEES, CONTRACTORS, AND PARTNERS
        FROM ANY AND ALL CLAIMS FOR INJURY, ILLNESS, DEATH, OR PROPERTY DAMAGE ARISING FROM MY USE OF KAIROS, INCLUDING
        CLAIMS CAUSED IN WHOLE OR IN PART BY THEIR OWN NEGLIGENCE.
      </Conspicuous>
    ),
  },
  {
    title: "Indemnity.",
    body: (
      <Conspicuous>
        I AGREE TO DEFEND AND REIMBURSE KAIROS FOR ANY CLAIM, LOSS, OR LEGAL COST CAUSED BY MY OWN ACTIONS, MY CONTENT, OR
        MY BREAKING OF THESE TERMS, EVEN IF KAIROS&apos;S NEGLIGENCE IS ALLEGED.
      </Conspicuous>
    ),
  },
  {
    title: "Limits of this release.",
    body: "This release does not cover gross negligence or intentional misconduct where Texas law does not allow such claims to be waived. If any part of this section is found unenforceable, the rest still applies.",
  },
  {
    title: "Events and partner gyms.",
    body: "Races, competitions, and gyms listed on Kairos are run by third parties. Their own waivers and rules apply, and Kairos is not responsible for their premises or events.",
  },
  {
    title: "Acknowledgment.",
    body: (
      <Conspicuous>I HAVE READ THIS WAIVER, I UNDERSTAND IT, AND I AM GIVING UP SUBSTANTIAL RIGHTS BY ACCEPTING IT.</Conspicuous>
    ),
  },
];

export default function WaiverPage() {
  return (
    <LegalPage doc="waiver">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">
        Assumption of Risk, Release and Liability Waiver
      </p>
      <p className="rounded-xl border border-rival-red/40 bg-rival-red/10 p-4">
        <Conspicuous>
          PLEASE READ CAREFULLY. THIS SECTION GIVES UP LEGAL RIGHTS, INCLUDING YOUR RIGHT TO SUE KAIROS FOR ITS OWN
          NEGLIGENCE.
        </Conspicuous>
      </p>
      <Clauses items={CLAUSES} />
    </LegalPage>
  );
}
