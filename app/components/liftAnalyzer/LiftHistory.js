"use client";

import { useEffect, useState } from "react";
import LiftResults from "@/app/components/liftAnalyzer/LiftResults";
import { liftTypeLabel } from "@/app/lib/liftAnalyzer/liftConfig";
import { deleteLift, getLift, listLifts, liftVideoUrl, saveLiftTips } from "@/app/lib/liftAnalyzer/liftStore";

// My lifts: the member's saved lifts, newest first; tap one to see it again.

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function LiftDetail({ id, onBack, onDeleted }) {
  const [lift, setLift] = useState(undefined);
  const [videoUrl, setVideoUrl] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let live = true;
    getLift(id).then(async (l) => {
      if (!live) return;
      setLift(l);
      if (l?.videoPath) {
        const url = await liftVideoUrl(l.videoPath);
        if (live) setVideoUrl(url);
      }
    });
    return () => {
      live = false;
    };
  }, [id]);

  const back = (
    <button onClick={onBack} className="mb-3 text-sm font-semibold text-muted">
      ← My lifts
    </button>
  );
  if (lift === undefined) return <>{back}<p className="text-sm text-muted-2">Loading…</p></>;
  if (!lift || !lift.metrics) return <>{back}<p className="text-sm text-muted-2">This lift isn&apos;t available.</p></>;

  const remove = async () => {
    setDeleting(true);
    const ok = await deleteLift(lift);
    setDeleting(false);
    if (ok) onDeleted();
  };

  return (
    <>
      {back}
      <p className="mb-2 text-lg font-extrabold text-foreground">
        {liftTypeLabel(lift.liftType)} <span className="text-sm font-normal text-muted-2">· {formatDate(lift.createdAt)}</span>
      </p>
      <LiftResults
        videoSrc={videoUrl}
        result={lift.metrics}
        overlay={lift.overlay}
        tips={lift.aiTips}
        onTips={(tips) => saveLiftTips(lift.id, tips)}
      >
        {confirming ? (
          <div className="flex gap-2">
            <button
              onClick={remove}
              disabled={deleting}
              className="flex-1 rounded-full bg-rival-red py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Delete this lift"}
            </button>
            <button onClick={() => setConfirming(false)} className="flex-1 rounded-full border border-border-strong py-3 text-sm font-bold text-foreground">
              Keep it
            </button>
          </div>
        ) : (
          <button onClick={() => setConfirming(true)} className="w-full rounded-full border border-border-strong py-3 text-sm font-bold text-foreground">
            Delete lift
          </button>
        )}
      </LiftResults>
    </>
  );
}

export default function LiftHistory({ refreshKey }) {
  const [state, setState] = useState(null); // { status, lifts }
  const [openId, setOpenId] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    listLifts().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [refreshKey, reload]);

  if (openId)
    return (
      <LiftDetail
        id={openId}
        onBack={() => setOpenId(null)}
        onDeleted={() => {
          setOpenId(null);
          setReload((n) => n + 1);
        }}
      />
    );

  if (!state) return <p className="pt-6 text-center text-sm text-muted-2">Loading…</p>;
  if (state.status === "unavailable") return <p className="pt-6 text-center text-sm text-muted-2">Saving lifts isn&apos;t available yet.</p>;
  if (state.status === "error") return <p className="pt-6 text-center text-sm text-muted-2">Couldn&apos;t load your lifts. Try again later.</p>;
  if (state.lifts.length === 0)
    return (
      <div className="pt-6 text-center">
        <p className="text-sm font-bold text-foreground">No saved lifts yet</p>
        <p className="mt-1 text-xs text-muted-2">Analyze a lift and tap &quot;Save to my lifts&quot; to keep it here.</p>
      </div>
    );

  return (
    <ul className="space-y-2">
      {state.lifts.map((lift) => (
        <li key={lift.id}>
          <button
            onClick={() => setOpenId(lift.id)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface p-3 text-left hover:border-border-strong"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{liftTypeLabel(lift.liftType)}</p>
              <p className="text-[11px] text-muted-2">
                {formatDate(lift.createdAt)}
                {lift.videoPath ? "" : " · numbers only"}
                {lift.aiTips?.length ? " · coaching tips" : ""}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-extrabold text-foreground">
                {lift.metrics?.peakSpeedMs == null ? "—" : `${Number(lift.metrics.peakSpeedMs).toFixed(2)} m/s`}
              </p>
              <p className="text-[11px] text-muted-2">peak speed</p>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
