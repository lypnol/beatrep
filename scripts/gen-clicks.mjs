// One-off generator: writes WAV files used by the app.
// Run with: node scripts/gen-clicks.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;

function makeClick({ durationSamples, freq, decay, amp = 0.9 }) {
  const out = new Float32Array(durationSamples);
  for (let i = 0; i < durationSamples; i++) {
    const t = i / SR;
    const env = Math.exp(-t * decay);
    out[i] = Math.sin(2 * Math.PI * freq * t) * env * amp;
  }
  return out;
}

function writeWav(path, samples) {
  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = s * 32767;
  }
  const byteLen = int16.length * 2;
  const buf = Buffer.alloc(44 + byteLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + byteLen, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(byteLen, 40);
  for (let i = 0; i < int16.length; i++) buf.writeInt16LE(int16[i], 44 + i * 2);
  writeFileSync(path, buf);
  console.log("wrote", path, `(${buf.length} bytes)`);
}

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "..", "assets", "sounds");
mkdirSync(outDir, { recursive: true });

const BPM = 100;
const BEAT_MS = 60000 / BPM;
const BAR_MS = BEAT_MS * 4;

// Click envelopes — short, punchy
const clickLen = Math.floor((SR * 55) / 1000);
const accentClick = makeClick({
  durationSamples: clickLen,
  freq: 1800,
  decay: 70,
  amp: 1.0,
});
const softClick = makeClick({
  durationSamples: clickLen,
  freq: 1000,
  decay: 80,
  amp: 0.75,
});

// --- Single-bar loop (used for the metronome itself) ----------------
// 4 beats with accent on beat 1, perfectly silent between clicks so
// looping sits exactly on beat 1 of the next bar.
const barLen = Math.floor((SR * BAR_MS) / 1000);
const bar = new Float32Array(barLen);
for (let beat = 0; beat < 4; beat++) {
  const startSample = Math.floor((SR * beat * BEAT_MS) / 1000);
  const click = beat === 0 ? accentClick : softClick;
  for (let i = 0; i < click.length && startSample + i < barLen; i++) {
    bar[startSample + i] += click[i];
  }
}
writeWav(resolve(outDir, "bar-100bpm.wav"), bar);

// Legacy single clicks (kept for possible UI cues — small files, fine)
writeWav(resolve(outDir, "click.wav"), softClick);
writeWav(resolve(outDir, "click-accent.wav"), accentClick);
