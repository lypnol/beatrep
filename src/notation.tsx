import { StyleSheet, Text, View } from "react-native";
import { BAR_TICKS, Element, Pattern } from "./rhythm";

type Props = {
  pattern: Pattern;
  width: number;
  color: string;
};

// Unicode music glyphs (SMP). iOS system font renders these well in most
// recent versions.
function glyph(el: Element): string {
  if (el.isRest) {
    switch (el.kind) {
      case "whole":
        return "\u{1D13B}"; // 𝄻
      case "half":
        return "\u{1D13C}"; // 𝄼
      case "dotted-quarter":
      case "quarter":
        return "\u{1D13D}"; // 𝄽
      case "dotted-eighth":
      case "eighth":
      case "triplet-eighth":
        return "\u{1D13E}"; // 𝄾
      case "sixteenth":
      case "sextuplet":
        return "\u{1D13F}"; // 𝄿
    }
  }
  switch (el.kind) {
    case "whole":
      return "\u{1D15D}"; // 𝅝
    case "half":
      return "\u{1D15E}"; // 𝅗𝅥
    case "dotted-quarter":
    case "quarter":
      return "\u{1D15F}"; // 𝅘𝅥
    case "dotted-eighth":
    case "eighth":
    case "triplet-eighth":
      return "\u{1D160}"; // 𝅘𝅥𝅮
    case "sixteenth":
    case "sextuplet":
      return "\u{1D161}"; // 𝅘𝅥𝅯
  }
}

function isDotted(kind: Element["kind"]) {
  return kind === "dotted-quarter" || kind === "dotted-eighth";
}

type Block =
  | { type: "single"; el: Element }
  | { type: "group"; kind: "triplet" | "sextuplet"; elements: Element[]; ticks: number };

function groupElements(els: Element[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < els.length) {
    const e = els[i];
    if (e.groupId != null && e.groupKind) {
      const gid = e.groupId;
      const group: Element[] = [];
      let ticks = 0;
      while (i < els.length && els[i].groupId === gid) {
        group.push(els[i]);
        ticks += els[i].ticks;
        i++;
      }
      out.push({ type: "group", kind: e.groupKind, elements: group, ticks });
    } else {
      out.push({ type: "single", el: e });
      i++;
    }
  }
  return out;
}

export function Notation({ pattern, width, color }: Props) {
  const blocks = groupElements(pattern.elements);
  return (
    <View style={[styles.row, { width }]}>
      {blocks.map((b, i) => {
        const flex =
          b.type === "single" ? b.el.ticks / BAR_TICKS : b.ticks / BAR_TICKS;
        if (b.type === "single") {
          return (
            <View key={i} style={[styles.cell, { flex }]}>
              <Text style={[styles.note, { color }]}>
                {glyph(b.el)}
                {isDotted(b.el.kind) && !b.el.isRest ? "·" : ""}
              </Text>
            </View>
          );
        }
        return (
          <View key={i} style={[styles.group, { flex }]}>
            <Text style={[styles.groupLabel, { color }]}>
              {b.kind === "triplet" ? "3" : "6"}
            </Text>
            <View style={styles.groupRow}>
              {b.elements.map((el, j) => (
                <View key={j} style={styles.groupCell}>
                  <Text style={[styles.note, { color }]}>{glyph(el)}</Text>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cell: {
    alignItems: "center",
    justifyContent: "center",
  },
  note: {
    fontSize: 56,
    lineHeight: 72,
    textAlign: "center",
  },
  group: {
    alignItems: "center",
    justifyContent: "flex-end",
  },
  groupLabel: {
    fontSize: 14,
    fontWeight: "600",
    marginBottom: -4,
  },
  groupRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  groupCell: {
    flex: 1,
    alignItems: "center",
  },
});
