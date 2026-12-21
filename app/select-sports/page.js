import { Suspense } from "react";
import SelectSportsScreen from "@/app/components/SelectSportsScreen";

export default function SelectSportsPage() {
  return (
    <Suspense fallback={null}>
      <SelectSportsScreen />
    </Suspense>
  );
}
