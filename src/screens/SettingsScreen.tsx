import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LEVEL_INFO, LEVELS, type Level } from "../rhythm";
import { BPM_MAX, BPM_MIN, GUIDE_INFO, LENGTHS, type Settings } from "../settings";
import { Button, C, Field, Segmented, Stepper } from "../ui";

export function SettingsScreen({
  settings: s,
  onChange,
  onDone,
  onCalibrate,
}: {
  settings: Settings;
  onChange: (p: Partial<Settings>) => void;
  onDone: () => void;
  onCalibrate: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Text style={styles.title}>Settings</Text>
        <Button label="Done" onPress={onDone} testID="settings-done" />
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 30 }]}>
        <Field label="Tempo">
          <Stepper value={s.bpm} step={5} min={BPM_MIN} max={BPM_MAX} format={(v) => `${v} BPM`} onChange={(bpm) => onChange({ bpm })} testID="bpm" />
        </Field>

        <Field label="Time signature">
          <Segmented
            testID="meter"
            value={s.beatsPerBar}
            onChange={(beatsPerBar) => onChange({ beatsPerBar })}
            options={[
              { value: 2, label: "2/4" },
              { value: 3, label: "3/4" },
              { value: 4, label: "4/4" },
            ]}
          />
        </Field>

        <Field label="Level" hint={`${LEVEL_INFO[s.level].name} — adds ${LEVEL_INFO[s.level].adds}`}>
          <Segmented<Level>
            testID="level"
            value={s.level}
            onChange={(level) => onChange({ level })}
            options={LEVELS.map((l) => ({ value: l, label: String(l) }))}
          />
        </Field>

        <Field label="Phrase length" hint={s.mode === "flow" ? "Flow mode always streams single bars." : "Longer phrases train reading further ahead."}>
          <Segmented
            testID="bars"
            value={s.phraseBars}
            onChange={(phraseBars) => onChange({ phraseBars })}
            options={[
              { value: 1, label: "1 bar" },
              { value: 2, label: "2 bars" },
            ]}
          />
        </Field>

        <Field
          label="Session length"
          hint={`Sight-read: ${LENGTHS.sightread[s.length]} phrases · Flow: ${LENGTHS.flow[s.length]} bars · Practice is open-ended`}
        >
          <Segmented
            testID="length"
            value={s.length}
            onChange={(length) => onChange({ length })}
            options={[
              { value: "short", label: "Short" },
              { value: "medium", label: "Medium" },
              { value: "long", label: "Long" },
            ]}
          />
        </Field>

        <Field label="Guides" hint={GUIDE_INFO[s.guides]}>
          <Segmented
            testID="guides"
            value={s.guides}
            onChange={(guides) => onChange({ guides })}
            options={[
              { value: "full", label: "Full" },
              { value: "cursor", label: "Cursor" },
              { value: "off", label: "Off" },
            ]}
          />
        </Field>

        <Field
          label="Tap latency offset"
          hint="Compensates for audio and touch delay on this device (Bluetooth headphones add a lot). Calibrate once per setup."
        >
          <Stepper
            value={s.tapOffsetMs}
            step={5}
            min={-150}
            max={400}
            format={(v) => `${v > 0 ? "+" : ""}${v} ms`}
            onChange={(tapOffsetMs) => onChange({ tapOffsetMs })}
            testID="offset"
          />
          <Button label="Calibrate…" onPress={onCalibrate} style={{ marginTop: 10 }} testID="calibrate" />
        </Field>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 10 },
  title: { color: C.text, fontSize: 26, fontWeight: "700" },
  body: { paddingHorizontal: 20, paddingTop: 10 },
});
