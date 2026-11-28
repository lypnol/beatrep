// Synthesises a looping metronome click track as a WAV file in memory.
// Clicks sit at exact multiples of the beat in the file, so the player's
// playback position is a sample-accurate clock for any tempo and meter.

export const SAMPLE_RATE = 22050;
const CLICK_MS = 55;
const MIN_LOOP_MS = 8000; // long loops = fewer wraps for the clock to track

export type ClickTrack = { bytes: Uint8Array; loopMs: number; beatMs: number };

function click(freq: number, decay: number, amp: number): Float32Array {
  const n = Math.floor((SAMPLE_RATE * CLICK_MS) / 1000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    out[i] = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * decay) * amp;
  }
  return out;
}

const ACCENT = click(1800, 70, 1.0);
const NORMAL = click(1000, 80, 0.75);

export function buildClickTrack(bpm: number, beatsPerBar: number): ClickTrack {
  const beatMs = 60000 / bpm;
  const barMs = beatMs * beatsPerBar;
  const bars = Math.max(1, Math.ceil(MIN_LOOP_MS / barMs));
  const beats = bars * beatsPerBar;
  const samples = Math.round((SAMPLE_RATE * beats * beatMs) / 1000);

  const pcm = new Int16Array(samples);
  for (let b = 0; b < beats; b++) {
    const start = Math.round((SAMPLE_RATE * b * beatMs) / 1000);
    const c = b % beatsPerBar === 0 ? ACCENT : NORMAL;
    for (let i = 0; i < c.length && start + i < samples; i++) {
      pcm[start + i] = Math.round(Math.max(-1, Math.min(1, c[i])) * 32767);
    }
  }

  const bytes = new Uint8Array(44 + samples * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, SAMPLE_RATE, true);
  v.setUint32(28, SAMPLE_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) v.setInt16(44 + i * 2, pcm[i], true);

  return { bytes, loopMs: (samples / SAMPLE_RATE) * 1000, beatMs };
}
