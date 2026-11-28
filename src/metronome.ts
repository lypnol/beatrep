import { useEffect, useRef } from "react";
import {
  getMetronomeTime,
  isMetronomePlaying,
  startMetronome,
  stopMetronome,
} from "./sounds";

export type BeatInfo = {
  globalBeat: number;
};

type Options = {
  beatMs: number;
  running: boolean;
  onBeat: (info: BeatInfo) => void;
};

// Polls the audio clock and reports every beat boundary it crosses, in order.
export function useMetronome({ beatMs, running, onBeat }: Options) {
  const onBeatRef = useRef(onBeat);
  onBeatRef.current = onBeat;

  useEffect(() => {
    if (!running) return;

    let lastBeat = -1;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    startMetronome();

    const poll = () => {
      if (cancelled) return;
      if (isMetronomePlaying()) {
        const beat = Math.floor(getMetronomeTime() / beatMs);
        while (lastBeat < beat) {
          lastBeat++;
          onBeatRef.current({ globalBeat: lastBeat });
        }
      }
      timeoutId = setTimeout(poll, 8);
    };

    poll();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      stopMetronome();
    };
  }, [beatMs, running]);
}
