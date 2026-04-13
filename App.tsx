import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Svg, { Circle as SvgCircle } from "react-native-svg";

import { useMetronome } from "./src/metronome";
import { Notation } from "./src/notation";
import { Timeline } from "./src/timeline";
import {
  MatchResult,
  Pattern,
  expectedOnsetsMs,
  generatePattern,
  matchTaps,
} from "./src/rhythm";
import { getMetronomeTime, initSounds } from "./src/sounds";

const BPM = 100;
const BEAT_MS = 60000 / BPM;

const C = {
  bg: "#0a0a0f",
  text: "#ffffff",
  subtle: "#ccc",
  dim: "#555",
  accent: "#4ade80",
  accentFaint: "rgba(74, 222, 128, 0.12)",
  border: "#333",
};

type Mode = "menu" | "ready" | "tap";

const { width: SCREEN_W } = Dimensions.get("window");
const NOTATION_W = Math.min(SCREEN_W - 40, 420);
const CIRCLE_SIZE = 140;
const ARC_R = CIRCLE_SIZE / 2 - 2;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_R;

const AnimatedSvgCircle = Animated.createAnimatedComponent(SvgCircle);

type Ripple = { id: number; anim: Animated.Value };

function GameScreen() {
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<Mode>("menu");
  const [pattern, setPattern] = useState<Pattern | null>(null);
  const [readyCountdown, setReadyCountdown] = useState(4);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [avgScore, setAvgScore] = useState(0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [restartKey, setRestartKey] = useState(0);
  const [displayTaps, setDisplayTaps] = useState<number[]>([]);

  const cursorProgress = useRef(new Animated.Value(0)).current;

  const menuFade = useRef(new Animated.Value(1)).current;
  const gameFade = useRef(new Animated.Value(0)).current;
  const notationFade = useRef(new Animated.Value(0)).current;
  const circlePulse = useRef(new Animated.Value(1)).current;
  const circleActiveOpacity = useRef(new Animated.Value(0)).current;
  const arcOffset = useRef(new Animated.Value(ARC_CIRCUMFERENCE)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleIdRef = useRef(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const patternRef = useRef<Pattern | null>(null);
  patternRef.current = pattern;
  const barAnchorMetroRef = useRef(0);
  const phaseAnchorRef = useRef(0);
  const tapsRef = useRef<number[]>([]);
  const phaseBeatsRef = useRef(0);
  const attemptCountRef = useRef(0);
  const avgScoreRef = useRef(0);

  useEffect(() => {
    initSounds();
  }, []);

  const animate = useCallback(
    (v: Animated.Value, to: number, duration = 180) => {
      Animated.timing(v, {
        toValue: to,
        duration,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start();
    },
    [],
  );

  // --- Audio-clock-driven animation loop. Polls getMetronomeTime() every
  //     frame and directly sets arc + cursor positions so they track the
  //     audible clicks with zero JS-scheduling jitter.
  useEffect(() => {
    if (mode === "menu") return;
    let rafId: number;
    const tick = () => {
      const t = getMetronomeTime();
      const m = modeRef.current;
      if (m === "ready") {
        const elapsed = t - phaseAnchorRef.current;
        if (elapsed >= 0) {
          const arcFrac = Math.min(elapsed / (4 * BEAT_MS), 1);
          arcOffset.setValue(arcFrac * ARC_CIRCUMFERENCE);
          cursorProgress.setValue(arcFrac);
        }
      } else if (m === "tap") {
        const elapsed = t - barAnchorMetroRef.current;
        const frac = Math.min(Math.max(elapsed / (4 * BEAT_MS), 0), 1);
        cursorProgress.setValue(frac);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mode, arcOffset, cursorProgress]);

  // --- Pulse scheduler: pre-computes delay to next beat from audio clock.
  useEffect(() => {
    if (mode !== "tap") {
      circlePulse.setValue(1);
      return;
    }
    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const t = getMetronomeTime();
      const nextBeat = (Math.floor(t / BEAT_MS) + 1) * BEAT_MS;
      const delay = Math.max(0, nextBeat - t);
      setTimeout(() => {
        if (cancelled) return;
        Animated.sequence([
          Animated.timing(circlePulse, {
            toValue: 1.06,
            duration: 70,
            useNativeDriver: true,
          }),
          Animated.timing(circlePulse, {
            toValue: 1,
            duration: 140,
            useNativeDriver: true,
          }),
        ]).start();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
    };
  }, [mode, circlePulse]);

  // --- Enter ready: set mode, reset phase counter, anchor the phase to
  //     the first ready beat's time. The arc is driven by the rAF clock.
  //     barAnchor is pre-set to the first tap beat's time (4 beats after
  //     ready starts) so the user can tap slightly before the bar begins.
  const enterReady = useCallback(
    (anchorMs: number) => {
      modeRef.current = "ready";
      phaseBeatsRef.current = 0;
      phaseAnchorRef.current = anchorMs;
      barAnchorMetroRef.current = anchorMs + 4 * BEAT_MS;
      tapsRef.current = [];
      setMode("ready");
      setReadyCountdown(4);
      setDisplayTaps([]);
      arcOffset.setValue(0);
      cursorProgress.setValue(0);
    },
    [arcOffset, cursorProgress],
  );

  // --- Reset all game state (shared by handleStart and handleNext).
  const resetGame = useCallback(() => {
    const p = generatePattern();
    setPattern(p);
    patternRef.current = p;
    setLastResult(null);
    setAvgScore(0);
    setAttemptCount(0);
    attemptCountRef.current = 0;
    avgScoreRef.current = 0;
    progressAnim.setValue(0);
    phaseBeatsRef.current = 0;
    notationFade.setValue(0);
    circleActiveOpacity.setValue(0);
    setDisplayTaps([]);
    circlePulse.setValue(1);
    arcOffset.setValue(0);
    cursorProgress.setValue(0);
  }, [progressAnim, notationFade, circleActiveOpacity, circlePulse, arcOffset, cursorProgress]);

  const handleStart = useCallback(() => {
    resetGame();
    animate(menuFade, 0, 180);
    animate(gameFade, 1, 220);
    animate(notationFade, 1, 180);
    enterReady(0);
    setRestartKey((k) => k + 1);
  }, [resetGame, animate, menuFade, gameFade, notationFade, enterReady]);

  const handleStop = useCallback(() => {
    animate(gameFade, 0, 160);
    setMode("menu");
    modeRef.current = "menu";
    resetGame();
    animate(menuFade, 1, 200);
  }, [resetGame, animate, gameFade, menuFade]);

  const handleNext = useCallback(() => {
    resetGame();
    animate(notationFade, 1, 180);
    enterReady(0);
    setRestartKey((k) => k + 1);
  }, [resetGame, animate, notationFade, enterReady]);

  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number; barBeat: number }) => {
      const m = modeRef.current;
      if (m === "menu") return;
      phaseBeatsRef.current++;
      const beatsIn = phaseBeatsRef.current;

      if (m === "ready") {
        if (beatsIn === 1) setReadyCountdown(4);
        if (beatsIn === 2) setReadyCountdown(3);
        if (beatsIn === 3) setReadyCountdown(2);
        if (beatsIn === 4) setReadyCountdown(1);

        if (beatsIn > 4) {
          modeRef.current = "tap";
          // This beat IS the first performance beat — count it as beat 1
          // so the next onBeat (beatsIn=2) is the 2nd bar beat, etc.
          phaseBeatsRef.current = 1;
          setMode("tap");
          cursorProgress.setValue(0);
          animate(circleActiveOpacity, 1, 180);
        }
        return;
      }

      if (m === "tap") {
        // Scoring fires one beat after the 4th tap beat, i.e. at the start
        // of the next bar. Gives the user the full 4-beat window to tap.
        if (beatsIn > 4) {
          const p = patternRef.current;
          if (p) {
            const expected = expectedOnsetsMs(p, BEAT_MS);
            const result = matchTaps(expected, tapsRef.current);
            setLastResult(result);
            setDisplayTaps([...tapsRef.current]);

            attemptCountRef.current += 1;
            const n = attemptCountRef.current;
            avgScoreRef.current =
              (avgScoreRef.current * (n - 1) + result.score) / n;
            const avg = avgScoreRef.current;

            setAttemptCount(n);
            setAvgScore(avg);

            Animated.timing(progressAnim, {
              toValue: avg / 100,
              duration: 350,
              easing: Easing.out(Easing.ease),
              useNativeDriver: false,
            }).start();
          }

          // This beat is the first beat of the next ready phase.
          enterReady(globalBeat * BEAT_MS);
          phaseBeatsRef.current = 1;
          setReadyCountdown(4);
          animate(circleActiveOpacity, 0, 160);
        }
        return;
      }
    },
    [animate, circleActiveOpacity, cursorProgress, progressAnim, enterReady],
  );

  useMetronome({
    bpm: BPM,
    running: mode === "ready" || mode === "tap",
    restartKey,
    onBeat,
  });

  const handleTap = useCallback(() => {
    const m = modeRef.current;
    if (m !== "tap" && m !== "ready") return;
    const tapMs = getMetronomeTime() - barAnchorMetroRef.current;
    // In ready mode, only allow taps within ~1 beat of the bar start.
    if (m === "ready" && tapMs < -BEAT_MS) return;
    tapsRef.current.push(tapMs);
    setDisplayTaps((prev) => [...prev, tapMs]);

    const id = rippleIdRef.current++;
    const anim = new Animated.Value(0);
    setRipples((r) => [...r, { id, anim }]);
    Animated.timing(anim, {
      toValue: 1,
      duration: 450,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start(() => {
      setRipples((r) => r.filter((x) => x.id !== id));
    });
  }, []);

  const circleLabel =
    mode === "tap"
      ? "Tap"
      : mode === "ready"
        ? String(readyCountdown)
        : "";

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* Menu */}
      <Animated.View
        pointerEvents={mode === "menu" ? "auto" : "none"}
        style={[styles.fill, styles.center, { opacity: menuFade }]}
      >
        <Text style={styles.brand}>beatrep</Text>
        <Text style={styles.brandSub}>rhythm practice</Text>
        <Pressable onPress={handleStart} style={styles.startBtn}>
          <Text style={styles.startText}>Start</Text>
        </Pressable>
      </Animated.View>

      {/* Game */}
      <Animated.View
        pointerEvents={mode === "menu" ? "none" : "auto"}
        style={[styles.fill, { opacity: gameFade }]}
      >
        {/* Top bar */}
        <View
          style={[
            styles.topBar,
            {
              paddingTop: insets.top + 10,
              paddingLeft: insets.left + 14,
              paddingRight: insets.right + 14,
            },
          ]}
        >
          <Pressable onPress={handleStop} style={styles.topBtn}>
            <Text style={styles.topBtnText}>Stop</Text>
          </Pressable>
          <View style={styles.progressWrap}>
            <View style={styles.progressTrack}>
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    width: progressAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ["0%", "100%"],
                    }),
                  },
                ]}
              />
            </View>
            <Text style={styles.progressText}>
              {attemptCount > 0 ? `${Math.round(avgScore)}%` : "—"}
            </Text>
          </View>
          {attemptCount > 0 && (
            <Pressable onPress={handleNext} style={styles.topBtn}>
              <Text style={[styles.topBtnText, { color: C.accent }]}>Next</Text>
            </Pressable>
          )}
        </View>

        {/* Center content */}
        <View style={styles.center}>
          {pattern && (
            <Animated.View style={{ opacity: notationFade }}>
              <Notation pattern={pattern} width={NOTATION_W} color={C.text} />
              {(mode === "ready" || mode === "tap") && (
                <Timeline
                  width={NOTATION_W}
                  barDurationMs={4 * BEAT_MS}
                  expectedMs={expectedOnsetsMs(pattern, BEAT_MS)}
                  taps={displayTaps}
                  cursorProgress={cursorProgress}
                  showExpectedCursor={mode === "ready" || mode === "tap"}
                  showTapsCursor={mode === "tap"}
                  color={C.text}
                  accentColor={C.accent}
                  dimColor={C.dim}
                />
              )}
            </Animated.View>
          )}

          {lastResult && mode === "ready" && (
            <Text style={styles.resultDetail}>
              {lastResult.matched}/{lastResult.expected} hits · avg ±
              {lastResult.avgErrorMs}ms
            </Text>
          )}
        </View>

        {/* Tap circle */}
        <View style={[styles.circleWrap, { paddingBottom: insets.bottom + 40 }]}>
          <Animated.View
            style={[
              styles.circleBase,
              { transform: [{ scale: circlePulse }] },
            ]}
          >
            {/* Ripples */}
            <View style={styles.rippleContainer} pointerEvents="none">
              {ripples.map((r) => (
                <Animated.View
                  key={r.id}
                  style={[
                    styles.ripple,
                    {
                      opacity: r.anim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.55, 0],
                      }),
                      transform: [
                        {
                          scale: r.anim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [1, 1.9],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ))}
            </View>

            <View style={[styles.circleLayer, styles.circleBg]} />

            {mode === "ready" && (
              <Svg
                width={CIRCLE_SIZE}
                height={CIRCLE_SIZE}
                style={StyleSheet.absoluteFill}
              >
                <AnimatedSvgCircle
                  cx={CIRCLE_SIZE / 2}
                  cy={CIRCLE_SIZE / 2}
                  r={ARC_R}
                  stroke={C.accent}
                  strokeWidth={2.5}
                  fill="none"
                  strokeDasharray={`${ARC_CIRCUMFERENCE}`}
                  strokeDashoffset={arcOffset}
                  strokeLinecap="round"
                  rotation={-90}
                  origin={`${CIRCLE_SIZE / 2}, ${CIRCLE_SIZE / 2}`}
                />
              </Svg>
            )}

            <Animated.View
              style={[
                styles.circleLayer,
                styles.circleActive,
                { opacity: circleActiveOpacity },
              ]}
            />

            <Pressable
              onPress={handleTap}
              style={styles.circleTouch}
              disabled={mode !== "tap" && mode !== "ready"}
            >
              <Text
                style={[
                  styles.circleText,
                  (mode === "tap" || mode === "ready") && { color: C.accent },
                ]}
              >
                {circleLabel}
              </Text>
            </Pressable>
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    BravuraText: require("./assets/fonts/BravuraText.otf"),
  });

  if (!fontsLoaded) {
    return <View style={styles.root} />;
  }

  return (
    <SafeAreaProvider>
      <GameScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  brand: {
    color: C.text,
    fontSize: 44,
    fontWeight: "600",
    letterSpacing: 1,
  },
  brandSub: {
    color: C.subtle,
    fontSize: 15,
    marginTop: 6,
    marginBottom: 60,
  },
  startBtn: {
    borderWidth: 2,
    borderColor: C.accent,
    paddingHorizontal: 50,
    paddingVertical: 16,
    borderRadius: 100,
  },
  startText: {
    color: C.accent,
    fontSize: 22,
    fontWeight: "600",
    letterSpacing: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 6,
    gap: 12,
  },
  topBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  topBtnText: {
    color: C.subtle,
    fontSize: 13,
    fontWeight: "600",
  },
  progressWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    backgroundColor: C.border,
    borderRadius: 3,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: C.accent,
    borderRadius: 3,
  },
  progressText: {
    color: C.subtle,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    minWidth: 36,
    textAlign: "right",
  },
  resultDetail: {
    position: "absolute",
    bottom: 16,
    color: C.subtle,
    fontSize: 12,
  },
  circleWrap: {
    alignItems: "center",
    justifyContent: "center",
    height: CIRCLE_SIZE + 80,
  },
  rippleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  ripple: {
    position: "absolute",
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    borderWidth: 2,
    borderColor: C.accent,
  },
  circleBase: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  circleLayer: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: CIRCLE_SIZE / 2,
  },
  circleBg: {
    backgroundColor: "rgba(255,255,255,0.02)",
  },
  circleActive: {
    borderWidth: 2,
    borderColor: C.accent,
    backgroundColor: C.accentFaint,
  },
  circleTouch: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  circleText: {
    color: C.subtle,
    fontSize: 22,
    fontWeight: "600",
    letterSpacing: 1,
  },
});
