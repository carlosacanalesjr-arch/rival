import AthleteSignupScreen from "@/app/components/AthleteSignupScreen";

// ?code= fills in the invite code (the link members share from their Profile). ?next= is the page
// a signed-out visitor tried to open (proxy.js), opened once they're through signup.
export default async function AthleteSignupPage({ searchParams }) {
  const { code, next } = await searchParams;
  return (
    <AthleteSignupScreen
      initialCode={typeof code === "string" ? code.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 32) : ""}
      next={typeof next === "string" ? next : ""}
    />
  );
}
