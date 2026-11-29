/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { Engine, type EngineConfig } from "../src/engine.ts";
import type { Pattern } from "../src/rhythm.ts";

const BEAT = 600;
const quarters = (): Pattern => ({
  beats: 4,
  elements: [0, 24, 48, 72].map((startTick) => ({ kind: "quarter" as const, ticks: 24, startTick, isRest: false })),
});
let made = 0;
const cfg = (over: Partial<EngineConfig>): EngineConfig => ({
  mode: "practice",
  beatsPerBar: 4,
  beatMs: BEAT,
  phraseBars: 1,
  length: 3,
  advanceScore: 85,
  makePhrase: (bars) => {
    made++;
    return Array.from({ length: bars }, quarters);
  },
  ...over,
});

/** Runs the clock beat by beat, finalizing as it goes. */
function run(e: Engine, fromBeat: number, toBeat: number) {
  for (let b = fromBeat; b <= toBeat; b++) {
    e.advanceTo(b);
    e.finalize(b * BEAT);
  }
}
const tapBar = (e: Engine, barStartMs: number, offset = 0) => {
  for (const ms of [0, 600, 1200, 1800]) e.tap(barStartMs + ms + offset);
};

test("practice: ready then play; a good attempt advances to a new phrase", () => {
  const e = new Engine(cfg({}));
  e.start(0);
  run(e, 0, 4);
  assert.equal(e.slotAtBeat(0)?.kind, "ready");
  assert.equal(e.slotAtBeat(4)?.kind, "play");
  const first = e.slotAtBeat(4)!.attempt.phrase;
  tapBar(e, 4 * BEAT, 10);
  run(e, 5, 9);
  e.finalize(8 * BEAT + 180);
  const [a] = e.completedAttempts;
  assert.equal(a.result?.matched, 4);
  assert.ok(a.advanced);
  assert.notEqual(e.slotAtBeat(12)!.attempt.phrase, first, "next attempt plays a new phrase");
});

test("practice: a poor attempt repeats the same phrase and shows feedback while counting in", () => {
  const e = new Engine(cfg({}));
  e.start(0);
  run(e, 0, 4);
  const phrase = e.slotAtBeat(4)!.attempt.phrase;
  e.tap(4 * BEAT); // one of four notes
  run(e, 5, 9);
  e.finalize(8 * BEAT + 180);
  assert.equal(e.completedAttempts[0].advanced, undefined);
  assert.equal(e.slotAtBeat(12)!.attempt.phrase, phrase);
  const rows = e.rows(8 * BEAT + 300); // ready bar of attempt 2
  assert.equal(rows.length, 1);
  assert.equal(rows[0].result?.matched, 1, "previous attempt's feedback is shown");
});

test("sightread: N phrases, each new, then finished", () => {
  made = 0;
  const e = new Engine(cfg({ mode: "sightread", length: 3 }));
  e.start(0);
  run(e, 0, 30);
  e.finalize(1e9);
  assert.equal(e.completedAttempts.length, 3);
  assert.equal(made, 3);
  assert.ok(e.finished);
  assert.equal(e.endMs, 24 * BEAT); // 3 × (ready + play)
  assert.equal(e.totals().bars, 3);
});

test("flow: count-in, then bars back to back with prev/current/next rows", () => {
  const e = new Engine(cfg({ mode: "flow", length: 4 }));
  e.start(0);
  run(e, 0, 0);
  assert.equal(e.rows(100).length, 2, "count-in shows the first two bars");
  run(e, 1, 9);
  assert.equal(e.slotAtBeat(4)?.kind, "play");
  assert.equal(e.slotAtBeat(8)?.kind, "play");
  const rows = e.rows(9 * BEAT);
  assert.deepEqual(rows.map((r) => r.state), ["done", "active", "upcoming"]);
  run(e, 10, 30);
  e.finalize(1e9);
  assert.ok(e.finished);
  assert.equal(e.totals().bars, 4);
  assert.equal(e.endMs, 20 * BEAT);
});

test("flow: a tap just before the bar line counts for the next bar's downbeat", () => {
  const e = new Engine(cfg({ mode: "flow", length: 2 }));
  e.start(0);
  run(e, 0, 8);
  tapBar(e, 4 * BEAT);
  e.tap(8 * BEAT - 40); // early downbeat of bar 2
  run(e, 9, 14);
  e.finalize(1e9);
  const t = e.totals();
  assert.equal(t.extraTaps, 0);
  assert.equal(t.matched, 5);
});

test("restartAt drops the in-progress attempt and starts a fresh phrase", () => {
  const e = new Engine(cfg({ mode: "sightread", length: 2 }));
  e.start(0);
  run(e, 0, 5);
  e.tap(4 * BEAT);
  e.restartAt(6);
  assert.equal(e.slotAtBeat(6)?.kind, "ready");
  run(e, 6, 40);
  e.finalize(1e9);
  assert.equal(e.completedAttempts.length, 2, "the skipped phrase does not count");
  assert.equal(e.totals().matched, 0, "taps from the skipped bar are dropped");
});

test("late taps after the bar line still count for the last note", () => {
  const e = new Engine(cfg({}));
  e.start(0);
  run(e, 0, 4);
  e.tap(4 * BEAT);
  e.tap(4 * BEAT + 600);
  e.tap(4 * BEAT + 1200);
  e.tap(4 * BEAT + 1800 + 150); // last note, 150ms late (window 180)
  run(e, 5, 8);
  assert.equal(e.completedAttempts.length, 0, "not scored before the window closes");
  e.finalize(8 * BEAT + 180);
  assert.equal(e.completedAttempts[0].result?.matched, 4);
});

test("live taps: every tap yields a new taps array (memoised Staff redraws)", () => {
  const e = new Engine(cfg({}));
  e.start(0);
  run(e, 0, 4); // into the play bar (beats 4-7)
  const seen: number[][] = [];
  for (const ms of [0, 600, 1200]) {
    e.tap(4 * BEAT + ms);
    const row = e.rows(4 * BEAT + ms + 10).find((r) => r.state === "active")!;
    seen.push(row.taps);
  }
  assert.deepEqual(seen.map((t) => t.length), [1, 2, 3]);
  assert.notEqual(seen[0], seen[1]);
  assert.notEqual(seen[1], seen[2]);
});
