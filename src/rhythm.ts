// Rhythm vocabulary, pattern generator and tap matching.
// Internal resolution: 24 ticks per quarter-note beat (LCM of 2, 3, 4, 6, 8).

export const TICKS_PER_BEAT = 24;

export type ElementKind =
  | "whole"
  | "dotted-half"
  | "half"
  | "dotted-quarter"
  | "quarter"
  | "dotted-eighth"
  | "eighth"
  | "sixteenth"
  | "triplet-eighth"
  | "sextuplet";

/** Notes sharing a groupId are beamed together; tuplets also get a number. */
export type GroupKind = "beam" | "triplet" | "sextuplet";

export type Element = {
  kind: ElementKind;
  ticks: number;
  startTick: number;
  isRest: boolean;
  groupId?: number;
  groupKind?: GroupKind;
};

/** One bar. */
export type Pattern = { beats: number; elements: Element[] };

export type Level = 1 | 2 | 3 | 4 | 5;
export const LEVELS: Level[] = [1, 2, 3, 4, 5];

export const LEVEL_INFO: Record<Level, { name: string; adds: string }> = {
  1: { name: "Basics", adds: "quarters, halves, rests" },
  2: { name: "Eighths", adds: "beamed eighth notes" },
  3: { name: "Sixteenths", adds: "sixteenths, off-beat eighths" },
  4: { name: "Dotted & syncopated", adds: "dotted rhythms, syncopation" },
  5: { name: "Triplets", adds: "triplets, sextuplets" },
};

// ----- Vocabulary -----
//
// Every unit is a whole number of beats and starts on a beat, so bars always
// add up and beams never cross a beat.

type UnitEl = { kind: ElementKind; ticks: number; rest?: boolean };
type Unit = {
  beats: number;
  els: UnitEl[];
  group?: GroupKind;
  level: Level;
  weight: number;
  /** Only valid when the bar has exactly this many beats (whole, dotted half). */
  wholeBar?: number;
};

const q: UnitEl = { kind: "quarter", ticks: 24 };
const e: UnitEl = { kind: "eighth", ticks: 12 };
const s: UnitEl = { kind: "sixteenth", ticks: 6 };
const de: UnitEl = { kind: "dotted-eighth", ticks: 18 };
const t3: UnitEl = { kind: "triplet-eighth", ticks: 8 };
const t6: UnitEl = { kind: "sextuplet", ticks: 4 };
const rest = (el: UnitEl): UnitEl => ({ ...el, rest: true });

const UNITS: Unit[] = [
  // Level 1
  { beats: 1, els: [q], level: 1, weight: 6 },
  { beats: 1, els: [rest(q)], level: 1, weight: 1.5 },
  { beats: 2, els: [{ kind: "half", ticks: 48 }], level: 1, weight: 2 },
  { beats: 2, els: [rest({ kind: "half", ticks: 48 })], level: 1, weight: 0.3 },
  { beats: 3, els: [{ kind: "dotted-half", ticks: 72 }], level: 1, weight: 1, wholeBar: 3 },
  { beats: 4, els: [{ kind: "whole", ticks: 96 }], level: 1, weight: 0.4, wholeBar: 4 },
  // Level 2
  { beats: 1, els: [e, e], group: "beam", level: 2, weight: 6 },
  // Level 3
  { beats: 1, els: [s, s, s, s], group: "beam", level: 3, weight: 3 },
  { beats: 1, els: [e, s, s], group: "beam", level: 3, weight: 2.5 },
  { beats: 1, els: [s, s, e], group: "beam", level: 3, weight: 2.5 },
  { beats: 1, els: [rest(e), e], level: 3, weight: 2 },
  // Level 4
  { beats: 1, els: [de, s], group: "beam", level: 4, weight: 3 },
  { beats: 1, els: [s, de], group: "beam", level: 4, weight: 1 },
  { beats: 1, els: [s, e, s], group: "beam", level: 4, weight: 1.5 },
  { beats: 2, els: [{ kind: "dotted-quarter", ticks: 36 }, e], level: 4, weight: 2.5 },
  { beats: 2, els: [e, q, e], level: 4, weight: 2 },
  // Level 5
  { beats: 1, els: [t3, t3, t3], group: "triplet", level: 5, weight: 4 },
  { beats: 1, els: [t6, t6, t6, t6, t6, t6], group: "sextuplet", level: 5, weight: 1 },
];

