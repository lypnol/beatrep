import { useEffect, useRef } from "react";

export type BeatInfo = {
  globalBeat: number; // absolute beat index from scheduler start
  barBeat: number; // 0..3
  atMs: number; // scheduled wall time
};

type Options = {
  bpm: number;
  running: boolean;
  onBeat: (info: BeatInfo) => void;
};

// Drift-corrected setTimeout scheduler. Anchors every beat to an absolute
// start time so long-term drift stays bounded.
export function useMetronome({ bpm, running, onBeat }: Options) {
  const onBeatRef = useRef(onBeat);
  onBeatRef.current = onBeat;

  useEffect(() => {
    if (!running) return;

    const beatMs = 60000 / bpm;
    const start = Date.now();
    let beat = 0;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const atMs = start + beat * beatMs;
      onBeatRef.current({
        globalBeat: beat,
        barBeat: beat % 4,
        atMs,
      });
      beat++;
      const next = start + beat * beatMs;
      const delay = Math.max(0, next - Date.now());
      timeoutId = setTimeout(tick, delay);
    };

    tick();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [bpm, running]);
}
