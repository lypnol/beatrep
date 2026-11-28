/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_RATE, buildClickTrack } from "../src/clicktrack.ts";

const sampleAt = (bytes: Uint8Array, i: number) => new DataView(bytes.buffer).getInt16(44 + i * 2, true);

test("loop is a whole number of bars and at least 8 seconds", () => {
  for (const [bpm, beats] of [[100, 4], [60, 3], [160, 2], [50, 4]] as const) {
    const t = buildClickTrack(bpm, beats);
    const barMs = (60000 / bpm) * beats;
    const bars = t.loopMs / barMs;
    assert.ok(Math.abs(bars - Math.round(bars)) < 1e-3, `${bpm}/${beats}: ${bars} bars`);
    assert.ok(t.loopMs >= 8000);
    assert.equal(t.bytes.length, 44 + Math.round((t.loopMs * SAMPLE_RATE) / 1000) * 2);
  }
});

test("clicks start exactly on each beat; silence just before", () => {
  const t = buildClickTrack(120, 3); // 500ms beats
  for (let b = 0; b < 6; b++) {
    const at = Math.round((SAMPLE_RATE * b * 500) / 1000);
    // sin starts at 0; a few samples in it must be clearly audible
    assert.ok(Math.abs(sampleAt(t.bytes, at + 3)) > 1000, `beat ${b}`);
    if (b > 0) assert.equal(sampleAt(t.bytes, at - 5), 0);
  }
});

test("the downbeat click is accented (louder)", () => {
  const t = buildClickTrack(100, 4);
  const peak = (from: number) => {
    let m = 0;
    for (let i = from; i < from + 200; i++) m = Math.max(m, Math.abs(sampleAt(t.bytes, i)));
    return m;
  };
  const beat = Math.round((SAMPLE_RATE * 600) / 1000);
  assert.ok(peak(0) > peak(beat) * 1.2);
});
