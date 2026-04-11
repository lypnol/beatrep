import { useEffect, useRef } from "react";
import { playClick } from "./sounds";

export type BeatInfo = {
  globalBeat: number;
  barBeat: number;
};

type Options = {
  bpm: number;
  running: boolean;
  onBeat: (info: BeatInfo) => void;
};

// Drift-corrected scheduler. Plays audio and schedules the next tick FIRST,
// before invoking the phase callback, so expensive React state work in the
// callback can't delay audio timing.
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
      const thisBeat = beat;
      beat++;

      // 1. Schedule next tick immediately — anchored to absolute start time.
      const next = start + beat * beatMs;
      const delay = Math.max(0, next - Date.now());
      timeoutId = setTimeout(tick, delay);

      // 2. Play audio — minimal work, minimal bridge cost.
      playClick(thisBeat % 4 === 0);

      // 3. Phase logic (may trigger re-renders — fine because next tick
      //    is already queued).
      onBeatRef.current({
        globalBeat: thisBeat,
        barBeat: thisBeat % 4,
      });
    };

    tick();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [bpm, running]);
}
