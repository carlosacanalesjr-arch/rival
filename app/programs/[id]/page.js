import ProgramDetail from "@/app/components/ProgramDetail";
import ComingSoonScreen from "@/app/components/ComingSoonScreen";
import { getProgram, isComingSoon } from "@/app/lib/programsData";

export default async function ProgramPage({ params }) {
  const { id } = await params;
  const program = getProgram(id);
  if (isComingSoon(program)) {
    return <ComingSoonScreen title={program.title} category={program.category} />;
  }
  return <ProgramDetail id={id} />;
}
