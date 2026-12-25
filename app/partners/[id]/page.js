import PartnerProfileScreen from "@/app/components/business/PartnerProfileScreen";

export const metadata = { title: "Kairos partner" };

export default async function PartnerProfilePage({ params }) {
  const { id } = await params;
  return <PartnerProfileScreen id={id} />;
}
