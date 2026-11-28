// Shared look & small controls (no UI library: plain RN components).

import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import type { StaffColors } from "./notation";

export const C = {
  bg: "#0a0a0f",
  card: "#14141c",
  cardHi: "#1c1c27",
  text: "#ffffff",
  subtle: "#b8b8c4",
  dim: "#5a5a68",
  line: "#2a2a36",
  accent: "#4ade80",
  accentFaint: "rgba(74, 222, 128, 0.12)",
  amber: "#fbbf24",
  error: "#ff6b6b",
};

export const STAFF_COLORS: StaffColors = {
  ink: "#f4f4f8",
  dim: "#6a6a78",
  hit: C.accent,
  loose: C.amber,
  miss: C.error,
  cursor: C.accent,
};

export function Button({
  label,
  onPress,
  kind = "secondary",
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "ghost";
  style?: ViewStyle;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        kind === "primary" && styles.btnPrimary,
        kind === "ghost" && styles.btnGhost,
        pressed && { opacity: 0.7 },
        style,
      ]}
    >
      <Text style={[styles.btnText, kind === "primary" && { color: C.bg }]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  testID,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  testID?: string;
}) {
  return (
    <View style={styles.seg} testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            testID={testID ? `${testID}-${o.value}` : undefined}
            onPress={() => onChange(o.value)}
            style={[styles.segItem, on && styles.segItemOn]}
          >
            <Text style={[styles.segText, on && styles.segTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({
  value,
  format,
  onChange,
  step,
  min,
  max,
  testID,
}: {
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  step: number;
  min: number;
  max: number;
  testID?: string;
}) {
  return (
    <View style={styles.stepper}>
      <Pressable testID={testID && `${testID}-minus`} onPress={() => onChange(Math.max(min, value - step))} style={styles.stepBtn}>
        <Text style={styles.stepBtnText}>−</Text>
      </Pressable>
      <Text style={styles.stepValue}>{format(value)}</Text>
      <Pressable testID={testID && `${testID}-plus`} onPress={() => onChange(Math.min(max, value + step))} style={styles.stepBtn}>
        <Text style={styles.stepBtnText}>+</Text>
      </Pressable>
    </View>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export const styles = StyleSheet.create({
  btn: {
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPrimary: { backgroundColor: C.accent, borderColor: C.accent, paddingVertical: 15, borderRadius: 18 },
  btnGhost: { borderColor: "transparent" },
  btnText: { color: C.text, fontSize: 15, fontWeight: "600" },
  seg: {
    flexDirection: "row",
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  segItem: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: "center" },
  segItemOn: { backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.accent },
  segText: { color: C.subtle, fontSize: 14, fontWeight: "600" },
  segTextOn: { color: C.accent },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 3,
  },
  stepBtn: { width: 48, paddingVertical: 8, alignItems: "center", borderRadius: 9, backgroundColor: C.cardHi },
  stepBtnText: { color: C.text, fontSize: 22, fontWeight: "500" },
  stepValue: { flex: 1, textAlign: "center", color: C.text, fontSize: 17, fontWeight: "600", fontVariant: ["tabular-nums"] },
  field: { marginBottom: 22 },
  fieldLabel: { color: C.subtle, fontSize: 12, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase", marginBottom: 8 },
  fieldHint: { color: C.dim, fontSize: 12, marginTop: 6 },
});
