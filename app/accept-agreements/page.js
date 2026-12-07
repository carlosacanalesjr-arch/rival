import { Suspense } from "react";
import AcceptAgreementsScreen from "@/app/components/legal/AcceptAgreementsScreen";

export const metadata = { title: "Accept agreements · Kairos" };

export default function AcceptAgreementsPage() {
  return (
    <Suspense fallback={null}>
      <AcceptAgreementsScreen />
    </Suspense>
  );
}
