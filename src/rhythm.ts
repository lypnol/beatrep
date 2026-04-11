// Rhythm pattern generator + tap matching.
// Internal resolution: 24 ticks per beat, 96 ticks per 4/4 bar.

export const TICKS_PER_BEAT = 24;
export const BAR_TICKS = TICKS_PER_BEAT * 4;

export type ElementKind =
  | "whole"
  | "half"
  | "dotted-quarter"
  | "quarter"
  | "dotted-eighth"
  | "eighth"
  | "sixteenth"
  | "triplet-eighth"
  | "sextuplet";

export type Element = {
  kind: ElementKind;
  ticks: number;
  startTick: number;
  isRest: boolean;
  // When an element is part of a tuplet group, groupId marks consecutive
  // elements that should be bracketed together in notation.
  groupId?: number;
  groupKind?: "triplet" | "sextuplet";
};

export type Pattern = { elements: Element[] };

const REST_PROB = 0.3;

function rand() {
  return Math.random();
}

function pick<T>(choices: Array<[T, number]>): T {
  const total = choices.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of choices) {
    r -= w;
    if (r <= 0) return v;
  }
  return choices[choices.length - 1][0];
}

type BeatSubPattern = Array<{ kind: ElementKind; ticks: number; group?: "triplet" | "sextuplet" }>;

const BEAT_SUB_PATTERNS: Array<[BeatSubPattern, number]> = [
  [[{ kind: "quarter", ticks: 24 }], 4],
  [
    [
      { kind: "eighth", ticks: 12 },
      { kind: "eighth", ticks: 12 },
    ],
    4,
  ],
  [
    [
      { kind: "sixteenth", ticks: 6 },
      { kind: "sixteenth", ticks: 6 },
      { kind: "sixteenth", ticks: 6 },
      { kind: "sixteenth", ticks: 6 },
    ],
    2,
  ],
  [
    [
      { kind: "dotted-eighth", ticks: 18 },
      { kind: "sixteenth", ticks: 6 },
    ],
    2,
  ],
  [
    [
      { kind: "triplet-eighth", ticks: 8, group: "triplet" },
      { kind: "triplet-eighth", ticks: 8, group: "triplet" },
      { kind: "triplet-eighth", ticks: 8, group: "triplet" },
    ],
    2,
  ],
  [
    [
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
      { kind: "sextuplet", ticks: 4, group: "sextuplet" },
    ],
    1,
  ],
];

function tryGeneratePattern(): Pattern {
  const elements: Element[] = [];
  let tick = 0;
  let groupCounter = 0;

  while (tick < BAR_TICKS) {
    const remaining = BAR_TICKS - tick;

    // Occasionally emit a spanning note.
    if (remaining === BAR_TICKS && rand() < 0.05) {
      elements.push({
        kind: "whole",
        ticks: 96,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 96;
      continue;
    }
    if (remaining >= 48 && tick % 24 === 0 && rand() < 0.15) {
      elements.push({
        kind: "half",
        ticks: 48,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 48;
      continue;
    }
    if (remaining >= 36 && tick % 24 === 0 && rand() < 0.1) {
      elements.push({
        kind: "dotted-quarter",
        ticks: 36,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 36;
      continue;
    }

    // Fill one beat with a sub-pattern.
    const sub = pick(BEAT_SUB_PATTERNS);
    const needsGroup = sub.some((e) => e.group);
    const gid = needsGroup ? ++groupCounter : undefined;
    for (const e of sub) {
      elements.push({
        kind: e.kind,
        ticks: e.ticks,
        startTick: tick,
        isRest: rand() < REST_PROB,
        groupId: e.group ? gid : undefined,
        groupKind: e.group,
      });
      tick += e.ticks;
    }
  }

  return { elements };
}

export function generatePattern(): Pattern {
  // Try up to 10 times to get a pattern with at least 2 notes.
  for (let i = 0; i < 10; i++) {
    const p = tryGeneratePattern();
    const noteCount = p.elements.filter((e) => !e.isRest).length;
    if (noteCount >= 2) return p;
  }
  return tryGeneratePattern();
}

// Convert a pattern to expected onset times (ms from bar start) for non-rest
// elements, at the given beat duration.
export function expectedOnsetsMs(pattern: Pattern, beatMs: number): number[] {
  const out: number[] = [];
  for (const e of pattern.elements) {
    if (e.isRest) continue;
    out.push((e.startTick / TICKS_PER_BEAT) * beatMs);
  }
  return out;
}

export type MatchResult = {
  score: number; // 0-100
  matched: number;
  expected: number;
  extraTaps: number;
  avgErrorMs: number;
};

const TAP_WINDOW_MS = 180;

export function matchTaps(expected: number[], taps: number[]): MatchResult {
  if (expected.length === 0) {
    return { score: 100, matched: 0, expected: 0, extraTaps: taps.length, avgErrorMs: 0 };
  }

  const usedTap = new Array(taps.length).fill(false);
  let matched = 0;
  let totalError = 0;

  for (const e of expected) {
    let bestIdx = -1;
    let bestErr = Infinity;
    for (let i = 0; i < taps.length; i++) {
      if (usedTap[i]) continue;
      const err = Math.abs(taps[i] - e);
      if (err < bestErr && err <= TAP_WINDOW_MS) {
        bestErr = err;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      usedTap[bestIdx] = true;
      matched++;
      totalError += bestErr;
    }
  }

  const hitRate = matched / expected.length;
  const avgErr = matched > 0 ? totalError / matched : TAP_WINDOW_MS;
  const timingFactor = 1 - 0.5 * (avgErr / TAP_WINDOW_MS);
  const extra = Math.max(0, taps.length - expected.length);
  const extraPenalty = extra * 8;
  const raw = 100 * hitRate * timingFactor - extraPenalty;
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  return {
    score,
    matched,
    expected: expected.length,
    extraTaps: extra,
    avgErrorMs: Math.round(avgErr),
  };
}
