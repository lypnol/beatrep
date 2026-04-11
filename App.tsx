import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

type Mode = "menu" | "countin" | "ready" | "tap" | "score";

const { width: SCREEN_W } = Dimensions.get("window");
const NOTATION_W = Math.min(SCREEN_W - 40, 420);
const CIRCLE_SIZE = 140;

type Ripple = { id: number; anim: Animated.Value };

function GameScreen() {
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<Mode>("menu");
  const [pattern, setPattern] = useState<Pattern | null>(null);
  const [countNumber, setCountNumber] = useState(0);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [totalScore, setTotalScore] = useState(0);
  const [roundCount, setRoundCount] = useState(0);

  // All Animated values below are OPACITY/TRANSFORM only — native-driver safe.
  const menuFade = useRef(new Animated.Value(1)).current;
  const gameFade = useRef(new Animated.Value(0)).current;
  const countFade = useRef(new Animated.Value(0)).current;
  const notationFade = useRef(new Animated.Value(0)).current;
  const circlePulse = useRef(new Animated.Value(1)).current;
  const circleActiveOpacity = useRef(new Animated.Value(0)).current;
  const scoreFade = useRef(new Animated.Value(0)).current;
  // Progress is width — non-native — kept isolated on its own node.
  const progressAnim = useRef(new Animated.Value(0)).current;

  const [ripples, setRipples] = useState<Ripple[]>([]);
  const rippleIdRef = useRef(0);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const patternRef = useRef<Pattern | null>(null);
  patternRef.current = pattern;
  // Bar anchor in metronome-time (ms since metronome started).
  const barAnchorMetroRef = useRef(0);
  const tapsRef = useRef<number[]>([]);
  const phaseBeatsRef = useRef(0);
  const roundCountRef = useRef(0);
  const totalScoreRef = useRef(0);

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

  const handleStart = useCallback(() => {
    setLastResult(null);
    setTotalScore(0);
    setRoundCount(0);
    roundCountRef.current = 0;
    totalScoreRef.current = 0;
    progressAnim.setValue(0);
    phaseBeatsRef.current = 0;
    setCountNumber(0);
    setPattern(null);
    patternRef.current = null;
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
    scoreFade.setValue(0);
    countFade.setValue(0);
    circleActiveOpacity.setValue(0);
    circlePulse.setValue(1);
    animate(menuFade, 1, 200);
  }, [animate, gameFade, menuFade, notationFade, scoreFade, countFade, circleActiveOpacity, circlePulse]);

  // onBeat is called by the metronome with minimal blocking. Keep state work
  // as lean as possible.
  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number; barBeat: number }) => {
      const m = modeRef.current;
      if (m === "menu") return;
      phaseBeatsRef.current++;
      const beatsIn = phaseBeatsRef.current;
      // Next beat's absolute metro time — used as the anchor when we flip
      // into a new bar on the following tick.
      const nextBarAnchor = (globalBeat + 1) * BEAT_MS;

      // Subtle pulse on every beat when tapping
      if (m === "tap") {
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
      }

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
          const p = generatePattern();
          patternRef.current = p;
          modeRef.current = "ready";
          phaseBeatsRef.current = 0;
          barAnchorMetroRef.current = nextBarAnchor;
          setPattern(p);
          setMode("ready");
          animate(notationFade, 1, 180);
        }
        return;
      }

      if (m === "ready") {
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
          if (!p) return;
          const expected = expectedOnsetsMs(p, BEAT_MS);
          const result = matchTaps(expected, tapsRef.current);

          roundCountRef.current += 1;
          const n = roundCountRef.current;
          totalScoreRef.current =
            (totalScoreRef.current * (n - 1) + result.score) / n;
          const next = totalScoreRef.current;

          setLastResult(result);
          setRoundCount(n);
          setTotalScore(next);

          Animated.timing(progressAnim, {
            toValue: next / 100,
            duration: 400,
            easing: Easing.out(Easing.ease),
            useNativeDriver: false,
          }).start();

          modeRef.current = "score";
          phaseBeatsRef.current = 0;
          barAnchorMetroRef.current = nextBarAnchor;
          setMode("score");
          animate(circleActiveOpacity, 0, 160);
          animate(notationFade, 0.3, 180);
          animate(scoreFade, 1, 180);
        }
        return;
      }

      if (m === "score") {
        if (beatsIn >= 4) {
          const p = generatePattern();
          patternRef.current = p;
          modeRef.current = "ready";
          phaseBeatsRef.current = 0;
          barAnchorMetroRef.current = nextBarAnchor;
          setLastResult(null);
          setPattern(p);
          setMode("ready");
          animate(scoreFade, 0, 160);
          animate(notationFade, 1, 180);
        }
        return;
      }
    },
    [
      animate,
      circlePulse,
      circleActiveOpacity,
      countFade,
      notationFade,
      scoreFade,
      progressAnim,
    ],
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

  const circleLabel = useMemo(() => {
    if (mode === "tap") return "Tap";
    if (mode === "score" && lastResult) return `${lastResult.score}%`;
    return "Ready";
  }, [mode, lastResult]);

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
        <View
          style={[
            styles.topBar,
            { paddingTop: insets.top + 10, paddingLeft: insets.left + 14, paddingRight: insets.right + 14 },
          ]}
        >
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

          {mode === "score" && lastResult && (
            <Animated.View style={[styles.scoreBox, { opacity: scoreFade }]}>
              <Text style={styles.scoreLabel}>round</Text>
              <Text style={styles.scoreValue}>{lastResult.score}%</Text>
              <Text style={styles.scoreDetail}>
                {lastResult.matched}/{lastResult.expected} hits · avg ±
                {lastResult.avgErrorMs}ms
              </Text>
            </Animated.View>
          )}
        </View>

        <View style={[styles.circleWrap, { paddingBottom: insets.bottom + 40 }]}>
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
              styles.circleBase,
              { transform: [{ scale: circlePulse }] },
            ]}
          >
            {/* Idle ring */}
            <View style={[styles.circleLayer, styles.circleIdle]} />
            {/* Active ring fades in on top */}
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
                  mode === "tap" && { color: C.accent },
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
    height: CIRCLE_SIZE + 80,
  },
  rippleContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  ripple: {
    position: "absolute",
    bottom: 40,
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
  circleIdle: {
    borderWidth: 2,
    borderColor: C.dim,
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
    fontSize: 20,
    fontWeight: "600",
    letterSpacing: 1,
  },
});
