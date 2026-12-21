import { Suspense } from "react";
import StartFreeMonthScreen from "@/app/components/StartFreeMonthScreen";

export const metadata = { title: "Start your free month · Kairos" };

export default function StartPage() {
  return (
    <Suspense fallback={null}>
      <StartFreeMonthScreen />
    </Suspense>
  );
}
