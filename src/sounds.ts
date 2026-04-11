import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from "expo-audio";

const barSource = require("../assets/sounds/bar-100bpm.wav");

let barPlayer: AudioPlayer | null = null;
let startMs = 0;
let playing = false;
let initialized = false;

export async function initSounds() {
  if (initialized) return;
  initialized = true;

  // Sync: create the player immediately so startMetronome works even if
  // setAudioModeAsync resolves later.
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
  startMs = Date.now();
  playing = true;
}

export function stopMetronome() {
  if (barPlayer) barPlayer.pause();
  playing = false;
}

// Absolute elapsed time (ms) since the metronome last started.
// Anchored to JS wall-clock; actual audio drives the sound, JS just
// computes which beat we *should* be showing now.
export function getMetronomeTime(): number {
  if (!playing) return 0;
  return Date.now() - startMs;
}
