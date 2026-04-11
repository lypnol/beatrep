import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";

const clickSource = require("../assets/sounds/click.wav");
const accentSource = require("../assets/sounds/click-accent.wav");

type PoolEntry = { player: AudioPlayer };

// Keep a small pool of players per sound so rapid-fire clicks don't collide.
const POOL_SIZE = 4;

let clickPool: PoolEntry[] = [];
let accentPool: PoolEntry[] = [];
let clickIdx = 0;
let accentIdx = 0;
let initialized = false;

export async function initSounds() {
  if (initialized) return;
  initialized = true;

  await setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    shouldPlayInBackground: false,
  });

  for (let i = 0; i < POOL_SIZE; i++) {
    clickPool.push({ player: createAudioPlayer(clickSource) });
    accentPool.push({ player: createAudioPlayer(accentSource) });
  }
}

export function playClick(accent: boolean) {
  if (!initialized) return;
  const pool = accent ? accentPool : clickPool;
  const idx = accent ? accentIdx++ % POOL_SIZE : clickIdx++ % POOL_SIZE;
  const { player } = pool[idx];
  try {
    player.seekTo(0);
    player.play();
  } catch {
    // ignore
  }
}

export function disposeSounds() {
  for (const { player } of clickPool) player.release();
  for (const { player } of accentPool) player.release();
  clickPool = [];
  accentPool = [];
  initialized = false;
}
