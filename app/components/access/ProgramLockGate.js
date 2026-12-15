"use client";

import ComingSoonScreen from "@/app/components/ComingSoonScreen";
import { useAccess } from "@/app/lib/AccessContext";

// A Coming Soon program's pages: the Coming Soon screen, unless the member unlocked the program's
// category with a program access code (Admin > Codes) that hasn't run out.
export default function ProgramLockGate({ category, title, children }) {
  const { loaded, hasProgramCode } = useAccess();
  if (!loaded) return <div className="min-h-screen bg-background" />;
  if (!hasProgramCode(category)) return <ComingSoonScreen title={title} category={category} />;
  return children;
}
