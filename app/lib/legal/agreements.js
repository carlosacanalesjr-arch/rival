// The agreements every user accepts (legal-agreements.md, "In-App Acceptance"). Shared by the
// server-rendered /terms, /waiver and /guidelines pages and the client signup / re-accept flows.
//
// To publish a change to a document: edit its page, then bump its version here. Every signed-in
// user whose latest acceptance is for an older version sees the re-accept screen
// (AgreementGate) before they can keep using the app. Versions are stored as-is in
// agreement_acceptances, so never reuse an old version string.
export const AGREEMENT_VERSIONS = {
  terms: "1.0",
  guidelines: "1.0",
  waiver: "1.0",
  // Business accounts only: the business is responsible for its listings, deals, and prizes
  // (Terms of Service, section 5).
  business: "1.0",
  // Kairos partners (Event Host / Advertiser): accepted on the "Become a Kairos partner"
  // application. Not part of signup or the re-accept screen: a partner whose acceptance is for an
  // older version is asked to accept the new one in their partner area before they can submit.
  sponsor: "1.0",
};

export const DOCUMENT_INFO = {
  terms: { title: "Terms of Service", href: "/terms" },
  guidelines: { title: "Community Guidelines", href: "/guidelines" },
  waiver: { title: "Liability Waiver", href: "/waiver" },
  business: { title: "Business account terms", href: "/terms#business-accounts" },
  sponsor: { title: "Business & Sponsor Agreement", href: "/partner-agreement" },
};

// One checkbox per group. Ticking it accepts every document in the group.
export const AGREEMENT_GROUPS = [
  { key: "terms", documents: ["terms", "guidelines"], businessOnly: false },
  { key: "waiver", documents: ["waiver"], businessOnly: false },
  { key: "business", documents: ["business"], businessOnly: true },
];

export function requiredDocuments(isBusiness) {
  return AGREEMENT_GROUPS.filter((g) => isBusiness || !g.businessOnly).flatMap((g) => g.documents);
}

export function groupsFor(isBusiness) {
  return AGREEMENT_GROUPS.filter((g) => isBusiness || !g.businessOnly);
}

// Documents the user still has to accept at their current version, given their rows from
// agreement_acceptances ({ document, version }).
export function missingDocuments(rows, isBusiness) {
  const accepted = new Set((rows || []).map((r) => `${r.document}@${r.version}`));
  return requiredDocuments(isBusiness).filter((doc) => !accepted.has(`${doc}@${AGREEMENT_VERSIONS[doc]}`));
}

// The { document, version } list to record when the given groups' boxes are ticked.
export function acceptancesFor(groupKeys) {
  return AGREEMENT_GROUPS.filter((g) => groupKeys.includes(g.key)).flatMap((g) =>
    g.documents.map((document) => ({ document, version: AGREEMENT_VERSIONS[document] }))
  );
}
