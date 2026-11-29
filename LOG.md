# Work log

## 2026-11-28 — review, test & bug-fix pass

Picked up the previous agent's rhythm sight-reading app (Expo SDK 54 / RN 0.81,
`expo-audio`, `react-native-svg`, Bravura font). Read every source file plus
`expo-audio`'s native iOS implementation (to understand the audio clock), then
tested in three ways:

1. **Typecheck**: `npm run typecheck`. Note: `node_modules` was broken on
   arrival (`tsc.js` missing), so I ran `npm ci` to fix it.
2. **Unit tests** (new): `npm test`, which runs Node's built-in test runner on
   `tests/*.test.ts` with no extra dependencies. 18 tests cover the generator,
   tap matching and round timing.
3. **End-to-end** (new): `scripts/e2e-web.mjs` drives a web export in
   headless Chrome over the DevTools protocol, using the real audio clock and
   touch events. It plays rounds (no taps / on time / sloppy), presses Next,
   then Stop→Start, and checks the scores, hit/miss colouring and the
   countdown cadence. It passed 3/3 runs on different random patterns.

### Bugs found and fixed

| # | Severity | Bug | Fix |
|---|----------|-----|-----|
| 1 | High | **18% of generated bars overflowed 4/4** (up to 108/96 ticks). A dotted quarter put everything after it half a beat off, so the last unit spilled past the bar. Those notes were unplayable and stretched the notation. 13% of patterns also started beamed/tuplet groups off the beat. | Dotted quarter is now always emitted as dotted quarter + eighth (2 beats). Every unit is whole beats and starts on a beat. `generatePattern` validates the result. Tested over 20k patterns. |
| 2 | High | **Restart race in the metronome clock (iOS).** `startMetronome` called `seekTo(0)` then `play()`. In expo-audio, `seekTo` is an *async* native function and `play` is *sync*, so playback resumed from the old position, and `currentTime` then jumped back to 0. The poller saw the old position as dozens of elapsed beats, and the wrap detector saw the jump back as a loop wrap (+38.4 s). The likely result after **Next** or **Stop→Start** is a burst of instant 0% rounds. This is inferred from the native source; I could not run it on a device. | Never seek: resume where the track paused and declare the next click to be beat 0. **Next** no longer restarts audio at all; it re-anchors the round to the next click. |
| 3 | High | **Taps were timed on finger release.** `Pressable.onPress` fires on touch-up, adding a variable ~50–150 ms, and it ignores a second finger while the first is down. | The tap circle uses `onTouchStart`. |
| 4 | High | **Notation didn't line up with time.** Notes were centred in cells sized by duration, so the cursor reached each note half a duration late. Short notes were also drawn wider than their cells and overlapped their neighbours. | Notation is redrawn as one SVG with every notehead at its onset. Notation and timeline share `tickToX`, so the playhead crosses each notehead exactly on time. |
| 5 | Medium | **Wrong taps weren't penalised** when the tap count equalled the note count (extra = taps − expected, not taps − matched). | Extra = unmatched taps. |
| 6 | Medium | **Greedy matching stole taps** in dense passages. Separately, the e2e run showed that a fixed ±180 ms window is wider than sextuplet spacing (100 ms): a dropped note plus a stray tap still scored 13/13 "hits" because every tap slid onto its neighbour. | Optimal order-preserving matching (DP), and each note's window is capped at half the gap to its neighbours (`noteWindowsMs`). |
| 7 | Medium | **Late taps on the last notes were cut off.** Scoring ran exactly on the bar line, so a sixteenth at 2250 ms tapped 160 ms late was lost. | `RoundTracker` keeps a 180 ms late-grace window after the bar before scoring. Early pickup taps (up to 1 beat before) were already allowed. |
| 8 | Medium | **Round phases were counted, not derived.** `phaseBeatsRef++` per callback meant any late, missed or doubled beat callback desynced the ready/tap phases for good. | Phase is derived from `globalBeat − roundStartBeat` (`src/session.ts`, unit-tested). |
| 9 | Medium | **Black screen forever if the font fails to load.** `App` waited on `fontsLoaded` only. Found on web, where Chrome rejects `BravuraText.otf` (bad cmap table). | Render on `fontsLoaded \|\| fontError`. Only rest glyphs degrade. |
| 10 | Low | Backgrounding the app paused the audio clock and left the game frozen mid-round. | Stop the session when `AppState` leaves `active`. |
| 11 | Low | Taps from the attempt just finished were dead code: `setDisplayTaps(taps)` was immediately overwritten by `[]`, so you never saw your result against the pattern. | During the ready bar the timeline shows the last attempt, with misses and stray taps in red. |
| 12 | Low | The per-round score was never shown, only the running average. | The result line shows `score% · hits · ±avg ms · extra taps`. |
| 13 | Low | **Next** was hidden until an attempt had been scored, so you couldn't skip a pattern for ~5 s after starting or pressing Next. | Next is always visible while playing. |
| 14 | Low | Dotted-eighth + sixteenth was drawn as two separate flagged notes. The tap-bar downbeat didn't pulse. A whole-note branch was dead code (always rejected by the 2-note minimum). | Beamed with a partial second beam. Pulse is driven from beat callbacks. Removed the dead branch. |

