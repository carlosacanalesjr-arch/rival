// Copies the pose engine's WebAssembly files (from the @mediapipe/tasks-vision package) into
// public/mediapipe/wasm, so the lift analyzer loads them from this app rather than a third-party
// CDN. Runs before `next build` and `next dev` (package.json "prebuild" / "predev"). The copies
// are build output, not source: public/mediapipe is in .gitignore.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const from = path.join("node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = path.join("public", "mediapipe", "wasm");

if (!existsSync(from)) {
  console.warn(`[copy-mediapipe-wasm] ${from} not found; the lift analyzer won't load until it's installed.`);
} else {
  mkdirSync(to, { recursive: true });
  // Only the classic (non-module) build is used: FilesetResolver.forVisionTasks(path).
  const files = readdirSync(from).filter((f) => f.startsWith("vision_wasm_internal."));
  for (const f of files) copyFileSync(path.join(from, f), path.join(to, f));
  console.log(`[copy-mediapipe-wasm] copied ${files.join(", ")} to ${to}`);
}
