// One-off generator: writes assets/sounds/click.wav and click-accent.wav.
// Run with: node scripts/gen-clicks.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 44100;

function makeClick({ durationMs, freq, decay }) {
  const n = Math.floor((SR * durationMs) / 1000);
  const samples = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-t * decay);
    const s = Math.sin(2 * Math.PI * freq * t) * env;
    samples[i] = Math.max(-1, Math.min(1, s)) * 32767 * 0.9;
  }
  return samples;
}

function wavBuffer(samples) {
  const byteLen = samples.length * 2;
  const buf = Buffer.alloc(44 + byteLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + byteLen, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(byteLen, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "..", "assets", "sounds");
mkdirSync(outDir, { recursive: true });

const soft = makeClick({ durationMs: 50, freq: 1000, decay: 80 });
const accent = makeClick({ durationMs: 60, freq: 1600, decay: 70 });

writeFileSync(resolve(outDir, "click.wav"), wavBuffer(soft));
writeFileSync(resolve(outDir, "click-accent.wav"), wavBuffer(accent));

console.log("wrote", resolve(outDir, "click.wav"));
console.log("wrote", resolve(outDir, "click-accent.wav"));
