import { useFonts } from "expo-font";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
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
  TAP_WINDOW_MS,
  expectedOnsetsMs,
  generatePattern,
  matchTaps,
} from "./src/rhythm";
import { RoundTracker } from "./src/session";
import {
  METRONOME_BEAT_MS,
  getMetronomeTime,
  initSounds,
} from "./src/sounds";

// The click track is pre-rendered, so the tempo is fixed by the audio asset.
const BEAT_MS = METRONOME_BEAT_MS;
const BAR_MS = 4 * BEAT_MS;

const C = {
  bg: "#0a0a0f",
  text: "#ffffff",
  subtle: "#ccc",
  dim: "#555",
  accent: "#4ade80",
  accentFaint: "rgba(74, 222, 128, 0.12)",
  error: "#ff6666",
  border: "#333",
};

type Mode = "menu" | "ready" | "tap";

// A round scoring at least this moves on to a fresh pattern automatically.
const AUTO_ADVANCE_SCORE = 85;

type ShownResult = MatchResult & {
  taps: number[];
  pattern: Pattern;
  advanced: boolean;
};

const { width: SCREEN_W } = Dimensions.get("window");
const NOTATION_W = Math.min(SCREEN_W - 24, 440);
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
  const [lastResult, setLastResult] = useState<ShownResult | null>(null);
  const [avgScore, setAvgScore] = useState(0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [liveTaps, setLiveTaps] = useState<number[]>([]);
  // True between the end of a tap bar and its score being finalised.
  const [scoring, setScoring] = useState(false);

  const cursorProgress = useRef(new Animated.Value(0)).current;

  const menuFade = useRef(new Animated.Value(1)).current;
  const gameFade = useRef(new Animated.Value(0)).current;
  const notationFade = useRef(new Animated.Value(0)).current;
  const circlePulse = useRef(new Animated.Value(1)).current;
  const circleActiveOpacity = useRef(new Animated.Value(0)).current;
  const arcOffset = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleIdRef = useRef(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const patternRef = useRef<Pattern | null>(null);
  const trackerRef = useRef(
    new RoundTracker(BEAT_MS, TAP_WINDOW_MS, BEAT_MS),
  );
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

  const pulse = useCallback(() => {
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
  }, [circlePulse]);

  const scoreAttempt = useCallback(
    (taps: number[]) => {
      const p = patternRef.current;
      if (!p) return;
      const result = matchTaps(expectedOnsetsMs(p, BEAT_MS), taps);
      // Nailed it: the round that just started reads a new pattern instead.
      // (Scoring runs ~180ms into that round's ready bar, before any pickup.)
      const advanced = result.score >= AUTO_ADVANCE_SCORE;
      if (advanced) {
        const next = generatePattern();
        patternRef.current = next;
        setPattern(next);
        notationFade.setValue(0);
        Animated.timing(notationFade, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }).start();
      }
      setLastResult({ ...result, taps, pattern: p, advanced });
      setLiveTaps([]);
      setScoring(false);

      attemptCountRef.current += 1;
      const n = attemptCountRef.current;
      avgScoreRef.current = (avgScoreRef.current * (n - 1) + result.score) / n;
      setAttemptCount(n);
      setAvgScore(avgScoreRef.current);

      Animated.timing(progressAnim, {
        toValue: avgScoreRef.current / 100,
        duration: 350,
        easing: Easing.out(Easing.ease),
        useNativeDriver: false,
      }).start();
    },
    [progressAnim, notationFade],
  );

  // --- Audio-clock-driven frame loop: arc, cursor, and finalising the score
  //     once the late-tap grace window after a bar has closed.
  useEffect(() => {
    if (mode === "menu") return;
    let rafId: number;
    const tick = () => {
      const t = getMetronomeTime();
      const tr = trackerRef.current;

      const finished = tr.takeFinished(t);
      if (finished) scoreAttempt(finished);

      if (t < tr.barStartMs) {
        const frac = Math.min(Math.max((t - tr.readyStartMs) / BAR_MS, 0), 1);
        arcOffset.setValue(frac * ARC_CIRCUMFERENCE);
        cursorProgress.setValue(frac);
      } else {
        const frac = Math.min((t - tr.barStartMs) / BAR_MS, 1);
        cursorProgress.setValue(frac);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mode, arcOffset, cursorProgress, scoreAttempt]);

  // --- Reset per-pattern state (shared by Start and Next). The running
  //     average is per session and only resets on Start.
  const resetGame = useCallback(() => {
    const p = generatePattern();
    setPattern(p);
    patternRef.current = p;
    setLastResult(null);
    circleActiveOpacity.setValue(0);
    setLiveTaps([]);
    setScoring(false);
    setReadyCountdown(4);
    circlePulse.setValue(1);
    arcOffset.setValue(0);
    cursorProgress.setValue(0);
  }, [circleActiveOpacity, circlePulse, arcOffset, cursorProgress]);

  const handleStart = useCallback(() => {
    resetGame();
    setAvgScore(0);
    setAttemptCount(0);
    attemptCountRef.current = 0;
    avgScoreRef.current = 0;
    progressAnim.setValue(0);
    // Beat 0 is the first click after the metronome (re)starts.
    trackerRef.current.reset(0);
    notationFade.setValue(0);
    animate(menuFade, 0, 180);
    animate(gameFade, 1, 220);
    animate(notationFade, 1, 180);
    modeRef.current = "ready";
    setMode("ready");
  }, [resetGame, animate, menuFade, gameFade, notationFade, progressAnim]);

  const handleStop = useCallback(() => {
    if (modeRef.current === "menu") return;
    animate(gameFade, 0, 160);
    animate(menuFade, 1, 200);
    modeRef.current = "menu";
    setMode("menu");
  }, [animate, gameFade, menuFade]);

  // Next keeps the metronome running and starts a new round on the next click.
  const handleNext = useCallback(() => {
    resetGame();
    const nextBeat = Math.floor(getMetronomeTime() / BEAT_MS) + 1;
    trackerRef.current.reset(nextBeat);
    notationFade.setValue(0);
    animate(notationFade, 1, 180);
    modeRef.current = "ready";
    setMode("ready");
  }, [resetGame, animate, notationFade]);

  // Keep the screen on while practising (auto-lock would end the session).
  const playing = mode !== "menu";
  useEffect(() => {
    if (!playing) return;
    activateKeepAwakeAsync("beatrep").catch(() => {});
    return () => {
      deactivateKeepAwake("beatrep").catch(() => {});
    };
  }, [playing]);

  // Leaving the app pauses audio (and with it the clock): end the session.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") handleStop();
    });
    return () => sub.remove();
  }, [handleStop]);

  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number }) => {
      if (modeRef.current === "menu") return;
      const { phase, roundEnded } = trackerRef.current.beat(globalBeat);

      if (roundEnded) setScoring(true);

      if (phase.phase === "ready") {
        setReadyCountdown(phase.countdown);
        if (modeRef.current !== "ready") {
          modeRef.current = "ready";
          setMode("ready");
          animate(circleActiveOpacity, 0, 160);
        }
      } else if (phase.phase === "tap") {
        if (modeRef.current !== "tap") {
          modeRef.current = "tap";
          setMode("tap");
          animate(circleActiveOpacity, 1, 180);
        }
        pulse();
      }
    },
    [animate, circleActiveOpacity, pulse],
  );

  useMetronome({
    beatMs: BEAT_MS,
    running: mode === "ready" || mode === "tap",
    onBeat,
  });

  const handleTap = useCallback(() => {
    const m = modeRef.current;
    if (m !== "tap" && m !== "ready") return;
    const res = trackerRef.current.tap(getMetronomeTime());
    if (!res) return;
    if (res.target === "current") {
      setLiveTaps([...trackerRef.current.currentTaps]);
    } else {
      setLiveTaps((prev) => [...prev, res.ms]);
    }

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

  // Timeline taps: live taps for the bar in progress; otherwise (during the
  // ready bar) the previous attempt, coloured by hit/miss.
  const showingResult =
    mode === "ready" &&
    !scoring &&
    liveTaps.length === 0 &&
    lastResult !== null &&
    lastResult.pattern === pattern;
  const timelineTaps = showingResult ? lastResult.taps : liveTaps;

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
          <Pressable onPress={handleNext} style={styles.topBtn}>
            <Text style={[styles.topBtnText, { color: C.accent }]}>Next</Text>
          </Pressable>
        </View>

        {/* Everything below the top bar is the tap pad, so you can keep
            your eyes on the notation. onTouchStart (not Pressable.onPress,
            which fires on release and ignores a second finger). */}
        <View style={styles.tapPad} onTouchStart={handleTap}>
          <View style={styles.center}>
            {pattern && (
              <Animated.View style={{ opacity: notationFade }}>
                <Notation pattern={pattern} width={NOTATION_W} color={C.text} />
                {(mode === "ready" || mode === "tap") && (
                  <Timeline
                    width={NOTATION_W}
                    barDurationMs={BAR_MS}
                    expectedMs={expectedOnsetsMs(pattern, BEAT_MS)}
                    taps={timelineTaps}
                    noteHit={showingResult ? lastResult.noteHit : undefined}
                    tapHit={showingResult ? lastResult.tapHit : undefined}
                    cursorProgress={cursorProgress}
                    showExpectedCursor
                    showTapsCursor={mode === "tap"}
                    color={C.text}
                    accentColor={C.accent}
                    errorColor={C.error}
                    dimColor={C.dim}
                  />
                )}
              </Animated.View>
            )}

            {lastResult && mode === "ready" && !scoring && (
              <Text style={styles.resultDetail}>
                <Text style={styles.resultScore}>{lastResult.score}%</Text>
                {"  ·  "}
                {lastResult.matched}/{lastResult.expected} hits
                {lastResult.matched > 0 ? ` · ±${lastResult.avgErrorMs}ms` : ""}
                {lastResult.extraTaps > 0
                  ? ` · ${lastResult.extraTaps} extra`
                  : ""}
                {lastResult.advanced ? "  ·  new pattern" : ""}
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

              <View style={styles.circleTouch}>
                <Text
                  style={[
                    styles.circleText,
                    (mode === "tap" || mode === "ready") && { color: C.accent },
                  ]}
                >
                  {circleLabel}
                </Text>
              </View>
            </Animated.View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    BravuraText: require("./assets/fonts/BravuraText.otf"),
  });

  // If the music font fails to load, still run the app (only rest glyphs
  // degrade) instead of showing a black screen forever.
  if (!fontsLoaded && !fontError) {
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
    ...StyleSheet.absoluteFill,
  },
  tapPad: {
    flex: 1,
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
  resultScore: {
    color: C.accent,
    fontWeight: "700",
  },
  circleWrap: {
    alignItems: "center",
    justifyContent: "center",
    height: CIRCLE_SIZE + 80,
  },
  rippleContainer: {
    ...StyleSheet.absoluteFill,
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
    ...StyleSheet.absoluteFill,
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
