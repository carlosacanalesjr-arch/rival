import AboutKairosScreen from "@/app/components/AboutKairosScreen";
import { KAIROS_COPY } from "@/app/lib/kairosCopy";

export const metadata = { title: `${KAIROS_COPY.about.title} · Kairos` };

export default function AboutPage() {
  return <AboutKairosScreen />;
}
