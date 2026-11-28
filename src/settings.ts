import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import type { Mode } from "./engine";
import type { Level } from "./rhythm";

export type Guides = "full" | "cursor" | "off";
export type SessionLength = "short" | "medium" | "long";

export type Settings = {
  mode: Mode;
  bpm: number;
  beatsPerBar: 2 | 3 | 4;
  level: Level;
  phraseBars: 1 | 2;
  length: SessionLength;
  guides: Guides;
  /** Subtracted from every tap (audio + touch latency), from calibration. */
  tapOffsetMs: number;
};

export const DEFAULT_SETTINGS: Settings = {
  mode: "practice",
  bpm: 80,
  beatsPerBar: 4,
  level: 2,
  phraseBars: 1,
  length: "medium",
  guides: "full",
  tapOffsetMs: 0,
};

export const BPM_MIN = 40;
export const BPM_MAX = 160;

export const MODE_INFO: Record<Mode, { title: string; blurb: string }> = {
  practice: { title: "Practice", blurb: "Repeat a phrase until you nail it (85%+), then get a new one." },
  sightread: { title: "Sight-read", blurb: "A new phrase every time, one try each. Ends with a summary." },
  flow: { title: "Flow", blurb: "Bars stream without stopping. Read ahead while you play." },
};

/** sightread: phrases, flow: bars. */
export const LENGTHS: Record<Exclude<Mode, "practice">, Record<SessionLength, number>> = {
  sightread: { short: 5, medium: 10, long: 20 },
  flow: { short: 8, medium: 16, long: 32 },
};

export const GUIDE_INFO: Record<Guides, string> = {
  full: "Playhead, beat ticks and your taps while you play",
  cursor: "Playhead only",
  off: "No help while playing — like reading real music",
};

const KEY = "beatrep.settings.v1";

function sanitize(raw: unknown): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(typeof raw === "object" && raw ? raw : {}) } as Settings;
  s.bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(s.bpm / 5) * 5 || DEFAULT_SETTINGS.bpm));
  if (![2, 3, 4].includes(s.beatsPerBar)) s.beatsPerBar = DEFAULT_SETTINGS.beatsPerBar;
  if (![1, 2, 3, 4, 5].includes(s.level)) s.level = DEFAULT_SETTINGS.level;
  if (![1, 2].includes(s.phraseBars)) s.phraseBars = DEFAULT_SETTINGS.phraseBars;
  if (!["practice", "sightread", "flow"].includes(s.mode)) s.mode = DEFAULT_SETTINGS.mode;
  if (!["short", "medium", "long"].includes(s.length)) s.length = DEFAULT_SETTINGS.length;
  if (!["full", "cursor", "off"].includes(s.guides)) s.guides = DEFAULT_SETTINGS.guides;
  s.tapOffsetMs = Number.isFinite(s.tapOffsetMs) ? Math.max(-150, Math.min(400, s.tapOffsetMs)) : 0;
  return s;
}

/** Settings persisted on the device. `loaded` is false until storage was read. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((json) => json && setSettings(sanitize(JSON.parse(json))))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = sanitize({ ...prev, ...patch });
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  return { settings, update, loaded };
}

export function settingsSummary(s: Settings): string {
  const parts = [`${s.bpm} BPM`, `${s.beatsPerBar}/4`, `Level ${s.level}`];
  if (s.mode !== "flow") parts.push(s.phraseBars === 2 ? "2 bars" : "1 bar");
  if (s.tapOffsetMs) parts.push(`offset ${s.tapOffsetMs}ms`);
  return parts.join(" · ");
}
