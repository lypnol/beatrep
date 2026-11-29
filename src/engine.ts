// Practice session engine — pure (no React), driven by the audio clock.
//
// A session is a sequence of one-bar *slots* on the metronome's global beat
// grid:
//   ready — the phrase is shown and counted in (no notes are expected)
//   play  — the user performs one bar of the phrase
//
// Modes are just different schedules:
//   practice  : ready P, play P…, ready P, play P…   (new P once score ≥ advanceScore)
//   sightread : ready P1, play P1…, ready P2, play P2…   (N phrases, one try each)
//   flow      : ready (count-in), play B1, play B2, play B3…   (N bars, no gaps)
//
// Taps are absolute metronome times. Each note accepts taps within a window
// (≤ TAP_WINDOW_MS, never past halfway to its neighbour — computed across bar
// lines, so pickups and late last notes work). A bar is scored once its
// window has closed.

import {
  type MatchResult,
  type Pattern,
  TAP_WINDOW_MS,
  type Totals,
  combineResults,
  expectedOnsetsMs,
  matchTaps,
  noteWindowsMs,
} from "./rhythm.ts";

export type Mode = "practice" | "sightread" | "flow";

export type EngineConfig = {
  mode: Mode;
  beatsPerBar: number;
  beatMs: number;
  /** Bars per phrase (forced to 1 in flow). */
  phraseBars: number;
  /** sightread: phrases; flow: bars; practice: ignored (endless). */
  length: number;
  advanceScore: number;
  makePhrase: (bars: number) => Pattern[];
};

export type Attempt = {
  id: number;
  phrase: Pattern[];
  /** Ids of this attempt's play slots, in order. */
  playSlots: number[];
  result?: Totals;
  /** practice: this result moved the session on to a new phrase. */
  advanced?: boolean;
};

export type Slot = {
  id: number;
  kind: "ready" | "play";
  startBeat: number;
  attempt: Attempt;
  /** Bar of the phrase played in this slot (play slots). */
  barIndex: number;
};

export type RowState = "upcoming" | "active" | "done";

export type Row = {
  key: string;
  pattern: Pattern;
  state: RowState;
  /** Start of this bar in metronome ms (where it is/was/will be played). */
  startMs: number;
  /** Taps relative to the bar start (live while active). */
  taps: number[];
  result?: MatchResult;
};

type Note = { t: number; slot: Slot; index: number };

export class Engine {
  readonly cfg: EngineConfig;
  private slots: Slot[] = [];
  private attempts: Attempt[] = [];
  private taps: number[] = [];
  private results = new Map<number, MatchResult>();
  private slotTaps = new Map<number, number[]>();
  private nextSlotId = 1;
  private nextAttemptId = 1;
  private barsScheduled = 0;
  private playEnd = Infinity; // ms; no slots begin at or after this
  version = 0;

  constructor(cfg: EngineConfig) {
    this.cfg = { ...cfg, phraseBars: cfg.mode === "flow" ? 1 : cfg.phraseBars };
  }

  private get barMs() {
    return this.cfg.beatsPerBar * this.cfg.beatMs;
  }

  slotStartMs(s: Slot) {
    return s.startBeat * this.cfg.beatMs;
  }

  slotEndMs(s: Slot) {
    return this.slotStartMs(s) + this.barMs;
  }

  // ----- scheduling -----

  start(beat: number) {
    this.slots = [];
    this.attempts = [];
    this.taps = [];
    this.results.clear();
    this.slotTaps.clear();
    this.barsScheduled = 0;
    this.playEnd = Infinity;
    this.appendAttempt(beat, true);
    this.version++;
  }

  /** Next/skip: drop everything from `beat` on and start a fresh phrase there. */
  restartAt(beat: number) {
    const dropped = this.slots.filter((s) => s.startBeat + this.cfg.beatsPerBar > beat);
    const droppedIds = new Set(dropped.map((s) => s.id));
    this.slots = this.slots.filter((s) => !droppedIds.has(s.id));
    this.attempts = this.attempts.filter((a) => !a.playSlots.some((id) => droppedIds.has(id)));
    for (const id of droppedIds) {
      this.results.delete(id);
      this.slotTaps.delete(id);
    }
    this.barsScheduled = this.slots.filter((s) => s.kind === "play").length;
    this.appendAttempt(beat, true);
    this.version++;
  }

