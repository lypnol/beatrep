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
  | "beam-sixteenth";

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

function tryGeneratePattern(): Pattern {
  const elements: Element[] = [];
  const gid = { v: 0 };
  let tick = 0;

  while (tick < BAR_TICKS) {
    const remaining = BAR_TICKS - tick;

    if (remaining >= 96 && tick === 0 && rand() < 0.04) {
      elements.push({
        kind: "whole",
        ticks: 96,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 96;
      continue;
    }
    if (remaining >= 48 && tick % 24 === 0 && rand() < 0.12) {
      elements.push({
        kind: "half",
        ticks: 48,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 48;
      continue;
    }
    if (remaining >= 36 && tick % 24 === 0 && rand() < 0.08) {
      elements.push({
        kind: "dotted-quarter",
        ticks: 36,
        startTick: tick,
        isRest: rand() < REST_PROB,
      });
      tick += 36;
      continue;
    }

    const sub = pick(BEAT_SUB_PATTERNS);
    tick = emitSubPattern(tick, elements, sub, gid);
  }

  return { elements };
}

export function generatePattern(): Pattern {
  for (let i = 0; i < 10; i++) {
    const p = tryGeneratePattern();
    const noteCount = p.elements.filter((e) => !e.isRest).length;
    if (noteCount >= 2) return p;
  }
  return tryGeneratePattern();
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
  extraTaps: number;
  avgErrorMs: number;
};

const TAP_WINDOW_MS = 180;

export function matchTaps(expected: number[], taps: number[]): MatchResult {
  if (expected.length === 0) {
    return {
      score: 100,
      matched: 0,
      expected: 0,
      extraTaps: taps.length,
      avgErrorMs: 0,
    };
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
