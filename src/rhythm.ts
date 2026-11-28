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

export type GroupKind =
  | "triplet"
  | "sextuplet"
  | "beam-eighth"
  | "beam-sixteenth"
  // dotted eighth + sixteenth: one full beam, plus a partial second beam on
  // the sixteenth.
  | "beam-dotted";

export type Element = {
  kind: ElementKind;
  ticks: number;
  startTick: number;
  isRest: boolean;
  groupId?: number;
  groupKind?: GroupKind;
};

export type Pattern = { elements: Element[] };

const REST_PROB = 0.25;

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

type SubPattern = {
  elements: Array<{ kind: ElementKind; ticks: number }>;
  groupKind?: GroupKind;
};

const BEAT_SUB_PATTERNS: Array<[SubPattern, number]> = [
  [{ elements: [{ kind: "quarter", ticks: 24 }] }, 5],
  [
    {
      elements: [
        { kind: "eighth", ticks: 12 },
        { kind: "eighth", ticks: 12 },
      ],
      groupKind: "beam-eighth",
    },
    5,
  ],
  [
    {
      elements: [
        { kind: "sixteenth", ticks: 6 },
        { kind: "sixteenth", ticks: 6 },
        { kind: "sixteenth", ticks: 6 },
        { kind: "sixteenth", ticks: 6 },
      ],
      groupKind: "beam-sixteenth",
    },
    3,
  ],
  [
    {
      elements: [
        { kind: "dotted-eighth", ticks: 18 },
        { kind: "sixteenth", ticks: 6 },
      ],
      groupKind: "beam-dotted",
    },
    2,
  ],
  [
    {
      elements: [
        { kind: "triplet-eighth", ticks: 8 },
        { kind: "triplet-eighth", ticks: 8 },
        { kind: "triplet-eighth", ticks: 8 },
      ],
      groupKind: "triplet",
    },
    3,
  ],
  [
    {
      elements: [
        { kind: "sextuplet", ticks: 4 },
        { kind: "sextuplet", ticks: 4 },
        { kind: "sextuplet", ticks: 4 },
        { kind: "sextuplet", ticks: 4 },
        { kind: "sextuplet", ticks: 4 },
        { kind: "sextuplet", ticks: 4 },
      ],
      groupKind: "sextuplet",
    },
    1,
  ],
];

function emitSubPattern(
  tick: number,
  elements: Element[],
  sub: SubPattern,
  gidCounter: { v: number },
): number {
  // Rest is decided per-beat: either the whole beat is a rest (emitted as a
  // single quarter rest) or every element in the sub-pattern is a note. This
  // prevents ugly mixed rest/note beamed groups.
  if (rand() < REST_PROB) {
    elements.push({
      kind: "quarter",
      ticks: 24,
      startTick: tick,
      isRest: true,
    });
    return tick + 24;
  }

  const gid = sub.groupKind ? ++gidCounter.v : undefined;
  let t = tick;
  for (const e of sub.elements) {
    elements.push({
      kind: e.kind,
      ticks: e.ticks,
      startTick: t,
      isRest: false,
      groupId: gid,
      groupKind: sub.groupKind,
    });
    t += e.ticks;
  }
  return t;
}

function pushSingle(
  elements: Element[],
  kind: ElementKind,
  ticks: number,
  startTick: number,
): number {
  elements.push({ kind, ticks, startTick, isRest: rand() < REST_PROB });
  return startTick + ticks;
}

// Fills the bar one beat at a time. Every unit emitted here is a whole number
// of beats long and starts on a beat, so the bar always ends exactly at
// BAR_TICKS and beamed/tuplet groups never straddle a beat.
// (Whole notes are not generated: a single tap is not a useful exercise and
// generatePattern() requires at least 2 notes anyway.)
function tryGeneratePattern(): Pattern {
  const elements: Element[] = [];
  const gid = { v: 0 };
  let tick = 0;

  while (tick < BAR_TICKS) {
    const remaining = BAR_TICKS - tick;

    if (remaining >= 48 && rand() < 0.12) {
      tick = pushSingle(elements, "half", 48, tick);
      continue;
    }
    if (remaining >= 48 && rand() < 0.08) {
      // Dotted quarter + eighth (2 beats), so the next unit is on a beat.
      tick = pushSingle(elements, "dotted-quarter", 36, tick);
      tick = pushSingle(elements, "eighth", 12, tick);
      continue;
    }

    const sub = pick(BEAT_SUB_PATTERNS);
    tick = emitSubPattern(tick, elements, sub, gid);
  }

  return { elements };
}

function isValidPattern(p: Pattern): boolean {
  let tick = 0;
  for (const e of p.elements) {
    if (e.startTick !== tick) return false;
    tick += e.ticks;
  }
  if (tick !== BAR_TICKS) return false;
  return p.elements.filter((e) => !e.isRest).length >= 2;
}