  private appendAttempt(beat: number, withReady: boolean, phrase?: Pattern[]) {
    const { mode, phraseBars, length } = this.cfg;
    if (mode === "sightread" && this.attempts.length >= length) return this.end(beat);
    if (mode === "flow" && this.barsScheduled >= length) return this.end(beat);

    const attempt: Attempt = {
      id: this.nextAttemptId++,
      phrase: phrase ?? this.cfg.makePhrase(phraseBars),
      playSlots: [],
    };
    this.attempts.push(attempt);
    let b = beat;
    if (withReady) {
      this.slots.push({ id: this.nextSlotId++, kind: "ready", startBeat: b, attempt, barIndex: 0 });
      b += this.cfg.beatsPerBar;
    }
    for (let i = 0; i < attempt.phrase.length; i++) {
      const slot: Slot = { id: this.nextSlotId++, kind: "play", startBeat: b, attempt, barIndex: i };
      this.slots.push(slot);
      attempt.playSlots.push(slot.id);
      this.barsScheduled++;
      b += this.cfg.beatsPerBar;
    }
  }

  private end(beat: number) {
    this.playEnd = Math.min(this.playEnd, beat * this.cfg.beatMs);
  }

  /** Keep at least two bars scheduled beyond `beat` (flow shows the next bar). */
  advanceTo(beat: number) {
    const horizon = beat + 2 * this.cfg.beatsPerBar;
    let last = this.slots[this.slots.length - 1];
    while (last && last.startBeat + this.cfg.beatsPerBar <= horizon && this.playEnd === Infinity) {
      const nextBeat = last.startBeat + this.cfg.beatsPerBar;
      if (this.cfg.mode === "flow") {
        this.appendAttempt(nextBeat, false);
      } else if (this.cfg.mode === "practice") {
        // Repeat the same phrase; finalize() swaps in a new one on success.
        this.appendAttempt(nextBeat, true, last.attempt.phrase);
      } else {
        this.appendAttempt(nextBeat, true);
      }
      const newLast = this.slots[this.slots.length - 1];
      if (newLast === last) break;
      last = newLast;
    }
  }

  slotAtBeat(beat: number): Slot | undefined {
    return this.slots.find((s) => beat >= s.startBeat && beat < s.startBeat + this.cfg.beatsPerBar);
  }

  /** True once every scheduled bar has been played and scored. */
  get finished(): boolean {
    if (this.playEnd === Infinity) return false;
    return this.slots.every((s) => s.kind !== "play" || this.results.has(s.id));
  }

  /** Metronome ms at which the session's last bar ends (Infinity if open). */
  get endMs(): number {
    return this.playEnd;
  }

  // ----- taps & scoring -----

  private notes(): Note[] {
    const out: Note[] = [];
    for (const s of this.slots) {
      if (s.kind !== "play") continue;
      const start = this.slotStartMs(s);
      expectedOnsetsMs(s.attempt.phrase[s.barIndex], this.cfg.beatMs).forEach((ms, index) =>
        out.push({ t: start + ms, slot: s, index }),
      );
    }
    return out.sort((a, b) => a.t - b.t);
  }

  /** Records a tap (metronome ms, latency-corrected). */
  tap(t: number) {
    this.taps.push(t);
    // Live display: attribute to the play slot it falls in, or the next one
    // if it is an early pickup within the window.
    const s =
      this.slots.find((x) => x.kind === "play" && t >= this.slotStartMs(x) - TAP_WINDOW_MS && t < this.slotEndMs(x));
    if (s) {
      // New array each time: the memoised <Staff> only redraws when the
      // taps prop changes identity.
      this.slotTaps.set(s.id, [...(this.slotTaps.get(s.id) ?? []), t - this.slotStartMs(s)]);
    }
    this.version++;
  }

  /** Scores every bar whose tap window has closed by `t`. Returns true if anything changed. */
  finalize(t: number): boolean {
    const due = this.slots.filter(
      (s) => s.kind === "play" && !this.results.has(s.id) && t >= this.slotEndMs(s) + TAP_WINDOW_MS,
    );
    if (!due.length) return false;

    // Only notes/taps near the due bars matter (sessions can be endless).
    const from = Math.min(...due.map((s) => this.slotStartMs(s))) - 2 * this.barMs;
    const to = Math.max(...due.map((s) => this.slotEndMs(s))) + 2 * this.barMs;
    const notes = this.notes().filter((n) => n.t >= from && n.t <= to);
    const windows = noteWindowsMs(notes.map((n) => n.t));
    const owner = (tap: number): Slot | undefined => {
      for (let i = 0; i < notes.length; i++) {
        if (Math.abs(tap - notes[i].t) <= windows[i]) return notes[i].slot;
      }
      return this.slots.find((x) => x.kind === "play" && tap >= this.slotStartMs(x) && tap < this.slotEndMs(x));
    };
    const nearbyTaps = this.taps.filter((tap) => tap >= from && tap <= to);

    for (const s of due) {
      const idx = notes.map((n, i) => [n, i] as const).filter(([n]) => n.slot === s);
      const start = this.slotStartMs(s);
      const taps = nearbyTaps.filter((tap) => owner(tap) === s).map((tap) => tap - start);
      const result = matchTaps(
        idx.map(([n]) => n.t - start),
        taps,
        idx.map(([, i]) => windows[i]),
      );
      this.results.set(s.id, result);
      this.slotTaps.set(s.id, taps);
      this.onBarScored(s);
    }
    this.version++;
    return true;
  }

