import TrainingFlow from "@/app/components/TrainingFlow";
import ProgramLockGate from "@/app/components/access/ProgramLockGate";
import { getProgram, isComingSoon } from "@/app/lib/programsData";

// `?started=1` marks arriving right after START PROGRAM (ProgramDetail.js), which can show the
// "compete while you train" challenge suggestion.
export default async function TrainPage({ params, searchParams }) {
  const { id } = await params;
  const { started } = await searchParams;
  const program = getProgram(id);
  // Coming Soon, unless unlocked with a program access code.
  if (isComingSoon(program)) {
    return (
      <ProgramLockGate title={program.title} category={program.category}>
        <TrainingFlow id={id} justStarted={started === "1"} />
      </ProgramLockGate>
    );
  }
  return <TrainingFlow id={id} justStarted={started === "1"} />;
}
