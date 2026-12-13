import { Suspense } from "react";
import KairosIntroScreen from "@/app/components/KairosIntroScreen";

export const metadata = { title: "Kairos" };

export default function MeaningPage() {
  return (
    <Suspense fallback={null}>
      <KairosIntroScreen />
    </Suspense>
  );
}
