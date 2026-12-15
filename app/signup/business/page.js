import BusinessSignupScreen from "@/app/components/BusinessSignupScreen";

// ?code= fills in the invite code (the link members share from their Profile).
export default async function BusinessSignupPage({ searchParams }) {
  const { code } = await searchParams;
  return <BusinessSignupScreen initialCode={typeof code === "string" ? code.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 32) : ""} />;
}
