import { Suspense } from "react";
import WelcomeScreen from "@/app/components/WelcomeScreen";

export const metadata = { title: "Welcome · Kairos" };

export default function WelcomePage() {
  return (
    <Suspense fallback={null}>
      <WelcomeScreen />
    </Suspense>
  );
}
