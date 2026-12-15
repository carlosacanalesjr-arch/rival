import ProgramDetail from "@/app/components/ProgramDetail";
import ProgramLockGate from "@/app/components/access/ProgramLockGate";
import { getProgram, isComingSoon } from "@/app/lib/programsData";

export default async function ProgramPage({ params }) {
  const { id } = await params;
  const program = getProgram(id);
  // Coming Soon, unless unlocked with a program access code.
  if (isComingSoon(program)) {
    return (
      <ProgramLockGate title={program.title} category={program.category}>
        <ProgramDetail id={id} />
      </ProgramLockGate>
    );
  }
  return <ProgramDetail id={id} />;
}