function unitWeight(u: Unit, level: Level): number {
  if (u.level > level) return 0;
  // Emphasise what this level adds; fade out the basics as levels go up so
  // harder levels are actually harder.
  if (u.level === level) return u.weight * 1.5;
  if (u.level <= level - 2) return u.weight * 0.5;
  return u.weight;
}

// ----- Generator -----

type Rng = () => number;

function pick<T>(items: T[], weights: number[], rng: Rng): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function canPlace(u: Unit, beat: number, beatsPerBar: number): boolean {
  if (u.wholeBar != null) return beat === 0 && beatsPerBar === u.wholeBar;
  if (beat + u.beats > beatsPerBar) return false;
  // In 4/4, two-beat values start on beat 1 or 3 (don't hide the middle of
  // the bar, as engraving convention expects).
  if (u.beats === 2 && beatsPerBar === 4 && beat % 2 !== 0) return false;
  return true;
}

function tryGenerateBar(beatsPerBar: number, level: Level, rng: Rng): Pattern {
  const elements: Element[] = [];
  let gid = 0;
  let beat = 0;
  while (beat < beatsPerBar) {
    const options = UNITS.filter((u) => canPlace(u, beat, beatsPerBar));
    const u = pick(options, options.map((o) => unitWeight(o, level)), rng);
    const groupId = u.group ? ++gid : undefined;
    let tick = beat * TICKS_PER_BEAT;
    for (const el of u.els) {
      elements.push({
        kind: el.kind,
        ticks: el.ticks,
        startTick: tick,
        isRest: !!el.rest,
        groupId,
        groupKind: u.group,
      });
      tick += el.ticks;
    }
    beat += u.beats;
  }
  return { beats: beatsPerBar, elements };
}

export function isValidBar(p: Pattern): boolean {
  let tick = 0;
  for (const el of p.elements) {
    if (el.startTick !== tick) return false;
    tick += el.ticks;
  }
  return tick === p.beats * TICKS_PER_BEAT && p.elements.some((el) => !el.isRest);
}

/** One bar with at least one note. */
export function generateBar(beatsPerBar: number, level: Level, rng: Rng = Math.random): Pattern {
  for (let i = 0; i < 100; i++) {
    const p = tryGenerateBar(beatsPerBar, level, rng);
    if (isValidBar(p)) return p;
  }
  return {
    beats: beatsPerBar,
    elements: Array.from({ length: beatsPerBar }, (_, i) => ({
      kind: "quarter" as const,
      ticks: TICKS_PER_BEAT,
      startTick: i * TICKS_PER_BEAT,
      isRest: false,
    })),
  };
}

const noteCount = (bars: Pattern[]) =>
  bars.reduce((n, b) => n + b.elements.filter((el) => !el.isRest).length, 0);

/** A phrase of `bars` bars with at least two notes in total. */
export function generatePhrase(
  bars: number,
  beatsPerBar: number,
  level: Level,
  rng: Rng = Math.random,
): Pattern[] {
  for (let i = 0; i < 50; i++) {
    const phrase = Array.from({ length: bars }, () => generateBar(beatsPerBar, level, rng));
    if (noteCount(phrase) >= 2) return phrase;
  }
  return Array.from({ length: bars }, () => generateBar(beatsPerBar, 1, rng));
}

/** Note onsets (ms from bar start), rests skipped. */
export function expectedOnsetsMs(pattern: Pattern, beatMs: number): number[] {
  return pattern.elements
    .filter((el) => !el.isRest)
    .map((el) => (el.startTick / TICKS_PER_BEAT) * beatMs);
}

// ----- Matching & scoring -----

export const TAP_WINDOW_MS = 180;
const EXTRA_TAP_PENALTY = 8;
/** Hits further off than this are drawn as "loose" (amber). */
export const TIGHT_MS = 60;

export type MatchResult = {
  score: number;
  matched: number;
  expected: number;
  /** Taps that did not match any note (they cost points). */
  extraTaps: number;
  /** Mean absolute timing error of matched taps. */
  avgErrorMs: number;
  /** Mean signed error (tap − note): negative = rushing, positive = dragging. */
  meanSignedErrorMs: number;
  /** Per expected onset (input order): signed error in ms, or null if missed. */
  noteErrorMs: (number | null)[];
  /** Per tap (input order): did it match a note? */
  tapHit: boolean[];
};

