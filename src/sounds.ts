import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from "expo-audio";

const barSource = require("../assets/sounds/bar-100bpm.wav");

const LOOP_DURATION_MS = 38400; // 16 bars × 2400ms

let barPlayer: AudioPlayer | null = null;
let playing = false;
let initialized = false;
let loopCount = 0;
let lastCt = 0;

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

export function startMetronome() {
  if (!barPlayer) return;
  barPlayer.seekTo(0);
  barPlayer.play();
  loopCount = 0;
  lastCt = 0;
  playing = true;
}

export function stopMetronome() {
  playing = false;
  if (barPlayer) barPlayer.pause();
}

// Returns absolute time (ms) since metronome started, derived from the
// native audio player's currentTime. This stays perfectly synced with
// the audible clicks because it IS the audio clock.
export function getMetronomeTime(): number {
  if (!playing || !barPlayer) return 0;
  const ct = barPlayer.currentTime * 1000;
  // Detect loop wrap (currentTime resets to 0)
  if (ct + 500 < lastCt) {
    loopCount++;
  }
  lastCt = ct;
  return loopCount * LOOP_DURATION_MS + ct;
}

export function isMetronomePlaying(): boolean {
  return playing;
}