  private onBarScored(s: Slot) {
    const a = s.attempt;
    if (!a.playSlots.every((id) => this.results.has(id))) return;
    a.result = combineResults(a.playSlots.map((id) => this.results.get(id)!));
    if (this.cfg.mode === "practice" && a.result.score >= this.cfg.advanceScore) {
      a.advanced = true;
      // The following attempt (already counting in) gets a fresh phrase.
      const fresh = this.cfg.makePhrase(this.cfg.phraseBars);
      const lastEnd = this.slotEndMs(this.slots.find((x) => x.id === a.playSlots[a.playSlots.length - 1])!);
      for (const later of this.attempts.filter((x) => x.id > a.id)) {
        const firstPlay = this.slots.find((x) => x.id === later.playSlots[0]);
        if (firstPlay && this.slotStartMs(firstPlay) > lastEnd) later.phrase = fresh;
      }
    }
  }

  // ----- views -----

  /** Bars to display at metronome time `t`, top to bottom. */
  rows(t: number): Row[] {
    const beat = Math.floor(t / this.cfg.beatMs);
    const cur = this.slotAtBeat(beat) ?? this.slots.find((s) => this.slotStartMs(s) > t);
    if (!cur) {
      const last = [...this.slots].reverse().find((s) => s.kind === "play");
      return last ? this.attemptRows(last.attempt, t) : [];
    }
    if (this.cfg.mode === "flow") return this.flowRows(cur, t);
    if (cur.kind === "ready") {
      // Show the previous attempt's feedback if it is the same phrase.
      const prev = this.attempts[this.attempts.indexOf(cur.attempt) - 1];
      if (prev && prev.phrase === cur.attempt.phrase && prev.result) return this.attemptRows(prev, t, "upcoming");
    }
    return this.attemptRows(cur.attempt, t);
  }

  private row(s: Slot, t: number, forceState?: RowState): Row {
    const start = this.slotStartMs(s);
    const state: RowState =
      forceState ?? (t >= this.slotEndMs(s) ? "done" : t >= start ? "active" : "upcoming");
    return {
      key: `slot-${s.id}`,
      pattern: s.attempt.phrase[s.barIndex],
      state,
      startMs: start,
      taps: this.slotTaps.get(s.id) ?? [],
      result: this.results.get(s.id),
    };
  }

  private attemptRows(a: Attempt, t: number, forceState?: RowState): Row[] {
    return a.playSlots
      .map((id) => this.slots.find((s) => s.id === id)!)
      .filter(Boolean)
      .map((s) => this.row(s, t, forceState));
  }

  private flowRows(cur: Slot, t: number): Row[] {
    const plays = this.slots.filter((s) => s.kind === "play");
    let i = plays.findIndex((s) => s.startBeat >= cur.startBeat);
    if (i < 0) i = plays.length - 1;
    const prev = cur.kind === "play" ? plays[i - 1] : undefined;
    return [prev, plays[i], plays[i + 1]]
      .filter((s): s is Slot => !!s)
      .map((s) => this.row(s, t));
  }

  /** Absolute note times (ms) in [from, to) — used by tests and the web test hook. */
  notesBetween(from: number, to: number): number[] {
    return this.notes()
      .map((n) => n.t)
      .filter((t) => t >= from && t < to);
  }

  /** Results of all completed attempts (newest last). */
  get completedAttempts(): Attempt[] {
    return this.attempts.filter((a) => a.result);
  }

  /** Session totals over every scored bar. */
  totals(): Totals & { bars: number; barScores: number[] } {
    const scored = this.slots.filter((s) => s.kind === "play" && this.results.has(s.id));
    const results = scored.map((s) => this.results.get(s.id)!);
    return { ...combineResults(results), bars: results.length, barScores: results.map((r) => r.score) };
  }
}