### Code changes

- `src/rhythm.ts`: generator fixed; `matchTaps` rewritten (DP + per-note windows, per-note/per-tap hit flags).
- `src/session.ts` (new): pure `RoundTracker`/`phaseOfBeat` (phases, tap routing, grace windows).
- `src/sounds.ts`: no-seek start with a beat-aligned origin.
- `src/metronome.ts`: simplified; no `restartKey`.
- `src/notation.tsx`: single-SVG proportional renderer with onset-aligned noteheads.
- `src/timeline.tsx`: shares the notation's x-mapping; hit/miss colours.
- `App.tsx`: rewired onto `RoundTracker`, plus `onTouchStart`, AppState handling, result display and the font fallback.
- `tests/`, `scripts/e2e-web.mjs`, and `npm test` / `npm run typecheck` scripts.

### Not verified (needs a device)

- iOS audio/visual sync and real tap latency. The web build uses HTML audio, not AVPlayer.
- Bravura rest glyph placement. Rests are now centred on their onset; the vertical style is unchanged from before.
- That the restart race (bug 2) reproduced on iOS before the fix. The new code avoids seeking either way.

### Proposed next steps

1. **Latency calibration** (highest value). Add a "tap along to 8 clicks" screen that measures the user's mean offset (output latency + touch latency + habit) and subtracts it from taps. Bluetooth headphones add ~150–250 ms, which no fixed window can absorb.
2. **Tempo control.** The click track is pre-rendered at 100 BPM, but `player.setPlaybackRate(rate)` with pitch correction would give 60–150 BPM for free. All timing is in track time, so only the displayed BPM and the ms windows need scaling.
3. **Listen mode.** Optionally play the pattern (e.g. a woodblock sample) during the ready bar, or as a "hear it" button after a miss.
4. **Difficulty levels / curriculum.** Weight the sub-pattern table per level (quarters/eighths → sixteenths → dotted → triplets → syncopation/ties across beats). Add ties and off-beat rests, which the generator can't produce yet.
5. **Multi-bar phrases** (2–4 bars) to train reading ahead, not just one bar.
6. **Persistence & progress.** Store per-pattern-type accuracy (AsyncStorage) and adapt the generator toward weak spots.
7. **Haptics** on the downbeat (`expo-haptics`) for silent practice.
8. **Use `nativeEvent.timestamp`** for taps, to remove JS-thread delay from tap times (needs mapping the native event clock to the audio clock).
9. **Run the e2e in CI.** Promote the web deps to devDependencies and run `npm test` + `scripts/e2e-web.mjs` on each push.

## 2026-11-28 — upgrade to Expo SDK 58

Testing on a device failed: Expo Go on iOS only supports the latest SDK (58),
and older Expo Go builds can't be installed on iOS. Upgraded with
`npx expo install expo@~58` + `--fix`: React Native 0.81 → 0.88, React 19.3,
`expo-audio` 1.1 → 58.

- `expo-audio` now loops gaplessly by queueing copies of the item on an
  `AVQueuePlayer`. `currentTime` still resets to 0 at each loop, so the clock's
  wrap detection is unchanged. The small gap at each loop is gone.
  `seekTo` is still async and `play` still sync, so the no-seek start remains
  necessary.
- Fixed fallout from the upgrade: `StyleSheet.absoluteFillObject` was removed;
  `app.json` keys `edgeToEdgeEnabled`, `newArchEnabled` and top-level `splash`
  were removed (splash moved to the `expo-splash-screen` plugin); added the
  `expo-asset` peer dependency and an explicit `@types/node`.
- `expo-doctor` 20/20, typecheck, 18 unit tests and the web e2e all pass.
- The gitignored `ios/` folder (from an earlier prebuild) is still on SDK 54.
  Run `npx expo prebuild --clean` before the next native build.

## 2026-11-28 — simpler practice loop

Small interaction improvements, deliberately minimal:

- **Tap anywhere.** Everything below the top bar is the tap pad, so you can
  keep your eyes on the notation instead of aiming at the circle. The circle
  is now just the visual (countdown, pulse, ripples).
- **Auto-advance.** A round scoring ≥85% (`AUTO_ADVANCE_SCORE`) moves to a new
  pattern without pressing Next. The result line says "new pattern". Below
  85%, the same pattern repeats with your last attempt marked on the
  timeline. Next still skips.
- **Session average.** The progress bar averages every round since Start;
  Next and auto-advance no longer reset it.
- **Screen stays awake** while playing (`expo-keep-awake`). Previously
  auto-lock paused the audio and ended the session.

The e2e test covers tapping outside the circle, auto-advance, and Next
keeping the average.

## 2026-11-28 — v2: graphics, modes, configuration

Goal: help users improve sight-reading of rhythm from a score. Rebuilt the app
around a pure session engine, with three modes, saved settings and engraved
notation.

### Exercise modes (`src/engine.ts`, unit-tested)

