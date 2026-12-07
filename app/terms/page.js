import Link from "next/link";
import LegalPage, { Clauses } from "@/app/components/legal/LegalPage";

export const metadata = { title: "Terms of Service · Kairos" };

// Text from legal-agreements.md. Bump AGREEMENT_VERSIONS.terms (app/lib/legal/agreements.js)
// whenever it changes, and AGREEMENT_VERSIONS.business too if section 5 changes.
const CLAUSES = [
  {
    title: "Acceptance.",
    body: "By creating an account or using Kairos, you agree to these Terms, the Liability Waiver, the Community Guidelines, and our Privacy Policy. If you do not agree, do not use Kairos.",
  },
  {
    title: "Eligibility.",
    body: "You must be at least 18 years old to create an account. By signing up, you confirm you are 18 or older and legally able to enter this agreement.",
  },
  {
    title: "Voluntary use.",
    body: "You choose to use Kairos and join any program, challenge, or event freely. No one at Kairos requires, pressures, or forces you to train or participate.",
  },
  {
    title: "Your account.",
    body: "Give accurate information and keep your login private. You are responsible for all activity on your account. Tell us right away at [support email] if you think someone else used it.",
  },
  {
    id: "business-accounts",
    title: "Business accounts.",
    body: "Gyms, brands, and event hosts are responsible for the accuracy of their listings, deals, competitions, and prizes. Kairos is not a party to any deal between a business and an athlete.",
  },
  {
    title: "Subscriptions and payments.",
    body: "Paid programs renew as described at checkout until you cancel. You can cancel anytime; access continues until the end of the paid period. Fees are non-refundable except where the law or the app store's refund policy requires otherwise. We may change prices with at least 30 days' notice.",
  },
  {
    title: "Not medical advice.",
    body: "Programs, workouts, and tools like the cardio converter are general fitness information. They are not medical advice, diagnosis, or treatment. Talk to a doctor before starting any exercise program.",
  },
  {
    title: "Our content.",
    body: "Kairos owns the app, its design, programs, videos, and branding. You may use them for your own personal training only. Do not copy, resell, or share paid program content.",
  },
  {
    title: "Third-party services.",
    body: "Kairos may connect to services like Garmin, Apple Health, payment processors, and map providers. Their own terms apply, and we are not responsible for them.",
  },
  {
    title: "Suspension and termination.",
    body: (
      <>
        We may remove content, suspend, or close any account that breaks these Terms or the Community Guidelines, as
        described in the{" "}
        <Link href="/guidelines#enforcement" className="text-rival-red hover:underline">
          enforcement steps
        </Link>
        . You may delete your account at any time in Settings.
      </>
    ),
  },
  {
    title: "Disclaimer.",
    body: 'Kairos is provided "as is" and "as available." We do not promise any specific fitness result, uninterrupted service, or error-free content.',
  },
  {
    title: "Limitation of liability.",
    body: "To the fullest extent the law allows, Kairos's total liability to you for any claim is limited to the amount you paid us in the 12 months before the claim, or $100, whichever is greater. We are not liable for indirect, incidental, or consequential damages.",
  },
  {
    title: "Disputes.",
    body: "Texas law governs these Terms. Before filing any claim, you agree to contact us at [support email] and try to resolve it informally for 30 days. [Attorney to decide: binding individual arbitration with a class-action waiver, or courts in Webb County, Texas.]",
  },
  {
    title: "Changes.",
    body: "We may update these Terms. For material changes, we will notify you in the app and ask you to accept again before you continue using Kairos.",
  },
  { title: "Contact.", body: "[Company legal name], [address], [support email]." },
];

export default function TermsPage() {
  return (
    <LegalPage doc="terms">
      <p>
        Effective date: [date]. These Terms are a binding agreement between you and [Company legal name] (&quot;Kairos,&quot;
        &quot;we,&quot; &quot;us&quot;), which operates the Kairos app and website.
      </p>
      <Clauses items={CLAUSES} />
    </LegalPage>
  );
}
