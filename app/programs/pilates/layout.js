import { PilatesAccessProvider } from "@/app/lib/pilates/PilatesAccessContext";
import PilatesGate from "@/app/components/pilates/PilatesGate";

// Every Pilates page shares one access check: Coming Soon for members until launch, then the
// trial offer / paywall / classes depending on their trial and subscription.
export default function PilatesLayout({ children }) {
  return (
    <PilatesAccessProvider>
      <PilatesGate>{children}</PilatesGate>
    </PilatesAccessProvider>
  );
}
