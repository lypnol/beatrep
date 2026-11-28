/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LEVELS,
  TICKS_PER_BEAT,
  combineResults,
  expectedOnsetsMs,
  generateBar,
  generatePhrase,
  isValidBar,
  matchTaps,
  noteWindowsMs,
} from "../src/rhythm.ts";

const METERS = [2, 3, 4];

test("bars fill exactly their meter at every level", () => {
  for (const beats of METERS)
    for (const level of LEVELS)
      for (let i = 0; i < 3000; i++) {
        const p = generateBar(beats, level);
        assert.ok(isValidBar(p), JSON.stringify(p));
        assert.equal(p.beats, beats);
      }
});

test("groups start on a beat and last exactly one beat", () => {
  for (const beats of METERS)
    for (const level of LEVELS)
      for (let i = 0; i < 2000; i++) {
        const groups = new Map<number, { start: number; ticks: number }>();
        for (const el of generateBar(beats, level).elements) {
          if (el.groupId == null) continue;
          const g = groups.get(el.groupId);
          if (g) g.ticks += el.ticks;
          else groups.set(el.groupId, { start: el.startTick, ticks: el.ticks });
        }
        for (const g of groups.values()) {
          assert.equal(g.start % TICKS_PER_BEAT, 0);
          assert.equal(g.ticks, TICKS_PER_BEAT);
        }
      }
});

test("levels only use their vocabulary", () => {
  const kindsAt = (level: 1 | 2 | 3 | 4 | 5) => {
    const kinds = new Set<string>();
    for (let i = 0; i < 4000; i++) for (const el of generateBar(4, level).elements) kinds.add(el.kind);
    return kinds;
  };
  const l1 = kindsAt(1);
  assert.ok(!l1.has("eighth") && !l1.has("sixteenth") && !l1.has("triplet-eighth"));
  const l2 = kindsAt(2);
  assert.ok(l2.has("eighth") && !l2.has("sixteenth"));
  const l3 = kindsAt(3);
  assert.ok(l3.has("sixteenth") && !l3.has("dotted-eighth") && !l3.has("triplet-eighth"));
  const l4 = kindsAt(4);
  assert.ok(l4.has("dotted-eighth") && l4.has("dotted-quarter") && !l4.has("triplet-eighth"));
  const l5 = kindsAt(5);
  assert.ok(l5.has("triplet-eighth") && l5.has("sextuplet"));
});

test("in 4/4, two-beat values never start on beats 2 or 4", () => {
  for (let i = 0; i < 4000; i++)
    for (const el of generateBar(4, 4).elements)
      if (el.ticks >= 36 && el.ticks <= 48) assert.equal((el.startTick / TICKS_PER_BEAT) % 2, 0);
});

test("phrases have the requested bars and at least two notes", () => {
  for (let i = 0; i < 2000; i++) {
    const ph = generatePhrase(2, 3, 1);
    assert.equal(ph.length, 2);
    assert.ok(ph.flatMap((b) => b.elements).filter((el) => !el.isRest).length >= 2);
  }
});

test("expectedOnsetsMs skips rests and converts ticks to ms", () => {
  const onsets = expectedOnsetsMs(
    {
      beats: 4,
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
  assert.deepEqual(r.noteErrorMs, [0, 0, 0, 0]);
});

test("signed errors show rushing and dragging", () => {
  const rush = matchTaps([0, 600, 1200], [-30, 570, 1170]);
  assert.equal(rush.meanSignedErrorMs, -30);
  assert.equal(rush.avgErrorMs, 30);
  const drag = matchTaps([0, 600], [40, 650]);
  assert.equal(drag.meanSignedErrorMs, 45);
});

test("wrong taps count as extra even when tap count equals note count", () => {
  const r = matchTaps([0, 600, 1200, 1800], [0, 600, 900, 2100]);
  assert.equal(r.matched, 2);
  assert.equal(r.extraTaps, 2);
  assert.deepEqual(r.tapHit, [true, true, false, false]);
  assert.deepEqual(r.noteErrorMs, [0, 0, null, null]);
});

test("matching is order-preserving in dense passages", () => {
  const r = matchTaps([0, 100, 200], [95, 205]);
  assert.equal(r.matched, 2);
  assert.deepEqual(r.noteErrorMs, [null, -5, 5]);
});

test("a dropped note plus a stray tap cannot shift taps onto neighbours", () => {
  const r = matchTaps([0, 100, 200, 300, 400, 500], [-150, 100, 200, 300, 400, 500]);
  assert.equal(r.matched, 5);
  assert.deepEqual(r.tapHit, [false, true, true, true, true, true]);
});

test("note windows shrink to half the gap to neighbours", () => {
  assert.deepEqual(noteWindowsMs([0, 100, 600, 2000]), [50, 50, 180, 180]);
});

test("explicit windows override the defaults", () => {
  assert.equal(matchTaps([0], [100], [50]).matched, 0);
  assert.equal(matchTaps([0], [100]).matched, 1);
});

test("combineResults aggregates bars like one attempt", () => {
  const a = matchTaps([0, 600], [10, 610]);
  const b = matchTaps([0, 600], [-20, 900]);
  const t = combineResults([a, b]);
  assert.equal(t.matched, 3);
  assert.equal(t.expected, 4);
  assert.equal(t.extraTaps, 1);
  assert.equal(t.avgErrorMs, Math.round((10 + 10 + 20) / 3));
  assert.equal(t.meanSignedErrorMs, 0);
});
