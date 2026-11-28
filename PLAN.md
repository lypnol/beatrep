# beatrep — rhythm practice app

> Original build plan, kept for history. The implementation has since diverged
> (e.g. pre-rendered click track as the clock, no separate score phase, SVG
> notation). See `LOG.md` for the current state, fixes and next steps.

A one-page React Native (Expo) app for musicians to practice rhythm patterns.
Colors mirror the sibling `onetuner` project (dark theme `#0a0a0f` bg, `#4ade80` accent).

## Progress

- [x] Step 1: Initialize Expo TypeScript project (`create-expo-app blank-typescript`)
- [x] Step 2: Configure `app.json` — iOS bundle `com.ayoubsbai.beatrep`, dark theme, bg `#0a0a0f`
- [x] Step 3: Minimal placeholder `App.tsx` with onetuner color palette
- [x] Step 4: Run on device via Expo Go — verified
- [ ] Step 5: Rhythm practice game (see spec below)

## Color reference (onetuner dark theme)

- bg `#0a0a0f`
- text `#ffffff`
- subtle `#ccc`
- accent `#4ade80`
- error `#ff6666`

---

## Feature: Rhythm practice game

### Constraints

- Must run in **Expo Go** (no custom native modules) — so audio via `expo-audio`, not `react-native-audio-api`.
- One page, dark UI, centered layout.
- Tempo: fixed **100 BPM, 4/4** → 600 ms per beat, 2400 ms per bar.

### High-level flow

```
[Menu]  ─Start→  [Count-in bar]  ─→  Round loop
                                      │
                                      ├─ Bar R1 "Ready": pattern shown, circle dim
                                      ├─ Bar R2 "Tap":   circle lit, record taps
                                      ├─ Bar R3 "Score": match %, new pattern generated
                                      └─ loop ─→ R1 of next round
```

Stop button (top-left) at any time → fade back to Menu, kill metronome.

### State machine (single `mode` enum)

- `menu`
- `countin` (4 beats, number 1–4 animates in/out; only before first round)
- `ready` (bar 1 of round: pattern shown, "Ready" circle)
- `tap` (bar 2: "Tap" circle lit, taps recorded)
- `score` (bar 3: match % displayed while metronome keeps ticking; at end, generate next pattern, go back to `ready`)

Each transition is a 150–200 ms cross-fade.

### Metronome / scheduler

A single master tick loop runs as long as we are not in `menu`:

- `startTime = performance.now()`, beat index `b = 0`.
- Schedule next beat at `startTime + b * 600 ms` using `setTimeout` with drift correction (`nextAt - now`).
- On each tick:
  1. Play click (accented on beat 0 of bar).
  2. Advance `b`, recompute `barIndex = floor(b / 4)`, `beatInBar = b % 4`.
  3. Drive state transitions based on `barIndex` within current phase.
- Scheduler lives in `useEffect` keyed to `mode !== 'menu'`; cleanup stops all pending timeouts and audio.

### Click sound

- Two bundled WAV files under `assets/sounds/`:
  - `click.wav` (soft)
  - `click-accent.wav` (louder/brighter, used on beat 1)
- Preload both via `expo-audio` on mount. Play without awaiting.
- WAVs generated offline via a tiny Node script (PCM sine burst with fast exponential decay, ~40 ms, 44.1 kHz mono 16-bit).

### Pattern generator (`src/rhythm.ts`)

Goal: random 4-beat pattern composed of notes and rests.

Internal resolution: **24 ticks per beat**, 96 ticks per bar (LCM of 2, 3, 4, 6, 8).

Element types with tick durations:

| Element           | Ticks | Notes                          |
|-------------------|-------|--------------------------------|
| whole             | 96    | spans whole bar                |
| half              | 48    |                                |
| quarter           | 24    |                                |
| dotted quarter    | 36    |                                |
| eighth            | 12    |                                |
| dotted eighth     | 18    |                                |
| sixteenth         | 6     |                                |
| triplet eighth    | 8     | 3 per beat, grouped            |
| sextuplet         | 4     | 6 per beat, grouped            |

Generation algorithm (greedy beat-by-beat):

```
remaining = 96
while remaining > 0:
  if remaining >= 96 and rand < 0.05: emit whole
  elif remaining >= 48 and rand < 0.15: emit half
  else: fill one beat (24 ticks) by picking a sub-pattern:
        [quarter] | [eighth, eighth] | [sixteenth×4]
        [triplet] | [sextuplet]      | [dotted-eighth, sixteenth]
each element: 70% note, 30% rest
```

Safety: ensure at least one note in bar 2 (the tap bar); regenerate if all rests.

Output: `Pattern = { elements: Element[] }` where each element has `{ startTick, ticks, isRest, group?: 'triplet' | 'sextuplet' }`.

Helper: `expectedOnsetsMs(pattern, beatMs)` → list of onset times (ms) for non-rest elements, relative to bar start.

