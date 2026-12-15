"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useAccess } from "@/app/lib/AccessContext";
import { isOpenPath } from "@/app/components/legal/AgreementGate";
import SplashScreen from "@/app/components/SplashScreen";
import InviteCodeScreen from "@/app/components/access/InviteCodeScreen";

// Invite-only: a signed-in account that hasn't joined with a code (someone who signed up with
// Google or Apple, which can't carry a code) sees "Enter your invite code" instead of the app.
// Email signups already used their code on the signup form. Accounts from before invite-only,
// the admin, and everyone while the migration hasn't been run go straight through.
export default function AccessGate({ children }) {
  const { user } = useAuth();
  const { loaded, hasAccess } = useAccess();
  const pathname = usePathname();

  if (!user || isOpenPath(pathname)) return children;
  if (!loaded) return <SplashScreen />;
  if (!hasAccess) return <InviteCodeScreen />;
  return children;
}
