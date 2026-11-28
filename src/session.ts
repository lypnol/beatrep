// Round timing, independent of React so it can be unit-tested.
//
// A round is 8 beats on the metronome's global beat grid:
//   rel 0..3  "ready" bar — pattern shown, countdown 4,3,2,1
//   rel 4..7  "tap" bar   — the user performs the pattern
// then the next round starts immediately (same pattern until Next).
//
// Everything is derived from `globalBeat - roundStartBeat`, not from counting
// callbacks, so late/missed/duplicate beat callbacks cannot desync phases.

export const BEATS_PER_BAR = 4;
export const ROUND_BEATS = BEATS_PER_BAR * 2;

export type BeatPhase =
  | { phase: "before" }
  | { phase: "ready"; countdown: number }
  | { phase: "tap"; beatInBar: number };

export function phaseOfBeat(rel: number): BeatPhase {
  if (rel < 0) return { phase: "before" };
  const r = rel % ROUND_BEATS;
  if (r < BEATS_PER_BAR) return { phase: "ready", countdown: BEATS_PER_BAR - r };
  return { phase: "tap", beatInBar: r - BEATS_PER_BAR };
}

type Pending = { taps: number[]; barStartMs: number; deadlineMs: number };

export class RoundTracker {
  private roundStartBeat = 0;
  private taps: number[] = [];
  private pending: Pending | null = null;

  private readonly beatMs: number;
  /** Taps are accepted this long after the tap bar ends (late last note). */
  private readonly lateGraceMs: number;
  /** Taps are accepted this long before the tap bar starts (early first note). */
  private readonly earlyGraceMs: number;

  constructor(beatMs: number, lateGraceMs: number, earlyGraceMs: number) {
    this.beatMs = beatMs;
    this.lateGraceMs = lateGraceMs;
    this.earlyGraceMs = earlyGraceMs;
  }

  /** Start a fresh round whose ready bar begins on `startBeat`. */
  reset(startBeat: number) {
    this.roundStartBeat = startBeat;
    this.taps = [];
    this.pending = null;
  }

  get readyStartMs() {
    return this.roundStartBeat * this.beatMs;
  }

  get barStartMs() {
    return (this.roundStartBeat + BEATS_PER_BAR) * this.beatMs;
  }

  get barDurationMs() {
    return BEATS_PER_BAR * this.beatMs;
  }

  /** Taps recorded so far for the current tap bar (ms relative to bar start). */
  get currentTaps(): readonly number[] {
    return this.taps;
  }

  /**
   * Advance to `globalBeat`. If that beat starts a new round, the finished
   * bar's taps are parked until the late-grace window closes (see
   * takeFinished) and `roundEnded` is true.
   */
  beat(globalBeat: number): { phase: BeatPhase; roundEnded: boolean } {
    const rel = globalBeat - this.roundStartBeat;
    let roundEnded = false;
    if (rel >= ROUND_BEATS) {
      const rounds = Math.floor(rel / ROUND_BEATS);
      this.pending = {
        taps: this.taps,
        barStartMs: this.barStartMs,
        deadlineMs: this.barStartMs + this.barDurationMs + this.lateGraceMs,
      };
      this.taps = [];
      this.roundStartBeat += rounds * ROUND_BEATS;
      roundEnded = true;
    }
    return { phase: phaseOfBeat(globalBeat - this.roundStartBeat), roundEnded };
  }

  /**
   * Record a tap at metronome time `t`. Returns where it went, or null if it
   * was too early to belong to any bar.
   */
  tap(t: number): { target: "late" | "current"; ms: number } | null {
    const p = this.pending;
    if (p && t < p.deadlineMs) {
      // Late tap for the bar that just ended. It is relative to that bar.
      const ms = t - p.barStartMs;
      p.taps.push(ms);
      return { target: "late", ms };
    }
    const ms = t - this.barStartMs;
    if (ms < -this.earlyGraceMs) return null;
    this.taps.push(ms);
    return { target: "current", ms };
  }

  /** Once the late-grace window has passed, returns the finished bar's taps (once). */
  takeFinished(t: number): number[] | null {
    const p = this.pending;
    if (!p || t < p.deadlineMs) return null;
    this.pending = null;
    return p.taps;
  }
}
