import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Animated, AppState, Easing, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle as SvgCircle } from "react-native-svg";

import { Engine, type Row } from "../engine";
import { useMetronome } from "../metronome";
import { Staff, fitSpace, staffHeight } from "../notation";
import { type Totals, generatePhrase } from "../rhythm";
import { LENGTHS, MODE_INFO, type Settings } from "../settings";
import { getMetronomeTime, prepareMetronome } from "../sounds";
import { Button, C, STAFF_COLORS } from "../ui";

export type SessionSummary = Totals & { bars: number; barScores: number[]; settings: Settings };

const ADVANCE_SCORE = 85;
const CIRCLE = 120;
const ARC_R = CIRCLE / 2 - 2;
const ARC_LEN = 2 * Math.PI * ARC_R;
const AnimatedSvgCircle = Animated.createAnimatedComponent(SvgCircle);

export function tendency(meanSignedMs: number): string {
  if (Math.abs(meanSignedMs) < 10) return "on time";
  return meanSignedMs < 0 ? `rushing ${-meanSignedMs}ms` : `dragging ${meanSignedMs}ms`;
}

type Ripple = { id: number; anim: Animated.Value };

export function GameScreen({
  settings,
  onExit,
}: {
  settings: Settings;
  /** Called with the session summary (null if nothing was played). */
  onExit: (summary: SessionSummary | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const staffW = Math.min(screenW - 20, 560);
  const beatMs = 60000 / settings.bpm;
  const barMs = beatMs * settings.beatsPerBar;
  const space = fitSpace(staffW, settings.beatsPerBar, settings.level);

  const engine = useMemo(
    () =>
      new Engine({
        mode: settings.mode,
        beatsPerBar: settings.beatsPerBar,
        beatMs,
        phraseBars: settings.phraseBars,
        length: settings.mode === "practice" ? Infinity : LENGTHS[settings.mode][settings.length],
        advanceScore: ADVANCE_SCORE,
        makePhrase: (bars) => generatePhrase(bars, settings.beatsPerBar, settings.level),
      }),
    [settings, beatMs],
  );

  const [ready, setReady] = useState(false);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const exitedRef = useRef(false);

  const cursor = useRef(new Animated.Value(0)).current;
  const arc = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleId = useRef(0);

  const exit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    const t = engine.totals();
    onExit(t.bars > 0 ? { ...t, settings } : null);
  }, [engine, onExit, settings]);

  // Prepare the click track for this tempo/meter, then start.
  useEffect(() => {
    let alive = true;
    prepareMetronome(settings.bpm, settings.beatsPerBar).then(() => {
      if (!alive) return;
      engine.start(0);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [engine, settings.bpm, settings.beatsPerBar]);

  // Keep the screen on; stop when the app is backgrounded (audio pauses).
  useEffect(() => {
    activateKeepAwakeAsync("beatrep").catch(() => {});
    const sub = AppState.addEventListener("change", (s) => s !== "active" && exit());
    return () => {
      sub.remove();
      deactivateKeepAwake("beatrep").catch(() => {});
    };
  }, [exit]);

  // Web-only test hook (scripts/e2e-web.mjs).
  useEffect(() => {
    if (Platform.OS !== "web") return;
    (globalThis as Record<string, unknown>).__beatrep = { engine, now: getMetronomeTime };
  }, [engine]);

  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number }) => {
      engine.advanceTo(globalBeat);
      const slot = engine.slotAtBeat(globalBeat);
      if (slot?.kind === "play") {
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1.06, duration: 70, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 140, useNativeDriver: true }),
        ]).start();
      }
      rerender();
    },
    [engine, pulse],
  );

  useMetronome({ beatMs, running: ready, onBeat });

  // Frame loop on the audio clock: cursor, countdown ring, scoring, end.
  useEffect(() => {
    if (!ready) return;
    let raf: number;
    const tick = () => {
      const t = getMetronomeTime();
      if (engine.finalize(t)) rerender();
      if (engine.finished) {
        exit();
        return;
      }
      const slot = engine.slotAtBeat(Math.floor(t / beatMs));
      if (slot) {
        const frac = Math.min(Math.max((t - engine.slotStartMs(slot)) / barMs, 0), 1);
        cursor.setValue(frac);
        arc.setValue(slot.kind === "ready" ? frac * ARC_LEN : 0);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, engine, beatMs, barMs, cursor, arc, exit]);

  const handleTap = useCallback(() => {
    if (!ready) return;
    engine.tap(getMetronomeTime() - settings.tapOffsetMs);
    rerender();
    const id = rippleId.current++;
    const anim = new Animated.Value(0);
    setRipples((r) => [...r.slice(-5), { id, anim }]);
    Animated.timing(anim, { toValue: 1, duration: 450, easing: Easing.out(Easing.ease), useNativeDriver: true }).start(() =>
      setRipples((r) => r.filter((x) => x.id !== id)),
    );
  }, [ready, engine, settings.tapOffsetMs]);

  const handleNext = useCallback(() => {
    const beat = Math.floor(getMetronomeTime() / beatMs) + 1;
    engine.restartAt(beat);
    engine.advanceTo(beat);
    rerender();
  }, [engine, beatMs]);

  // ----- derive the view from the engine at the current audio time -----
  const t = ready ? getMetronomeTime() : 0;
  const beat = Math.floor(t / beatMs);
  const slot = ready ? engine.slotAtBeat(beat) : undefined;
  const rows: Row[] = ready ? engine.rows(t) : [];
  const beatInBar = slot ? beat - slot.startBeat : 0;
  const isPlay = slot?.kind === "play";
  const flow = settings.mode === "flow";
  const guides = settings.guides;

  const done = engine.completedAttempts;
  const lastAttempt = done[done.length - 1];
  const totals = engine.totals();

  let progress = "";
  if (settings.mode === "sightread") {
    progress = `Phrase ${Math.min(done.length + 1, LENGTHS.sightread[settings.length])} / ${LENGTHS.sightread[settings.length]}`;
  } else if (flow) {
    const n = LENGTHS.flow[settings.length];
    progress = `Bar ${Math.min(Math.max(totals.bars + (isPlay ? 1 : 0), 1), n)} / ${n}`;
  } else {
    progress = totals.bars ? `Session ${totals.score}%` : "Practice";
  }

  // Result line: last phrase (practice/sightread) or running total (flow).
  let resultLine: React.ReactNode = null;
  if (!flow && lastAttempt?.result && slot?.kind === "ready") {
    const r = lastAttempt.result;
    resultLine = (
      <Text style={styles.result} testID="result">
        <Text style={[styles.resultScore, { color: r.score >= ADVANCE_SCORE ? C.accent : r.score >= 60 ? C.amber : C.error }]}>
          {r.score}%
        </Text>
        {`   ${r.matched}/${r.expected} notes`}
        {r.matched ? ` · ±${r.avgErrorMs}ms · ${tendency(r.meanSignedErrorMs)}` : ""}
        {r.extraTaps ? ` · ${r.extraTaps} extra` : ""}
        {lastAttempt.advanced ? "  ·  new phrase ✓" : ""}
      </Text>
    );
  } else if (flow && totals.bars) {
    resultLine = (
      <Text style={styles.result} testID="result">
        <Text style={[styles.resultScore, { color: C.accent }]}>{totals.score}%</Text>
        {`   ±${totals.avgErrorMs}ms · ${tendency(totals.meanSignedErrorMs)}`}
      </Text>
    );
  }

  const label = !ready ? "…" : slot?.kind === "ready" ? String(settings.beatsPerBar - beatInBar) : isPlay ? String(beatInBar + 1) : "";
  const hint = !ready ? "" : slot?.kind === "ready" ? (flow ? "Read ahead…" : "Read the rhythm…") : isPlay ? "Tap anywhere" : "";

  return (
    <View style={styles.root}>
      {/* Top bar */}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Button label="✕" onPress={exit} style={styles.topBtn} testID="stop" />
        <View style={styles.topMid}>
          <Text style={styles.mode}>{MODE_INFO[settings.mode].title}</Text>
          <Text style={styles.progress} testID="progress">
            {progress}
          </Text>
        </View>
        {flow ? (
          <View style={styles.topBtn} />
        ) : (
          <Button label="Next" onPress={handleNext} style={styles.topBtn} testID="next" />
        )}
      </View>

      {/* Everything below the top bar is the tap pad. onTouchStart (not
          onPress) so taps register on touch-down, multi-finger included. */}
      <View style={styles.pad} onTouchStart={handleTap} testID="pad">
        <View style={styles.sheet}>
          {rows.map((row, i) => {
            const active = row.state === "active";
            // Playhead on the bar being played; with full guides it also
            // previews the first bar's tempo during the count-in.
            const showCursor =
              (active && guides !== "off") || (guides === "full" && slot?.kind === "ready" && i === 0);
            const liveTaps = guides === "full" || row.result;
            return (
              <View key={row.key} style={[styles.row, active && styles.rowActive]}>
                <Staff
                  pattern={row.pattern}
                  width={staffW}
                  colors={STAFF_COLORS}
                  showTimeSig={i === 0}
                  dim={flow && row.state === "done"}
                  result={row.result}
                  taps={liveTaps ? row.taps : undefined}
                  beatTicks={guides === "full"}
                  cursor={showCursor ? cursor : null}
                  barMs={barMs}
                  space={space}
                />
              </View>
            );
          })}
          {rows.length === 0 && <View style={{ height: staffHeight(space) }} />}
          <View style={styles.resultWrap}>{resultLine}</View>
        </View>

        <View style={[styles.circleWrap, { paddingBottom: insets.bottom + 28 }]}>
          <Animated.View style={[styles.circle, { transform: [{ scale: pulse }] }]}>
            {ripples.map((r) => (
              <Animated.View
                key={r.id}
                pointerEvents="none"
                style={[
                  styles.ripple,
                  {
                    opacity: r.anim.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
                    transform: [{ scale: r.anim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }],
                  },
                ]}
              />
            ))}
            <View style={[StyleSheet.absoluteFill, styles.circleFill, isPlay && styles.circleFillOn]} />
            {slot?.kind === "ready" && (
              <Svg width={CIRCLE} height={CIRCLE} style={StyleSheet.absoluteFill}>
                <AnimatedSvgCircle
                  cx={CIRCLE / 2}
                  cy={CIRCLE / 2}
                  r={ARC_R}
                  stroke={C.accent}
                  strokeWidth={2.5}
                  fill="none"
                  strokeDasharray={`${ARC_LEN}`}
                  strokeDashoffset={arc}
                  strokeLinecap="round"
                  rotation={-90}
                  origin={`${CIRCLE / 2}, ${CIRCLE / 2}`}
                />
              </Svg>
            )}
            <Text style={[styles.circleText, isPlay && { color: C.accent }]} testID="beat">
              {label}
            </Text>
          </Animated.View>
          <Text style={styles.hint}>{hint}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingBottom: 6, gap: 10 },
  topBtn: { minWidth: 64, paddingVertical: 8 },
  topMid: { flex: 1, alignItems: "center" },
  mode: { color: C.text, fontSize: 15, fontWeight: "700" },
  progress: { color: C.subtle, fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
  pad: { flex: 1 },
  sheet: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  row: { borderRadius: 14, paddingVertical: 4, paddingHorizontal: 0 },
  rowActive: { backgroundColor: "rgba(255,255,255,0.035)" },
  resultWrap: { minHeight: 40, justifyContent: "center", paddingHorizontal: 16 },
  result: { color: C.subtle, fontSize: 13, textAlign: "center" },
  resultScore: { fontSize: 18, fontWeight: "800" },
  circleWrap: { alignItems: "center" },
  circle: { width: CIRCLE, height: CIRCLE, alignItems: "center", justifyContent: "center" },
  circleFill: { borderRadius: CIRCLE / 2, backgroundColor: "rgba(255,255,255,0.03)" },
  circleFillOn: { borderWidth: 2, borderColor: C.accent, backgroundColor: C.accentFaint },
  ripple: {
    position: "absolute",
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderWidth: 2,
    borderColor: C.accent,
  },
  circleText: { color: C.subtle, fontSize: 30, fontWeight: "700", fontVariant: ["tabular-nums"] },
  hint: { color: C.dim, fontSize: 12, marginTop: 10, letterSpacing: 0.5 },
});