The engine schedules one-bar slots (ready or play) on the metronome's beat
grid. Modes are different schedules:
- **Practice**: ready P, play P, repeated; a new P once the score is ≥85%.
  During the next count-in, the last attempt is drawn on the notes.
- **Sight-read**: a new phrase every time, N phrases, then a summary.
- **Flow**: count-in, then N bars back to back. Shows the previous bar (with
  feedback), the current bar and the next bar, to train reading ahead.

Taps are absolute audio-clock times. Note windows are computed across bar
lines, so an early downbeat of the next bar or a late last note is credited
to the right bar. Bars are scored once their window closes.

### Rhythm vocabulary (`src/rhythm.ts`)

- Levels 1–5:
  1. Quarters, halves and rests.
  2. Eighths.
  3. Sixteenths, `e-s-s`, `s-s-e` and off-beat eighths.
  4. Dotted eighth and sixteenth, the reverse (sixteenth then dotted eighth),
     `s-e-s`, dotted quarter and eighth, and syncopated `e-q-e`.
  5. Triplets and sextuplets.

  Higher levels weight the new material up and the basics down.
- Meters 2/4, 3/4 and 4/4. Dotted halves and whole notes fill whole bars. In
  4/4, two-beat values start on beats 1 or 3 only.
- `matchTaps` also returns signed per-note errors, so the app can report
  rushing or dragging.

### Configuration (`src/settings.ts`, persisted with AsyncStorage)

- Tempo 40–160 BPM.
- Meter.
- Level.
- Phrase length (1 or 2 bars).
- Session length.
- Guides: full (playhead + beat ticks + live taps), cursor, or off.
- Tap-latency offset, with a **calibration screen** (tap with 16 clicks; the
  median offset is applied to all taps).

### Audio (`src/clicktrack.ts`, `src/sounds.ts`)

- The click track is synthesised in JS for any tempo and meter: a WAV loop of
  ≥8 s made of whole bars, with an accented downbeat. It's cached as a file
  (as a blob on web).
- The no-seek start (an origin aligned to the next click) is kept.
- Removed the bundled 100 BPM WAV and its generator script.

### Graphics (`src/notation.tsx`, `src/glyphs.ts`)

- Bravura SMuFL glyph outlines extracted to SVG path data
  (`scripts/extract-glyphs.mjs`), so notation renders identically everywhere
  with no font loading. `expo-font` was removed.
- One-line percussion staff: clef, time signature, barlines, noteheads, flags
  and rests.
- Beams are computed per group: primary beams, plus secondary beams across
  sixteenth runs or partial stubs.
- Tuplet numbers on triplets and sextuplets.
- Feedback on the notes: green (≤60 ms), amber with an early/late chevron,
  red for misses, and a ✕ for stray taps in the tap lane.
- The staff space adapts to the densest rhythm the level and meter can
  produce: 12 px for simple levels, smaller only when notes would collide.
- New menu (mode cards and a settings summary), settings screen, summary
  screen (score, notes hit, spread, tendency, per-bar chart, streak, advice)
  and calibration screen.

### Testing

- Unit tests: 24, covering levels × meters, vocabulary per level, signed
  errors, every engine mode, cross-bar pickups, skips, late taps, and the
  click-track sample positions.
- e2e (`scripts/e2e-web.mjs`, rewritten): it drives settings, practice
  (advance, repeat with feedback, Next, summary), a 5-phrase sight-read set of
  2-bar phrases, an 8-bar flow in 3/4 with guides off and one bar skipped, and
  calibration. All checks pass, with no page errors.
  - The test schedules taps from the engine's note times through a web-only
    hook (`window.__beatrep`).
  - Each tap is re-synced to the audio clock, because headless Chrome's fake
    audio device runs about 0.5% off wall time. On-time taps score 99–100%
    (±1–3 ms).
- `expo-doctor` 20/20.

### Not verified on a device yet

- Feel and latency of taps with the synthesised clicks on iOS.
- That writing the cached WAV with `expo-file-system` works in Expo Go. It's
  typechecked, and the web path uses a blob instead.

### Next steps

1. Listen mode: play the phrase (woodblock) during the count-in, or as a "hear
   it" button after a miss.
2. Silent-metronome option for play bars, to train the internal pulse. This
   needs round-aligned click tracks.
3. Progress over time: store session summaries and chart accuracy per level
   and per rhythm figure; adapt generation toward weak figures.
4. Ties across beats and bar lines, compound meters (6/8, 9/8), and eighth-note
   triplet rests.
5. Haptic downbeat (`expo-haptics`).
6. Landscape layout with 4-bar lines for longer reading.

## Fix: only the first tap showed (device report)

- Symptom: during a bar only the first tap appeared in the tap lane; later taps were invisible until the bar was scored.
- Cause: `Engine.tap()` pushed into the existing per-bar taps array, and `<Staff>` is wrapped in `memo`, so the prop's identity only changed on the first tap and the staff never redrew for the rest. Scoring read `engine.taps`, so it was unaffected.
- Fix: `tap()` now stores a new array every time. Added a regression test in `tests/engine.test.ts` (it fails without the fix). Unit tests (25) and the web e2e all pass.
