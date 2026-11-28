import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMetronome } from "../metronome";
import { getMetronomeTime, prepareMetronome } from "../sounds";
import { Button, C } from "../ui";

const LISTEN_BEATS = 4;
const TAP_BEATS = 16;
const MIN_TAPS = 8;

/** Median and spread of each tap's offset from its nearest click. */
export function measureOffset(taps: number[], beatMs: number, fromMs: number) {
  const d = taps
    .filter((t) => t >= fromMs)
    .map((t) => t - Math.round(t / beatMs) * beatMs)
    .sort((a, b) => a - b);
  if (d.length < MIN_TAPS) return null;
  const median = d[Math.floor(d.length / 2)];
  const spread = [...d.map((x) => Math.abs(x - median))].sort((a, b) => a - b)[Math.floor(d.length / 2)];
  return { median: Math.round(median), spread: Math.round(spread), count: d.length };
}

export function CalibrateScreen({
  bpm,
  onSave,
  onCancel,
}: {
  bpm: number;
  onSave: (offsetMs: number) => void;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const beatMs = 60000 / bpm;
  const [phase, setPhase] = useState<"intro" | "loading" | "running" | "done">("intro");
  const [beat, setBeat] = useState(-1);
  const taps = useRef<number[]>([]);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const pulse = useRef(new Animated.Value(1)).current;

  const begin = useCallback(async () => {
    taps.current = [];
    setBeat(-1);
    setPhase("loading");
    await prepareMetronome(bpm, 4);
    setPhase("running");
  }, [bpm]);

  const onBeat = useCallback(
    ({ globalBeat }: { globalBeat: number }) => {
      setBeat(globalBeat);
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.12, duration: 60, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 160, useNativeDriver: true }),
      ]).start();
      if (globalBeat >= LISTEN_BEATS + TAP_BEATS) setPhase("done");
    },
    [pulse],
  );
  useMetronome({ beatMs, running: phase === "running", onBeat });

  useEffect(() => () => setPhase("done"), []);

  const tap = () => {
    if (phase !== "running") return;
    taps.current.push(getMetronomeTime());
    rerender();
  };

  const result = phase === "done" ? measureOffset(taps.current, beatMs, LISTEN_BEATS * beatMs - beatMs / 2) : null;
  const rounded = result ? Math.round(result.median / 5) * 5 : 0;
  const listening = phase === "running" && beat < LISTEN_BEATS;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.title}>Calibrate taps</Text>
      <Text style={styles.body}>
        {phase === "intro" &&
          "Use the same speaker or headphones you practise with. After one bar of listening, tap anywhere exactly with each click for four bars."}
        {phase === "loading" && "…"}
        {phase === "running" && (listening ? "Listen…" : `Tap with every click  (${taps.current.length})`)}
        {phase === "done" &&
          (result
            ? `Your taps land ${Math.abs(result.median)}ms ${result.median >= 0 ? "after" : "before"} the click (±${result.spread}ms over ${result.count} taps).`
            : "Not enough taps — try again and tap on every click.")}
      </Text>

      <View style={styles.pad} onTouchStart={tap} testID="calibrate-pad">
        <Animated.View style={[styles.dot, phase === "running" && !listening && styles.dotOn, { transform: [{ scale: pulse }] }]}>
          <Text style={styles.dotText}>{phase === "running" ? String((Math.max(beat, 0) % 4) + 1) : ""}</Text>
        </Animated.View>
      </View>

      <View style={styles.actions}>
        <Button label="Cancel" onPress={onCancel} style={{ flex: 1 }} />
        {phase === "intro" && <Button label="Begin" kind="primary" onPress={begin} style={{ flex: 2 }} testID="calibrate-begin" />}
        {phase === "done" && !result && <Button label="Retry" kind="primary" onPress={begin} style={{ flex: 2 }} />}
        {phase === "done" && result && (
          <Button label={`Use ${rounded > 0 ? "+" : ""}${rounded} ms`} kind="primary" onPress={() => onSave(rounded)} style={{ flex: 2 }} testID="calibrate-save" />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 22 },
  title: { color: C.text, fontSize: 26, fontWeight: "700" },
  body: { color: C.subtle, fontSize: 15, lineHeight: 22, marginTop: 10, minHeight: 66 },
  pad: { flex: 1, alignItems: "center", justifyContent: "center" },
  dot: {
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 2,
    borderColor: C.line,
    alignItems: "center",
    justifyContent: "center",
  },
  dotOn: { borderColor: C.accent, backgroundColor: C.accentFaint },
  dotText: { color: C.accent, fontSize: 36, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 10 },
});
