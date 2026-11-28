import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Mode } from "../engine";
import { Staff } from "../notation";
import type { Pattern } from "../rhythm";
import { LENGTHS, MODE_INFO, type Settings, settingsSummary } from "../settings";
import { Button, C, STAFF_COLORS } from "../ui";

const MODES: Mode[] = ["practice", "sightread", "flow"];

// A fixed, friendly bar for the title card.
const DEMO: Pattern = {
  beats: 4,
  elements: [
    { kind: "quarter", ticks: 24, startTick: 0, isRest: false },
    { kind: "quarter", ticks: 24, startTick: 24, isRest: true },
    { kind: "eighth", ticks: 12, startTick: 48, isRest: false, groupId: 1, groupKind: "beam" },
    { kind: "eighth", ticks: 12, startTick: 60, isRest: false, groupId: 1, groupKind: "beam" },
    { kind: "dotted-eighth", ticks: 18, startTick: 72, isRest: false, groupId: 2, groupKind: "beam" },
    { kind: "sixteenth", ticks: 6, startTick: 90, isRest: false, groupId: 2, groupKind: "beam" },
  ],
};

export function MenuScreen({
  settings,
  onChange,
  onStart,
  onSettings,
}: {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
  onStart: () => void;
  onSettings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const length = settings.mode === "practice" ? null : LENGTHS[settings.mode][settings.length];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={[styles.wrap, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 24 }]}
    >
      <Text style={styles.brand}>beatrep</Text>
      <Text style={styles.tag}>rhythm sight-reading trainer</Text>
      <View style={styles.demo}>
        <Staff pattern={DEMO} width={Math.min(width - 40, 420)} colors={STAFF_COLORS} showTimeSig barMs={2400} space={11} />
      </View>

      <View style={styles.modes}>
        {MODES.map((m) => {
          const on = settings.mode === m;
          return (
            <Pressable
              key={m}
              testID={`mode-${m}`}
              onPress={() => onChange({ mode: m })}
              style={[styles.card, on && styles.cardOn]}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, on && { color: C.accent }]}>{MODE_INFO[m].title}</Text>
                <View style={[styles.radio, on && styles.radioOn]} />
              </View>
              <Text style={styles.cardBlurb}>{MODE_INFO[m].blurb}</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable onPress={onSettings} style={styles.summary} testID="open-settings">
        <View style={{ flex: 1 }}>
          <Text style={styles.summaryText}>{settingsSummary(settings)}</Text>
          {length != null && (
            <Text style={styles.summarySub}>
              {length} {settings.mode === "flow" ? "bars" : "phrases"} · guides {settings.guides}
            </Text>
          )}
          {length == null && <Text style={styles.summarySub}>guides {settings.guides}</Text>}
        </View>
        <Text style={styles.summaryEdit}>Settings ›</Text>
      </Pressable>

      <Button label="Start" kind="primary" onPress={onStart} testID="start" style={{ alignSelf: "stretch" }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, alignItems: "center" },
  brand: { color: C.text, fontSize: 40, fontWeight: "700", letterSpacing: 1 },
  tag: { color: C.subtle, fontSize: 14, marginTop: 4 },
  demo: { marginVertical: 18, opacity: 0.9 },
  modes: { alignSelf: "stretch", gap: 10 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.card },
  cardOn: { borderColor: C.accent, backgroundColor: C.cardHi },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { color: C.text, fontSize: 17, fontWeight: "700" },
  cardBlurb: { color: C.subtle, fontSize: 13, marginTop: 4, lineHeight: 18 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: C.dim },
  radioOn: { borderColor: C.accent, backgroundColor: C.accent },
  summary: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
  },
  summaryText: { color: C.text, fontSize: 14, fontWeight: "600" },
  summarySub: { color: C.dim, fontSize: 12, marginTop: 3 },
  summaryEdit: { color: C.accent, fontSize: 14, fontWeight: "600" },
});
