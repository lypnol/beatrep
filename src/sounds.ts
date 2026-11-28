import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from "expo-audio";

// The metronome is a pre-rendered 16-bar click track at 100 BPM, played on a
// loop. Its playback position IS the clock everything else is synced to, so
// clicks, countdown, cursor and tap timing can never drift apart.
const barSource = require("../assets/sounds/bar-100bpm.wav");

export const METRONOME_BPM = 100;
export const METRONOME_BEAT_MS = 60000 / METRONOME_BPM;
const LOOP_DURATION_MS = 38400; // 16 bars × 2400ms (64 beats, exact)

let barPlayer: AudioPlayer | null = null;
let playing = false;
let initialized = false;

// Monotonic position in the click track: loops * LOOP + currentTime.
let loopCount = 0;
let lastCt = 0;
// Absolute track position (ms) of global beat 0 for the current run.
let originMs = 0;

export async function initSounds() {
  if (initialized) return;
  initialized = true;

  barPlayer = createAudioPlayer(barSource);
  barPlayer.loop = true;

  setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    shouldPlayInBackground: false,
  }).catch(() => {});
}

function readTrackMs(): number {
  if (!barPlayer) return 0;
  const ct = barPlayer.currentTime * 1000;
  // Detect loop wrap (native player seeks back to 0 at end of file).
  if (ct + 500 < lastCt) loopCount++;
  lastCt = ct;
  return loopCount * LOOP_DURATION_MS + ct;
}

// Starts (resumes) the click track. We deliberately do NOT seek back to 0:
// expo-audio's seekTo() is async while play() is sync, so play() runs before
// the seek lands and currentTime briefly reports the old position, then jumps
// backwards. That jump looked like a loop wrap and fired dozens of beats at
// once (instant 0% rounds after Next / Stop→Start). Instead we resume where
// we paused and declare the next click in the track to be beat 0.
export function startMetronome() {
  if (!barPlayer) return;
  const pos = readTrackMs();
  // Clicks sit at exact multiples of the beat in the file. A small tolerance
  // treats "paused right on a click" as that click.
  originMs = Math.ceil((pos - 5) / METRONOME_BEAT_MS) * METRONOME_BEAT_MS;
  barPlayer.play();
  playing = true;
}

export function stopMetronome() {
  playing = false;
  if (barPlayer) barPlayer.pause();
}

// Milliseconds since global beat 0 of the current run, read from the native
// audio clock. Negative until the first click (at most one beat).
export function getMetronomeTime(): number {
  if (!playing || !barPlayer) return 0;
  return readTrackMs() - originMs;
}

export function isMetronomePlaying(): boolean {
  return playing;
}