export function generatePattern(): Pattern {
  for (let i = 0; i < 50; i++) {
    const p = tryGeneratePattern();
    if (isValidPattern(p)) return p;
  }
  // Practically unreachable; fall back to four quarter notes.
  return {
    elements: [0, 24, 48, 72].map((startTick) => ({
      kind: "quarter" as const,
      ticks: 24,
      startTick,
      isRest: false,
    })),
  };
}

export function expectedOnsetsMs(pattern: Pattern, beatMs: number): number[] {
  const out: number[] = [];
  for (const e of pattern.elements) {
    if (e.isRest) continue;
    out.push((e.startTick / TICKS_PER_BEAT) * beatMs);
  }
  return out;
}

export type MatchResult = {
  score: number;
  matched: number;
  expected: number;
  /** Taps that did not match any note (they cost points). */
  extraTaps: number;
  avgErrorMs: number;
  /** Per expected onset (same order as input): was it hit? */
  noteHit: boolean[];
  /** Per tap (same order as input): did it match a note? */
  tapHit: boolean[];
};

export const TAP_WINDOW_MS = 180;
const EXTRA_TAP_PENALTY = 8;

// Each note accepts taps within TAP_WINDOW_MS, but never past halfway to a
// neighbouring note: in dense passages (sextuplets are 100 ms apart at
// 100 BPM) a fixed ±180 ms window let every tap slide onto the next note, so
// a dropped note plus a stray tap still scored as all hits.
export function noteWindowsMs(expected: number[]): number[] {
  return expected.map((e, i) => {
    let w = TAP_WINDOW_MS;
    if (i > 0) w = Math.min(w, (e - expected[i - 1]) / 2);
    if (i < expected.length - 1) w = Math.min(w, (expected[i + 1] - e) / 2);
    return w;
  });
}

// Optimal order-preserving matching between expected onsets (ascending) and
// taps: maximises the number of matches (each inside its note's window), then
// minimises the total timing error. Unlike a greedy nearest-tap search, an
// early note cannot steal the tap that belongs to the next one.
export function matchTaps(expected: number[], taps: number[]): MatchResult {
  const windows = noteWindowsMs(expected);
  const tapOrder = taps.map((_, i) => i).sort((a, b) => taps[a] - taps[b]);
  const T = tapOrder.map((i) => taps[i]);
  const n = expected.length;
  const m = T.length;

  // dp[i][j] = best [matches, -error] using expected[0..i) and T[0..j).
  type Cell = { k: number; err: number; from: 0 | 1 | 2 };
  const better = (a: Cell, b: Cell) =>
    a.k !== b.k ? a.k > b.k : a.err < b.err;
  const dp: Cell[][] = [];
  for (let i = 0; i <= n; i++) {
    dp.push([]);
    for (let j = 0; j <= m; j++) {
      let best: Cell = { k: 0, err: 0, from: 0 };
      if (i > 0) {
        const c = dp[i - 1][j];
        best = { k: c.k, err: c.err, from: 0 }; // skip note
      }
      if (j > 0) {
        const c = dp[i][j - 1];
        const cand: Cell = { k: c.k, err: c.err, from: 1 }; // skip tap
        if (i === 0 || better(cand, best)) best = cand;
      }
      if (i > 0 && j > 0) {
        const e = Math.abs(T[j - 1] - expected[i - 1]);
        if (e <= windows[i - 1]) {
          const c = dp[i - 1][j - 1];
          const cand: Cell = { k: c.k + 1, err: c.err + e, from: 2 };
          if (better(cand, best)) best = cand;
        }
      }
      dp[i].push(best);
    }
  }

  const noteHit = new Array<boolean>(n).fill(false);
  const tapHit = new Array<boolean>(taps.length).fill(false);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const c = dp[i][j];
    if (i > 0 && j > 0 && c.from === 2) {
      noteHit[i - 1] = true;
      tapHit[tapOrder[j - 1]] = true;
      i--;
      j--;
    } else if (i > 0 && (j === 0 || c.from === 0)) {
      i--;
    } else {
      j--;
    }
  }

  const matched = dp[n][m].k;
  const totalError = dp[n][m].err;
  const extra = taps.length - matched;
  const avgErr = matched > 0 ? totalError / matched : 0;

  let raw: number;
  if (n === 0) {
    raw = 100 - extra * EXTRA_TAP_PENALTY;
  } else {
    const hitRate = matched / n;
    const timingFactor = 1 - 0.5 * (avgErr / TAP_WINDOW_MS);
    raw = 100 * hitRate * timingFactor - extra * EXTRA_TAP_PENALTY;
  }
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  return {
    score,
    matched,
    expected: n,
    extraTaps: extra,
    avgErrorMs: Math.round(avgErr),
    noteHit,
    tapHit,
  };
}
