import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useMetronome } from "./src/metronome";
import { Notation } from "./src/notation";
import {
  Pattern,
  MatchResult,
  expectedOnsetsMs,
  generatePattern,
  matchTaps,
} from "./src/rhythm";
import { initSounds, playClick } from "./src/sounds";

const BPM = 100;
const BEAT_MS = 60000 / BPM;
const BAR_MS = BEAT_MS * 4;

const C = {
  bg: "#0a0a0f",
  text: "#ffffff",
  subtle: "#ccc",
  dim: "#555",
  accent: "#4ade80",
  accentSoft: "rgba(74, 222, 128, 0.35)",
  accentFaint: "rgba(74, 222, 128, 0.15)",
  error: "#ff6666",
  border: "#333",
};

type Mode = "menu" | "countin" | "ready" | "tap" | "score";

const { width: SCREEN_W } = Dimensions.get("window");
const NOTATION_W = Math.min(SCREEN_W - 40, 420);

type Ripple = { id: number; anim: Animated.Value };

export default function App() {
  const [mode, setMode] = useState<Mode>("menu");
  const [pattern, setPattern] = useState<Pattern | null>(null);
  const [countNumber, setCountNumber] = useState(0);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [totalScore, setTotalScore] = useState(0);
  const [roundCount, setRoundCount] = useState(0);

  // Animated values
  const menuFade = useRef(new Animated.Value(1)).current;
  const gameFade = useRef(new Animated.Value(0)).current;
  const countFade = useRef(new Animated.Value(0)).current;
  const notationFade = useRef(new Animated.Value(0)).current;
  const circlePulse = useRef(new Animated.Value(1)).current;
  const circleGlow = useRef(new Animated.Value(0)).current;
  const scoreFade = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  // Ripple pool
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleIdRef = useRef(0);

  // Refs mutated inside scheduler
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const patternRef = useRef<Pattern | null>(null);
  patternRef.current = pattern;
  const barAnchorRef = useRef(0);
  const tapsRef = useRef<number[]>([]);
  const phaseBeatsRef = useRef(0); // beats elapsed within current phase

  // Preload sounds once on mount.
  useEffect(() => {
    initSounds();
  }, []);

  // Helper: fade transition
  const fade = useCallback(
    (v: Animated.Value, to: number, duration = 180) =>
      new Promise<void>((resolve) => {
        Animated.timing(v, {
          toValue: to,
          duration,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }).start(() => resolve());
      }),
    [],
  );

  // Start game from menu
  const handleStart = useCallback(async () => {
    setLastResult(null);
    setTotalScore(0);
    setRoundCount(0);
    progressAnim.setValue(0);
    phaseBeatsRef.current = 0;
    setCountNumber(0);
    await fade(menuFade, 0, 200);
    setMode("countin");
    await fade(gameFade, 1, 200);
  }, [menuFade, gameFade, progressAnim, fade]);

  // Stop game → back to menu
  const handleStop = useCallback(async () => {
    await fade(gameFade, 0, 180);
    setMode("menu");
    setPattern(null);
    setLastResult(null);
    notationFade.setValue(0);
    scoreFade.setValue(0);
    countFade.setValue(0);
    circleGlow.setValue(0);
    await fade(menuFade, 1, 200);
  }, [gameFade, menuFade, notationFade, scoreFade, countFade, circleGlow, fade]);

  // Advance phase machinery — called each beat
  const advancePhase = useCallback(
    (_beatInfo: { atMs: number }) => {
      const m = modeRef.current;
      phaseBeatsRef.current++;
      const beatsIn = phaseBeatsRef.current;

      // Circle pulse on every beat when in tap phase
      if (m === "tap") {
        Animated.sequence([
          Animated.timing(circlePulse, {
            toValue: 1.06,
            duration: 80,
            useNativeDriver: true,
          }),
          Animated.timing(circlePulse, {
            toValue: 1,
            duration: 160,
            useNativeDriver: true,
          }),
        ]).start();
      }

      if (m === "countin") {
        // Beats 1..4 displayed, then transition to ready.
        if (beatsIn <= 4) {
          setCountNumber(beatsIn);
          Animated.sequence([
            Animated.timing(countFade, {
              toValue: 1,
              duration: 90,
              useNativeDriver: true,
            }),
            Animated.delay(380),
            Animated.timing(countFade, {
              toValue: 0,
              duration: 90,
              useNativeDriver: true,
            }),
          ]).start();
        }
        if (beatsIn === 4) {
          // Next beat starts ready phase
          setTimeout(() => {
            const p = generatePattern();
            setPattern(p);
            patternRef.current = p;
            setMode("ready");
            modeRef.current = "ready";
            phaseBeatsRef.current = 0;
            barAnchorRef.current = Date.now();
            Animated.timing(notationFade, {
              toValue: 1,
              duration: 200,
              useNativeDriver: true,
            }).start();
          }, BEAT_MS - 20);
        }
        return;
      }

      if (m === "ready") {
        if (beatsIn === 4) {
          // Next bar: tap phase
          setTimeout(() => {
            setMode("tap");
            modeRef.current = "tap";
            phaseBeatsRef.current = 0;
            tapsRef.current = [];
            barAnchorRef.current = Date.now();
            Animated.timing(circleGlow, {
              toValue: 1,
              duration: 180,
              useNativeDriver: false,
            }).start();
          }, BEAT_MS - 20);
        }
        return;
      }

      if (m === "tap") {
        if (beatsIn === 4) {
          // Evaluate taps, switch to score
          setTimeout(() => {
            const p = patternRef.current;
            if (!p) return;
            const expected = expectedOnsetsMs(p, BEAT_MS);
            const result = matchTaps(expected, tapsRef.current);
            setLastResult(result);
            setRoundCount((r) => r + 1);
            setTotalScore((prev) => {
              const n = roundCount + 1;
              const next = (prev * (n - 1) + result.score) / n;
              Animated.timing(progressAnim, {
                toValue: next / 100,
                duration: 400,
                easing: Easing.out(Easing.ease),
                useNativeDriver: false,
              }).start();
              return next;
            });
            setMode("score");
            modeRef.current = "score";
            phaseBeatsRef.current = 0;
            barAnchorRef.current = Date.now();
            Animated.parallel([
              Animated.timing(circleGlow, {
                toValue: 0,
                duration: 160,
                useNativeDriver: false,
              }),
              Animated.timing(notationFade, {
                toValue: 0.25,
                duration: 200,
                useNativeDriver: true,
              }),
              Animated.timing(scoreFade, {
                toValue: 1,
                duration: 200,
                useNativeDriver: true,
              }),
            ]).start();
          }, BEAT_MS - 20);
        }
        return;
      }

      if (m === "score") {
        if (beatsIn === 4) {
          // New round — generate new pattern, go back to ready
          setTimeout(() => {
            const p = generatePattern();
            setPattern(p);
            patternRef.current = p;
            setLastResult(null);
            setMode("ready");
            modeRef.current = "ready";
            phaseBeatsRef.current = 0;
            barAnchorRef.current = Date.now();
            Animated.parallel([
              Animated.timing(scoreFade, {
                toValue: 0,
                duration: 160,
                useNativeDriver: true,
              }),
              Animated.timing(notationFade, {
                toValue: 1,
                duration: 200,
                useNativeDriver: true,
              }),
            ]).start();
          }, BEAT_MS - 20);
        }
        return;
      }
    },
    [circlePulse, circleGlow, countFade, notationFade, scoreFade, progressAnim, roundCount],
  );

  // Metronome tick callback
  const onBeat = useCallback(
    (info: { globalBeat: number; barBeat: number; atMs: number }) => {
      if (modeRef.current === "menu") return;
      playClick(info.barBeat === 0);
      advancePhase(info);
    },
    [advancePhase],
  );

  useMetronome({
    bpm: BPM,
    running: mode !== "menu",
    onBeat,
  });

  // Tap handling
  const handleTap = useCallback(() => {
    if (modeRef.current !== "tap") return;
    const now = Date.now();
    tapsRef.current.push(now - barAnchorRef.current);

    // Spawn a ripple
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

  const circleLabel = useMemo(() => {
    if (mode === "tap") return "Tap";
    if (mode === "score" && lastResult) return `${lastResult.score}%`;
    return "Ready";
  }, [mode, lastResult]);

  const circleBorder = circleGlow.interpolate({
    inputRange: [0, 1],
    outputRange: [C.dim, C.accent],
  });
  const circleBg = circleGlow.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(255,255,255,0.02)", C.accentFaint],
  });

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />

      {/* Menu overlay */}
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

      {/* Game overlay */}
      <Animated.View
        pointerEvents={mode === "menu" ? "none" : "auto"}
        style={[styles.fill, { opacity: gameFade }]}
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <Pressable onPress={handleStop} style={styles.stopBtn}>
            <Text style={styles.stopText}>Stop</Text>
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
              {roundCount > 0 ? `${Math.round(totalScore)}%` : "—"}
            </Text>
          </View>
        </View>

        {/* Center content */}
        <View style={styles.center}>
          {/* Countdown */}
          {mode === "countin" && (
            <Animated.Text style={[styles.countNumber, { opacity: countFade }]}>
              {countNumber || ""}
            </Animated.Text>
          )}

          {/* Notation */}
          {pattern && mode !== "countin" && (
            <Animated.View style={{ opacity: notationFade }}>
              <Notation pattern={pattern} width={NOTATION_W} color={C.text} />
            </Animated.View>
          )}

          {/* Score popup */}
          {mode === "score" && lastResult && (
            <Animated.View
              style={[styles.scoreBox, { opacity: scoreFade }]}
            >
              <Text style={styles.scoreLabel}>round</Text>
              <Text style={styles.scoreValue}>{lastResult.score}%</Text>
              <Text style={styles.scoreDetail}>
                {lastResult.matched}/{lastResult.expected} hits · avg ±
                {lastResult.avgErrorMs}ms
              </Text>
            </Animated.View>
          )}
        </View>

        {/* Tap circle */}
        <View style={styles.circleWrap}>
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
          <Animated.View
            style={[
              styles.circle,
              {
                borderColor: circleBorder as unknown as string,
                backgroundColor: circleBg as unknown as string,
                transform: [{ scale: circlePulse }],
              },
            ]}
          >
            <Pressable
              onPress={handleTap}
              style={styles.circleTouch}
              disabled={mode !== "tap"}
            >
              <Text
                style={[
                  styles.circleText,
                  mode === "tap" && { color: C.accent },
                ]}
              >
                {circleLabel}
              </Text>
            </Pressable>
          </Animated.View>
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const CIRCLE_SIZE = 140;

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
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 12,
  },
  stopBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  stopText: {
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
  scoreBox: {
    position: "absolute",
    alignItems: "center",
  },
  scoreLabel: {
    color: C.subtle,
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  scoreValue: {
    color: C.accent,
    fontSize: 64,
    fontWeight: "600",
    marginTop: 4,
  },
  scoreDetail: {
    color: C.subtle,
    fontSize: 12,
    marginTop: 4,
  },
  circleWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 40,
    height: CIRCLE_SIZE + 60,
  },
  rippleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    top: 0,
  },
  ripple: {
    position: "absolute",
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    borderWidth: 2,
    borderColor: C.accent,
  },
  circle: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    borderRadius: CIRCLE_SIZE / 2,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  circleTouch: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  circleText: {
    color: C.subtle,
    fontSize: 20,
    fontWeight: "600",
    letterSpacing: 1,
  },
});