// Each note accepts taps within TAP_WINDOW_MS, but never past halfway to a
// neighbouring note: in dense passages (sextuplets are 100 ms apart at
// 100 BPM) a fixed ±180 ms window let every tap slide onto the next note, so
// a dropped note plus a stray tap still scored as all hits.
export function noteWindowsMs(expected: number[]): number[] {
  return expected.map((t, i) => {
    let w = TAP_WINDOW_MS;
    if (i > 0) w = Math.min(w, (t - expected[i - 1]) / 2);
    if (i < expected.length - 1) w = Math.min(w, (expected[i + 1] - t) / 2);
    return w;
  });
}

export function computeScore(
  matched: number,
  expected: number,
  extra: number,
  avgErrorMs: number,
): number {
  const raw =
    expected === 0
      ? 100 - extra * EXTRA_TAP_PENALTY
      : 100 * (matched / expected) * (1 - 0.5 * (avgErrorMs / TAP_WINDOW_MS)) -
        extra * EXTRA_TAP_PENALTY;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

// Optimal order-preserving matching between expected onsets (ascending) and
// taps: maximises the number of matches (each inside its note's window), then
// minimises the total timing error. Unlike a greedy nearest-tap search, an
// early note cannot steal the tap that belongs to the next one.
// `windows` overrides the per-note windows (e.g. computed across bar lines).
export function matchTaps(
  expected: number[],
  taps: number[],
  windows: number[] = noteWindowsMs(expected),
): MatchResult {
  const tapOrder = taps.map((_, i) => i).sort((a, b) => taps[a] - taps[b]);
  const T = tapOrder.map((i) => taps[i]);
  const n = expected.length;
  const m = T.length;

  type Cell = { k: number; err: number; from: 0 | 1 | 2 };
  const better = (a: Cell, b: Cell) => (a.k !== b.k ? a.k > b.k : a.err < b.err);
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
        const err = Math.abs(T[j - 1] - expected[i - 1]);
        if (err <= windows[i - 1]) {
          const c = dp[i - 1][j - 1];
          const cand: Cell = { k: c.k + 1, err: c.err + err, from: 2 };
          if (better(cand, best)) best = cand;
        }
      }
      dp[i].push(best);
    }
  }

  const noteErrorMs: (number | null)[] = new Array(n).fill(null);
  const tapHit = new Array<boolean>(taps.length).fill(false);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const c = dp[i][j];
    if (i > 0 && j > 0 && c.from === 2) {
      noteErrorMs[i - 1] = T[j - 1] - expected[i - 1];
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
  const avgErr = matched > 0 ? dp[n][m].err / matched : 0;
  const signed = noteErrorMs.filter((x): x is number => x !== null);
  const extra = taps.length - matched;
  return {
    score: computeScore(matched, n, extra, avgErr),
    matched,
    expected: n,
    extraTaps: extra,
    avgErrorMs: Math.round(avgErr),
    meanSignedErrorMs: signed.length ? Math.round(signed.reduce((a, b) => a + b, 0) / signed.length) : 0,
    noteErrorMs,
    tapHit,
  };
}

export type Totals = {
  score: number;
  matched: number;
  expected: number;
  extraTaps: number;
  avgErrorMs: number;
  meanSignedErrorMs: number;
};

/** Aggregates several bar results as if they were one long attempt. */
export function combineResults(results: MatchResult[]): Totals {
  let matched = 0;
  let expected = 0;
  let extra = 0;
  let absSum = 0;
  let signedSum = 0;
  for (const r of results) {
    matched += r.matched;
    expected += r.expected;
    extra += r.extraTaps;
    for (const err of r.noteErrorMs) {
      if (err === null) continue;
      absSum += Math.abs(err);
      signedSum += err;
    }
  }
  const avg = matched ? absSum / matched : 0;
  return {
    score: computeScore(matched, expected, extra, avg),
    matched,
    expected,
    extraTaps: extra,
    avgErrorMs: Math.round(avg),
    meanSignedErrorMs: matched ? Math.round(signedSum / matched) : 0,
  };
}
