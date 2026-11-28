import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { buildClickTrack } from "./clicktrack";

// The metronome is a synthesised click track for the chosen tempo/meter,
// played on a loop. Its playback position IS the clock everything else is
// synced to, so clicks, countdown, cursor and tap timing can never drift.

let player: AudioPlayer | null = null;
let playerKey = "";
let loopMs = 0;
let beatMs = 600;
let playing = false;
let audioModeSet = false;

// Monotonic position in the click track: loops * loopMs + currentTime.
let loopCount = 0;
let lastCt = 0;
// Absolute track position (ms) of global beat 0 for the current run.
let originMs = 0;

async function trackUri(bpm: number, beatsPerBar: number): Promise<string> {
  const track = buildClickTrack(bpm, beatsPerBar);
  loopMs = track.loopMs;
  beatMs = track.beatMs;
  if (Platform.OS === "web") {
    return URL.createObjectURL(new Blob([track.bytes as BlobPart], { type: "audio/wav" }));
  }
  // Bump the version when the synthesis changes, so stale cached files are not reused.
  const file = new File(Paths.cache, `click-v1-${bpm}-${beatsPerBar}.wav`);
  if (!file.exists) {
    file.create({ overwrite: true });
    await file.write(track.bytes);
  }
  return file.uri;
}

/** Prepares (or reuses) the click track for this tempo/meter and waits until it can play. */
export async function prepareMetronome(bpm: number, beatsPerBar: number) {
  if (!audioModeSet) {
    audioModeSet = true;
    setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: false,
    }).catch(() => {});
  }
  const key = `${bpm}/${beatsPerBar}`;
  if (player && key === playerKey) return;
  stopMetronome();
  player?.remove();
  player = createAudioPlayer({ uri: await trackUri(bpm, beatsPerBar) });
  player.loop = true;
  playerKey = key;
  loopCount = 0;
  lastCt = 0;
  for (let i = 0; i < 100 && !player.isLoaded; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
}

function readTrackMs(): number {
  if (!player) return 0;
  const ct = player.currentTime * 1000;
  // Detect loop wrap (the player jumps back to 0 at the end of the file).
  if (ct + 500 < lastCt) loopCount++;
  lastCt = ct;
  return loopCount * loopMs + ct;
}

// Starts (resumes) the click track. We deliberately do NOT seek back to 0:
// expo-audio's seekTo() is async while play() is sync, so play() runs before
// the seek lands and currentTime briefly reports the old position, then jumps
// backwards — which looked like a burst of beats. Instead we resume where we
// paused and declare the next click in the track to be beat 0.
export function startMetronome() {
  if (!player) return;
  const pos = readTrackMs();
  originMs = Math.ceil((pos - 5) / beatMs) * beatMs;
  player.play();
  playing = true;
}

export function stopMetronome() {
  playing = false;
  player?.pause();
}

/** Milliseconds since global beat 0 of the current run (negative before it). */
export function getMetronomeTime(): number {
  if (!playing || !player) return 0;
  return readTrackMs() - originMs;
}

export function isMetronomePlaying(): boolean {
  return playing;
}
