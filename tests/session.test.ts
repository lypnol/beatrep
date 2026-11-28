/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { RoundTracker, phaseOfBeat } from "../src/session.ts";

const BEAT = 600;

test("phaseOfBeat walks ready 4..1 then tap 0..3, repeating", () => {
  const seq = Array.from({ length: 9 }, (_, i) => phaseOfBeat(i));
  assert.deepEqual(seq.slice(0, 4), [
    { phase: "ready", countdown: 4 },
    { phase: "ready", countdown: 3 },
    { phase: "ready", countdown: 2 },
    { phase: "ready", countdown: 1 },
  ]);
  assert.deepEqual(seq[4], { phase: "tap", beatInBar: 0 });
  assert.deepEqual(seq[7], { phase: "tap", beatInBar: 3 });
  assert.deepEqual(seq[8], { phase: "ready", countdown: 4 });
  assert.deepEqual(phaseOfBeat(-1), { phase: "before" });
});

test("a round started on a later beat ignores earlier beats", () => {
  const tr = new RoundTracker(BEAT, 180, BEAT);
  tr.reset(13);
  assert.equal(tr.beat(12).phase.phase, "before");
  assert.deepEqual(tr.beat(13).phase, { phase: "ready", countdown: 4 });
  assert.equal(tr.barStartMs, 17 * BEAT);
});

test("taps are relative to the tap bar; early grace allows a pickup", () => {
  const tr = new RoundTracker(BEAT, 180, BEAT);
  tr.reset(0);
  assert.equal(tr.tap(1000), null); // way before the bar
  assert.deepEqual(tr.tap(2350), { target: "current", ms: -50 });
  assert.deepEqual(tr.tap(3000), { target: "current", ms: 600 });
  assert.deepEqual([...tr.currentTaps], [-50, 600]);
});

test("late taps after the bar still count, then the attempt is released once", () => {
  const tr = new RoundTracker(BEAT, 180, BEAT);
  tr.reset(0);
  for (let b = 0; b < 8; b++) tr.beat(b);
  tr.tap(2400 + 2250); // last sixteenth, on time
  const { roundEnded, phase } = tr.beat(8);
  assert.ok(roundEnded);
  assert.deepEqual(phase, { phase: "ready", countdown: 4 });
  // 2410ms into the old bar: a late hit for a note at 2250ms.
  assert.deepEqual(tr.tap(4800 + 10), { target: "late", ms: 2410 });
  assert.equal(tr.takeFinished(4800 + 100), null); // grace not over
  assert.deepEqual(tr.takeFinished(4800 + 180), [2250, 2410]);
  assert.equal(tr.takeFinished(4800 + 500), null);
  // New round: bar starts 4 beats after beat 8.
  assert.equal(tr.barStartMs, 12 * BEAT);
  assert.deepEqual([...tr.currentTaps], []);
});

test("a tap that lands before the round-end beat is processed stays with its bar", () => {
  // Beat 8 has passed on the audio clock but the poller has not delivered it.
  const tr = new RoundTracker(BEAT, 180, BEAT);
  tr.reset(0);
  tr.tap(4805);
  tr.beat(8);
  assert.deepEqual(tr.takeFinished(5000), [2405]);
});

test("reset drops any pending attempt", () => {
  const tr = new RoundTracker(BEAT, 180, BEAT);
  tr.reset(0);
  tr.beat(8);
  tr.reset(20);
  assert.equal(tr.takeFinished(1e9), null);
});
