"use client";

import Link from "next/link";
import { useMemo } from "react";
import { usePersonalTest } from "@/app/lib/personalTestClient";
import { SIM_KEYS, bestSim, divisionLabel, formatSimTime } from "@/app/lib/hyroxSims";

// The HYROX category page's "Simulations" section: each sim with the member's best time.
export default function HyroxSimsSection() {
  const { data, error, loading } = usePersonalTest("/api/hyrox-sims");
  const sims = useMemo(() => (data ? SIM_KEYS.map((k) => data.config.sims[k]).filter(Boolean) : []), [data]);
  if (loading) return null;
  if (error || !data) return <p className="mt-10 px-4 text-meta text-muted-2">{error || "Couldn't load the simulations."}</p>;
  if (!sims.length) return null;
  return (
    <section className="mt-10 px-4" aria-labelledby="hyrox-sims" data-testid="hyrox-sims">
      <h2 id="hyrox-sims" className="text-subheading text-foreground">
        Simulations
      </h2>
      <p className="mt-1 text-meta text-muted">Personal: run a full or short race simulation, log your time and splits, and earn the badge.</p>
      <ul className="mt-3 grid gap-2 lg:grid-cols-2">
        {sims.map((sim) => {
          const best = bestSim(data.me.logs, sim.key);
          const done = Boolean(data.me.badges?.[sim.key]);
          return (
            <li key={sim.key}>
              <Link href={`/hyrox-sims/${sim.key}`} className="flex items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-4 hover:border-rival-red/50" data-testid={`sim-${sim.key}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-bold text-foreground">
                    {sim.name}
                    {done ? " 🏅" : ""}
                  </span>
                  <span className="block text-meta text-muted-2">
                    {sim.runs} × {sim.runLabel || "run"} + {sim.stations.length} stations
                  </span>
                </span>
                <span className="text-right text-meta">
                  <span className="block text-muted-2">Best</span>
                  <span className="block font-mono font-semibold text-foreground">{best ? formatSimTime(best.total) : "—"}</span>
                  {best && <span className="block text-[11px] text-muted-2">{divisionLabel(best.division)}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
