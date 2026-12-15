import AthleteSignupScreen from "@/app/components/AthleteSignupScreen";

// ?code= fills in the invite code (the link members share from their Profile).
export default async function AthleteSignupPage({ searchParams }) {
  const { code } = await searchParams;
  return <AthleteSignupScreen initialCode={typeof code === "string" ? code.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 32) : ""} />;
}
