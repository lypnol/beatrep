import { Audio, InterruptionModeIOS, type AVPlaybackStatus } from "expo-av";

const barSource = require("../assets/sounds/bar-100bpm.wav");

// `expo-audio` (AVAudioEngine) has a small audible gap at loop points on
// iOS. `expo-av` uses AVAudioPlayer with numberOfLoops = -1 which is
// truly gapless, so we use it for the metronome loop even though it's
// deprecated in SDK 54.

let barSound: Audio.Sound | null = null;
let startMs = 0;
let playing = false;
let initialized = false;
let initPromise: Promise<void> | null = null;

export function initSounds(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      allowsRecordingIOS: false,
      staysActiveInBackground: false,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      shouldDuckAndroid: false,
    });
    const { sound } = await Audio.Sound.createAsync(barSource, {
      isLooping: true,
      shouldPlay: false,
      volume: 1.0,
    });
    barSound = sound;
    initialized = true;
  })();
  return initPromise;
}

export async function startMetronome() {
  if (!initialized) {
    await initSounds();
  }
  if (!barSound) return;
  await barSound.setStatusAsync({ positionMillis: 0, shouldPlay: true });
  startMs = Date.now();
  playing = true;
}

export async function stopMetronome() {
  playing = false;
  if (barSound) {
    try {
      await barSound.setStatusAsync({ shouldPlay: false });
    } catch {
      // ignore
    }
  }
}

export function getMetronomeTime(): number {
  if (!playing) return 0;
  return Date.now() - startMs;
}

export function isMetronomePlaying(): boolean {
  return playing;
}

// Silence an unused-import warning for AVPlaybackStatus in TS strict mode.
export type _AVStatus = AVPlaybackStatus;
