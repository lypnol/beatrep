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
  onBeat: (info: BeatInfo) => void;
};

// Audio-driven metronome. The native audio player is the actual clock — it
// plays a looping bar-of-clicks WAV without any JS involvement, so audio
// regularity is unaffected by JS thread load. JS polls elapsed time to
// detect beat boundaries and fires the phase callback.
export function useMetronome({ bpm, running, onBeat }: Options) {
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
      // Wait until the native player has actually started before firing
      // any beats — otherwise we'd fire beat 0 before the click is heard.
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
  }, [bpm, running]);
}
