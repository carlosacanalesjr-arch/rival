import TrainingFlow from "@/app/components/TrainingFlow";
import ComingSoonScreen from "@/app/components/ComingSoonScreen";
import { getProgram, isComingSoon } from "@/app/lib/programsData";

// `?started=1` marks arriving right after START PROGRAM (ProgramDetail.js), which can show the
// "compete while you train" challenge suggestion.
export default async function TrainPage({ params, searchParams }) {
  const { id } = await params;
  const { started } = await searchParams;
  const program = getProgram(id);
  if (isComingSoon(program)) {
    return <ComingSoonScreen title={program.title} category={program.category} />;
  }
  return <TrainingFlow id={id} justStarted={started === "1"} />;
}
