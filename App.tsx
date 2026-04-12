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

type Mode = "menu" | "countin" | "ready" | "tap";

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
  const [countNumber, setCountNumber] = useState(0);
  const [readyCountdown, setReadyCountdown] = useState(4);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [avgScore, setAvgScore] = useState(0);
  const [attemptCount, setAttemptCount] = useState(0);

  // All Animated values below use native driver (opacity/transform) EXCEPT
  // arcOffset (SVG strokeDashoffset) and progressAnim (width). Those two are
  // isolated on their own nodes so they don't conflict with native-driven ones.
  const menuFade = useRef(new Animated.Value(1)).current;
  const gameFade = useRef(new Animated.Value(0)).current;
  const countFade = useRef(new Animated.Value(0)).current;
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

  // --- Pulse scheduler: fires precisely at each beat via pre-computed
  //     setTimeout delay, independent of the polling-based onBeat callback.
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

  // --- Enter ready helper (shared between countin→ready and tap→ready)
  const enterReady = useCallback(
    (nextBarAnchor: number) => {
      modeRef.current = "ready";
      phaseBeatsRef.current = 0;
      barAnchorMetroRef.current = nextBarAnchor;
      setMode("ready");
      setReadyCountdown(4);
      // Reset arc to full, then start a smooth 4-beat depletion
      arcOffset.setValue(0);
      Animated.timing(arcOffset, {
        toValue: ARC_CIRCUMFERENCE,
        duration: 4 * BEAT_MS - 60,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();
    },
    [arcOffset],
  );

  const handleStart = useCallback(() => {
    setLastResult(null);
    setAvgScore(0);
    setAttemptCount(0);
    attemptCountRef.current = 0;
    avgScoreRef.current = 0;
    progressAnim.setValue(0);
    phaseBeatsRef.current = 0;
    setCountNumber(0);
    const p = generatePattern();
    setPattern(p);
    patternRef.current = p;
    animate(menuFade, 0, 180);
    setMode("countin");
    modeRef.current = "countin";
    animate(gameFade, 1, 220);
  }, [animate, menuFade, gameFade, progressAnim]);

  const handleStop = useCallback(() => {
    animate(gameFade, 0, 160);
    setMode("menu");
    modeRef.current = "menu";
    setPattern(null);
    patternRef.current = null;
    setLastResult(null);
    notationFade.setValue(0);
    countFade.setValue(0);
    circleActiveOpacity.setValue(0);
    circlePulse.setValue(1);
    arcOffset.setValue(ARC_CIRCUMFERENCE);
    progressAnim.setValue(0);
    animate(menuFade, 1, 200);
  }, [
    animate,
    gameFade,
    menuFade,
    notationFade,
    countFade,
    circleActiveOpacity,
    circlePulse,
    arcOffset,
    progressAnim,
  ]);

  const handleNext = useCallback(() => {
    const p = generatePattern();
    setPattern(p);
    patternRef.current = p;
    setLastResult(null);
    setAttemptCount(0);
    setAvgScore(0);
    attemptCountRef.current = 0;
    avgScoreRef.current = 0;
    progressAnim.setValue(0);
    animate(notationFade, 0.3, 80);
    setTimeout(() => animate(notationFade, 1, 160), 100);
  }, [animate, notationFade, progressAnim]);

  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number; barBeat: number }) => {
      const m = modeRef.current;
      if (m === "menu") return;
      phaseBeatsRef.current++;
      const beatsIn = phaseBeatsRef.current;
      const nextBarAnchor = (globalBeat + 1) * BEAT_MS;

      if (m === "countin") {
        if (beatsIn <= 4) {
          setCountNumber(beatsIn);
          countFade.setValue(0);
          Animated.sequence([
            Animated.timing(countFade, {
              toValue: 1,
              duration: 80,
              useNativeDriver: true,
            }),
            Animated.delay(360),
            Animated.timing(countFade, {
              toValue: 0,
              duration: 100,
              useNativeDriver: true,
            }),
          ]).start();
        }
        if (beatsIn >= 4) {
          enterReady(nextBarAnchor);
          animate(notationFade, 1, 180);
        }
        return;
      }

      if (m === "ready") {
        // Update countdown number: 4→3→2→1
        if (beatsIn >= 1 && beatsIn <= 4) {
          setReadyCountdown(5 - beatsIn);
        }
        if (beatsIn >= 4) {
          modeRef.current = "tap";
          phaseBeatsRef.current = 0;
          tapsRef.current = [];
          barAnchorMetroRef.current = nextBarAnchor;
          setMode("tap");
          animate(circleActiveOpacity, 1, 180);
        }
        return;
      }

      if (m === "tap") {
        if (beatsIn >= 4) {
          const p = patternRef.current;
          if (p) {
            const expected = expectedOnsetsMs(p, BEAT_MS);
            const result = matchTaps(expected, tapsRef.current);
            setLastResult(result);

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

          enterReady(nextBarAnchor);
          animate(circleActiveOpacity, 0, 160);
        }
        return;
      }
    },
    [animate, circleActiveOpacity, countFade, notationFade, progressAnim, enterReady],
  );

  useMetronome({
    bpm: BPM,
    running: mode !== "menu",
    onBeat,
  });

  const handleTap = useCallback(() => {
    if (modeRef.current !== "tap") return;
    tapsRef.current.push(getMetronomeTime() - barAnchorMetroRef.current);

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
          {mode === "countin" && (
            <Animated.Text style={[styles.countNumber, { opacity: countFade }]}>
              {countNumber || ""}
            </Animated.Text>
          )}

          {pattern && mode !== "countin" && (
            <Animated.View style={{ opacity: notationFade }}>
              <Notation pattern={pattern} width={NOTATION_W} color={C.text} />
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
            {/* Ripples — inside circleBase so they expand from center */}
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
            {/* Background fill */}
            <View style={[styles.circleLayer, styles.circleBg]} />

            {/* Idle dim border — visible during countin */}
            {mode === "countin" && (
              <View style={[styles.circleLayer, styles.circleIdle]} />
            )}

            {/* Countdown arc — visible during ready */}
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

            {/* Active glow — fades in during tap */}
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
              disabled={mode !== "tap"}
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
  countNumber: {
    color: C.accent,
    fontSize: 120,
    fontWeight: "300",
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
  circleIdle: {
    borderWidth: 2,
    borderColor: C.dim,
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
