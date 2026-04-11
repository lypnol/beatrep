import { StyleSheet, Text, View } from "react-native";
import { BAR_TICKS, Element, Pattern } from "./rhythm";

type Props = {
  pattern: Pattern;
  width: number;
  color: string;
};

// SMuFL PUA codepoints (Bravura / BravuraText).
// These are composite glyphs (notehead + stem + flag), rendered inline.
const NOTE: Record<string, string> = {
  whole: "\uE1D2", // noteWhole
  half: "\uE1D3", // noteHalfUp
  "dotted-quarter": "\uE1D5",
  quarter: "\uE1D5", // noteQuarterUp
  "dotted-eighth": "\uE1D7",
  eighth: "\uE1D7", // note8thUp
  sixteenth: "\uE1D9", // note16thUp
  "triplet-eighth": "\uE1D7",
  sextuplet: "\uE1D9",
};

const REST: Record<string, string> = {
  whole: "\uE4E3",
  half: "\uE4E4",
  "dotted-quarter": "\uE4E5",
  quarter: "\uE4E5",
  "dotted-eighth": "\uE4E6",
  eighth: "\uE4E6",
  sixteenth: "\uE4E7",
  "triplet-eighth": "\uE4E6",
  sextuplet: "\uE4E7",
};

const AUGMENTATION_DOT = "\uE1E7";

function glyph(el: Element): string {
  const base = el.isRest ? REST[el.kind] : NOTE[el.kind];
  const dotted = el.kind === "dotted-quarter" || el.kind === "dotted-eighth";
  return dotted ? base + AUGMENTATION_DOT : base;
}

type Block =
  | { type: "single"; el: Element }
  | {
      type: "group";
      kind: "triplet" | "sextuplet";
      elements: Element[];
      ticks: number;
    };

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
              <Text style={[styles.note, { color }]}>{glyph(b.el)}</Text>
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
    alignItems: "flex-end",
    justifyContent: "space-between",
    height: 120,
  },
  cell: {
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
  },
  note: {
    fontFamily: "BravuraText",
    fontSize: 72,
    lineHeight: 96,
    textAlign: "center",
    includeFontPadding: false,
  },
  group: {
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
  },
  groupLabel: {
    fontFamily: "System",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: -6,
  },
  groupRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    alignSelf: "stretch",
  },
  groupCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
  },
});