### Notation rendering (`src/notation.tsx`)

Render a single horizontal row, centered, using **Unicode music glyphs** in `<Text>`:

- 𝅝 whole, 𝅗𝅥 half, 𝅘𝅥 quarter, 𝅘𝅥𝅮 eighth, 𝅘𝅥𝅯 sixteenth
- 𝄻 whole rest, 𝄼 half rest, 𝄽 quarter rest, 𝄾 eighth rest, 𝄿 sixteenth rest
- Dotted: append "·"
- Triplet / sextuplet: wrap group in a `View`, small "3" / "6" label centered above

Elements are laid out with widths proportional to their tick duration, so the horizontal position maps to musical time. This doubles as the "playhead" reference.

**Fallback:** if iOS system font doesn't render SMP glyphs cleanly, pivot to `react-native-svg` and draw basic noteheads + stems. Decide after first run.

### Tap matching

- In `tap` phase, record `taps: number[]` as `performance.now() - barStart` ms.
- Expected onsets: `expectedOnsetsMs(pattern, 600)` (only non-rest elements in the bar).
- Matching (greedy): for each expected onset, find closest unused tap within **±150 ms** window. If found → match with error `|t - e|`.
- Score components:
  - `hitRate = matched / expected`
  - `timingPenalty = avg(error) / 150` (0 = perfect, 1 = worst in window)
  - `extraPenalty = max(0, taps.length - expected) * 0.1`
  - `match = clamp(0, 100, 100 * hitRate * (1 - 0.5 * timingPenalty) - 100 * extraPenalty)`
- If expected is empty (shouldn't happen after safety check), match = 100.

### Score aggregation

- `totalMatch = running average of all round matches`
- Displayed as an animated progress bar across the top (bar width 70% of screen). Width animates to `totalMatch%` over 300 ms whenever updated.

### Layout

```
┌──────────────────────────────────────────┐
│ [Stop]   ████████░░░░░░░  72%            │ ← top row (only when playing)
│                                          │
│                                          │
│         ♩  ♫  𝄽  ♬𝄻  ♩                  │ ← notation (centered)
│                                          │
│                                          │
│              ( Tap / 93% )               │ ← circle button
│                                          │
└──────────────────────────────────────────┘
```

Menu mode: only the centered Start button is visible.

### Animations

- All transitions via `Animated` + `useNativeDriver: true`.
- 150–200 ms fade durations.
- Circle ripple: on tap, spawn an `Animated.Value` that animates scale 1→1.8 and opacity 0.6→0 over 400 ms, rendered as an absolutely-positioned ring behind the circle. Keep a small pool of 4 ripples to allow overlap.
- Circle pulse on each metronome beat during `tap` bar: subtle scale 1→1.05→1 (150 ms).
- Countdown numbers: fade-in 100 ms, hold 400 ms, fade-out 100 ms per beat.
- Pattern reveal: fade-in as `ready` bar starts.
- Score number: fade/pop in when entering `score` phase.

### File layout

```
App.tsx                  ← screen + state machine + scheduler hook
src/rhythm.ts            ← pattern generator, matching, types
src/notation.tsx         ← <Notation pattern={...} />
src/metronome.ts         ← useMetronome hook (scheduler + click playback)
src/sounds.ts            ← expo-audio preload + play helpers
assets/sounds/click.wav
assets/sounds/click-accent.wav
scripts/gen-clicks.mjs   ← one-off WAV generator (run manually)
```

### Dependencies to add

- `expo-audio`

That's it — everything else is stdlib / existing RN.

### Implementation steps

1. [ ] Add `expo-audio` via `npx expo install expo-audio`.
2. [ ] Write `scripts/gen-clicks.mjs`, run it, commit `click.wav` + `click-accent.wav`.
3. [ ] `src/sounds.ts` — preload and `playClick(accent: boolean)`.
4. [ ] `src/rhythm.ts` — types, generator, `expectedOnsetsMs`, `matchTaps`.
5. [ ] `src/notation.tsx` — Unicode-glyph renderer with proportional widths.
6. [ ] `src/metronome.ts` — `useMetronome({ bpm, onBeat, running })` hook with drift-corrected scheduler.
7. [ ] `App.tsx` — state machine, menu view, game view, animations, stop/start.
8. [ ] Validate on device: notation glyphs render → if not, pivot to SVG.
9. [ ] Tuning pass: timing windows, animation durations, click volume.

### Open risks

- **Expo Go + audio latency**: `expo-audio` has ~20–60 ms playback lag on iOS. Since this is a practice tool not a recording tool, fine — but calibrate the tap-window tolerance accordingly (±150 ms is comfortable).
- **Unicode music glyphs in RN `<Text>`**: may not render on all iOS versions. Step 8 decides fallback.
- **JS timer drift**: mitigated by drift-corrected `setTimeout` loop anchored to `performance.now()`.
