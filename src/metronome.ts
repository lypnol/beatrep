import { useEffect, useRef } from "react";
import {
  getMetronomeTime,
  isMetronomePlaying,
  startMetronome,
  stopMetronome,
} from "./sounds";

export type BeatInfo = {
  globalBeat: number;
  barBeat: number;
};

type Options = {
  bpm: number;
  running: boolean;
  restartKey: number;
  onBeat: (info: BeatInfo) => void;
};

export function useMetronome({ bpm, running, restartKey, onBeat }: Options) {
  const onBeatRef = useRef(onBeat);
  onBeatRef.current = onBeat;

  useEffect(() => {
    if (!running) return;

    const beatMs = 60000 / bpm;
    let lastBeat = -1;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    startMetronome();

    const poll = () => {
      if (cancelled) return;
      if (!isMetronomePlaying()) {
        timeoutId = setTimeout(poll, 12);
        return;
      }
      const t = getMetronomeTime();
      const beat = Math.floor(t / beatMs);
      while (lastBeat < beat) {
        lastBeat++;
        onBeatRef.current({
          globalBeat: lastBeat,
          barBeat: lastBeat % 4,
        });
      }
      timeoutId = setTimeout(poll, 12);
    };

    poll();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      stopMetronome();
    };
  }, [bpm, running, restartKey]);
}
