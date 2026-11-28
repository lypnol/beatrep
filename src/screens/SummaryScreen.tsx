import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MODE_INFO } from "../settings";
import { Button, C } from "../ui";
import { type SessionSummary, tendency } from "./GameScreen";

function bestStreak(scores: number[], min: number) {
  let best = 0;
  let cur = 0;
  for (const s of scores) {
    cur = s >= min ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

function advice(s: SessionSummary): string {
  const hitRate = s.expected ? s.matched / s.expected : 0;
  if (hitRate < 0.7) return "Many notes were missed — slow the tempo down or drop a level, and count the beats out loud.";
  if (s.extraTaps > s.bars) return "Lots of extra taps — watch the rests and long or dotted values; only tap where a note starts.";
  if (s.meanSignedErrorMs < -25) return "You tend to rush. Feel each click land before you tap; try 'Guides: Cursor'.";
  if (s.meanSignedErrorMs > 25) return "You tend to drag. Look one beat ahead so you're ready before the note arrives.";
  if (s.score >= 90) return "Excellent. Try a faster tempo, the next level, or turn the guides off.";
  return "Solid. Keep going — consistency comes from reading ahead, not reacting.";
}

export function SummaryScreen({
  summary: s,
  onAgain,
  onMenu,
}: {
  summary: SessionSummary;
  onAgain: () => void;
  onMenu: () => void;
}) {
  const insets = useSafeAreaInsets();
  const color = s.score >= 85 ? C.accent : s.score >= 60 ? C.amber : C.error;
  const stats: [string, string][] = [
    ["Notes hit", `${s.matched} / ${s.expected}`],
    ["Timing spread", `±${s.avgErrorMs} ms`],
    ["Tendency", tendency(s.meanSignedErrorMs)],
    ["Extra taps", String(s.extraTaps)],
    ["Bars played", String(s.bars)],
    ["Best streak (85%+)", `${bestStreak(s.barScores, 85)} bars`],
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={[styles.wrap, { paddingTop: insets.top + 30, paddingBottom: insets.bottom + 24 }]}
    >
      <Text style={styles.kicker}>
        {MODE_INFO[s.settings.mode].title} · {s.settings.bpm} BPM · {s.settings.beatsPerBar}/4 · Level {s.settings.level}
      </Text>
      <Text style={[styles.score, { color }]} testID="summary-score">
        {s.score}%
      </Text>
      <Text style={styles.advice}>{advice(s)}</Text>

      <View style={styles.chart}>
        {s.barScores.map((v, i) => (
          <View key={i} style={styles.barSlot}>
            <View
              style={[
                styles.bar,
                { height: `${Math.max(4, v)}%`, backgroundColor: v >= 85 ? C.accent : v >= 60 ? C.amber : C.error },
              ]}
            />
          </View>
        ))}
      </View>
      <Text style={styles.chartLabel}>score per bar</Text>

      <View style={styles.grid}>
        {stats.map(([k, v]) => (
          <View key={k} style={styles.cell}>
            <Text style={styles.cellValue}>{v}</Text>
            <Text style={styles.cellLabel}>{k}</Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <Button label="Menu" onPress={onMenu} style={{ flex: 1 }} testID="summary-menu" />
        <Button label="Again" kind="primary" onPress={onAgain} style={{ flex: 2 }} testID="summary-again" />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, alignItems: "center" },
  kicker: { color: C.subtle, fontSize: 13 },
  score: { fontSize: 72, fontWeight: "800", marginTop: 6, fontVariant: ["tabular-nums"] },
  advice: { color: C.text, fontSize: 15, textAlign: "center", lineHeight: 21, marginTop: 4, marginBottom: 20 },
  chart: {
    alignSelf: "stretch",
    height: 70,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    padding: 8,
    backgroundColor: C.card,
    borderRadius: 12,
  },
  barSlot: { flex: 1, height: "100%", justifyContent: "flex-end" },
  bar: { borderRadius: 2, minHeight: 2 },
  chartLabel: { color: C.dim, fontSize: 11, marginTop: 6, marginBottom: 16 },
  grid: { alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { width: "48%", flexGrow: 1, backgroundColor: C.card, borderRadius: 12, padding: 12 },
  cellValue: { color: C.text, fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cellLabel: { color: C.dim, fontSize: 12, marginTop: 2 },
  actions: { alignSelf: "stretch", flexDirection: "row", gap: 10, marginTop: 24 },
});
