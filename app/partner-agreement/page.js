import LegalPage, { Heading } from "@/app/components/legal/LegalPage";

export const metadata = { title: "Business & Sponsor Agreement · Kairos" };

// PLACEHOLDER TEXT: replace with the final agreement before launch. Bump
// AGREEMENT_VERSIONS.sponsor (app/lib/legal/agreements.js) whenever this text changes: partners
// then accept the new version in their partner area before they can submit anything.
export default function PartnerAgreementPage() {
  return (
    <LegalPage doc="sponsor">
      <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
        Placeholder: this agreement is a draft and will be replaced with the final text.
      </p>
      <p>
        This Business &amp; Sponsor Agreement is between Kairos and the business applying to be a Kairos partner (an
        Event Host, an Advertiser, or both). It applies in addition to the Kairos Terms of Service.
      </p>
      <Heading id="listings">1. Your listings</Heading>
      <p>
        You are responsible for the events, ads, deals and profile you submit: that they are accurate, lawful, safe and yours
        to publish. Kairos reviews every submission and may approve, reject, edit the display of, or remove it at any time.
      </p>
      <Heading id="events">2. Events you host</Heading>
      <p>
        Kairos is not the organizer of your events. You handle registration, payment, refunds, safety, insurance, permits and
        everything that happens at the event.
      </p>
      <Heading id="ads">3. Ads and deals</Heading>
      <p>
        Ads and deals must be honest, must honor the offer shown, and must follow the Community Guidelines. No selling of
        products through Kairos.
      </p>
      <Heading id="term">4. Term and fees</Heading>
      <p>
        Partner features run until the end date Kairos sets for each one. Fees, if any, are agreed separately with Kairos.
        When a feature ends, you lose access to it and your ads and deals stop showing.
      </p>
      <Heading id="data">5. Members&apos; information</Heading>
      <p>Kairos shares only summary numbers (such as views and shares) with partners, never members&apos; personal information.</p>
      <Heading id="changes">6. Changes</Heading>
      <p>Kairos may update this agreement. You&apos;ll be asked to accept a new version before you can keep submitting.</p>
    </LegalPage>
  );
}
