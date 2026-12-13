"use client";

import { useSyncExternalStore } from "react";
import { currentSplashLine } from "@/app/lib/kairosIntro";

const subscribe = () => () => {};
// The server can't see localStorage, so it renders no line; the browser fills it in on hydration.
const serverLine = () => null;

// The loading screen: the logo and one short line under it (KAIROS_COPY.splashLines, a different
// one each app load).
export default function SplashScreen() {
  const line = useSyncExternalStore(subscribe, currentSplashLine, serverLine);
  return (
    <div className="flex min-h-screen flex-1 flex-col items-center justify-center bg-background px-6" role="status" aria-label="Loading">
      <h1 className="text-4xl font-extrabold tracking-tight text-foreground">
        KAIROS<span className="text-rival-red">.</span>
      </h1>
      <p className={`mt-3 min-h-5 text-center text-sm text-muted transition-opacity duration-500 ${line ? "opacity-100" : "opacity-0"}`}>
        {line}
      </p>
    </div>
  );
}
