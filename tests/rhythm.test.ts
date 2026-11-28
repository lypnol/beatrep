/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BAR_TICKS,
  TICKS_PER_BEAT,
  expectedOnsetsMs,
  generatePattern,
  matchTaps,
  noteWindowsMs,
} from "../src/rhythm.ts";

test("generated patterns always fill exactly one bar, contiguously", () => {
  for (let i = 0; i < 20000; i++) {
    const p = generatePattern();
    let tick = 0;
    for (const e of p.elements) {
      assert.equal(e.startTick, tick);
      tick += e.ticks;
    }
    assert.equal(tick, BAR_TICKS);
  }
});

test("beamed / tuplet groups start on a beat and last exactly one beat", () => {
  for (let i = 0; i < 20000; i++) {
    const groups = new Map<number, { start: number; ticks: number }>();
    for (const e of generatePattern().elements) {
      if (e.groupId == null) continue;
      const g = groups.get(e.groupId);
      if (g) g.ticks += e.ticks;
      else groups.set(e.groupId, { start: e.startTick, ticks: e.ticks });
    }
    for (const g of groups.values()) {
      assert.equal(g.start % TICKS_PER_BEAT, 0);
      assert.equal(g.ticks, TICKS_PER_BEAT);
    }
  }
});

test("patterns have at least two notes and no rests inside beamed groups", () => {
  for (let i = 0; i < 20000; i++) {
    const els = generatePattern().elements;
    assert.ok(els.filter((e) => !e.isRest).length >= 2);
    assert.ok(els.every((e) => !(e.isRest && e.groupId != null)));
  }
});

test("expectedOnsetsMs skips rests and converts ticks to ms", () => {
  const onsets = expectedOnsetsMs(
    {
      elements: [
        { kind: "quarter", ticks: 24, startTick: 0, isRest: false },
        { kind: "quarter", ticks: 24, startTick: 24, isRest: true },
        { kind: "half", ticks: 48, startTick: 48, isRest: false },
      ],
    },
    600,
  );
  assert.deepEqual(onsets, [0, 1200]);
});

test("perfect taps score 100", () => {
  const r = matchTaps([0, 600, 1200, 1800], [0, 600, 1200, 1800]);
  assert.equal(r.score, 100);
  assert.equal(r.matched, 4);
  assert.equal(r.extraTaps, 0);
  assert.deepEqual(r.noteHit, [true, true, true, true]);
});

test("wrong taps count as extra even when tap count equals note count", () => {
  const r = matchTaps([0, 600, 1200, 1800], [0, 600, 900, 2100]);
  assert.equal(r.matched, 2);
  assert.equal(r.extraTaps, 2);
  assert.deepEqual(r.tapHit, [true, true, false, false]);
  assert.ok(r.score < 50);
});

test("matching is order-preserving and maximises hits in dense passages", () => {
  // Sextuplet onsets 100ms apart; a greedy nearest-tap search lets note 0
  // steal the tap meant for note 1.
  const expected = [0, 100, 200];
  const taps = [95, 205];
  const r = matchTaps(expected, taps);
  assert.equal(r.matched, 2);
  assert.deepEqual(r.tapHit, [true, true]);
  assert.equal(r.avgErrorMs, 5);
});

test("a dropped note plus a stray tap cannot shift taps onto neighbours", () => {
  // Sextuplets 100ms apart: the player skips note 0 and adds a stray tap
  // early. With a fixed ±180ms window every tap could slide one note left.
  const expected = [0, 100, 200, 300, 400, 500];
  const taps = [-150, 100, 200, 300, 400, 500];
  const r = matchTaps(expected, taps);
  assert.equal(r.matched, 5);
  assert.deepEqual(r.noteHit, [false, true, true, true, true, true]);
  assert.deepEqual(r.tapHit, [false, true, true, true, true, true]);
  assert.equal(r.avgErrorMs, 0);
});

test("note windows shrink to half the gap to neighbours", () => {
  assert.deepEqual(noteWindowsMs([0, 100, 600, 2000]), [50, 50, 180, 180]);
  assert.deepEqual(noteWindowsMs([1200]), [180]);
});

test("taps outside the window do not match", () => {
  const r = matchTaps([0], [181]);
  assert.equal(r.matched, 0);
  assert.equal(r.extraTaps, 1);
  assert.equal(r.score, 0);
});

test("tapHit follows the caller's tap order even if taps are unsorted", () => {
  const r = matchTaps([0, 600], [600, 0, 1500]);
  assert.deepEqual(r.tapHit, [true, true, false]);
});

test("no taps scores 0", () => {
  const r = matchTaps([0, 600], []);
  assert.equal(r.score, 0);
  assert.equal(r.matched, 0);
});
