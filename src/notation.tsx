import { StyleSheet, Text, View } from "react-native";
import Svg, {
  Ellipse,
  G,
  Rect,
  Text as SvgText,
} from "react-native-svg";
import { BAR_TICKS, Element, GroupKind, Pattern } from "./rhythm";

type Props = {
  pattern: Pattern;
  width: number;
  color: string;
};

// SMuFL PUA codepoints (Bravura / BravuraText) for standalone glyphs.
const NOTE: Record<string, string> = {
  whole: "\uE1D2",
  half: "\uE1D3",
  "dotted-quarter": "\uE1D5",
  quarter: "\uE1D5",
  "dotted-eighth": "\uE1D7",
  eighth: "\uE1D7",
  sixteenth: "\uE1D9",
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
const AUG_DOT = "\uE1E7";

function glyph(el: Element): string {
  const base = el.isRest ? REST[el.kind] : NOTE[el.kind];
  const dotted = el.kind === "dotted-quarter" || el.kind === "dotted-eighth";
  return dotted ? base + AUG_DOT : base;
}

type Block =
  | { type: "single"; el: Element }
  | {
      type: "group";
      kind: GroupKind;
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

// ----- Beamed group rendering (react-native-svg) -----

const GROUP_HEIGHT = 110;
const BASELINE_Y = 80; // notehead vertical center
const STEM_HEIGHT = 46;
const BEAM_Y = BASELINE_Y - STEM_HEIGHT;
const BEAM_THICKNESS = 4.5;
const BEAM_GAP = 3.2;
const NOTEHEAD_RX = 6.8;
const NOTEHEAD_RY = 5.0;
const STEM_WIDTH = 1.8;

function beamCount(kind: GroupKind): number {
  return kind === "beam-sixteenth" || kind === "sextuplet" ? 2 : 1;
}

function BeamedGroup({
  elements,
  width,
  color,
  kind,
}: {
  elements: Element[];
  width: number;
  color: string;
  kind: GroupKind;
}) {
  const n = elements.length;
  const positions = elements.map((_, i) => ((i + 0.5) / n) * width);
  const beams = beamCount(kind);
  const showLabel = kind === "triplet" || kind === "sextuplet";
  const label = kind === "triplet" ? "3" : "6";

  // Stem right-edge x for beam endpoints
  const stemX = (p: number) => p + NOTEHEAD_RX - STEM_WIDTH / 2;

  const beamBottom = BEAM_Y + beams * BEAM_THICKNESS + (beams - 1) * BEAM_GAP;

  return (
    <Svg width={width} height={GROUP_HEIGHT}>
      {showLabel && (
        <SvgText
          x={width / 2}
          y={BEAM_Y - 8}
          fill={color}
          fontSize={12}
          fontWeight="bold"
          textAnchor="middle"
        >
          {label}
        </SvgText>
      )}

      {/* Beam bars across all stems */}
      {Array.from({ length: beams }).map((_, bi) => (
        <Rect
          key={`beam-${bi}`}
          x={stemX(positions[0]) - STEM_WIDTH / 2}
          y={BEAM_Y + bi * (BEAM_THICKNESS + BEAM_GAP)}
          width={stemX(positions[n - 1]) - stemX(positions[0]) + STEM_WIDTH}
          height={BEAM_THICKNESS}
          fill={color}
        />
      ))}

      {/* Stems */}
      {positions.map((x, i) => (
        <Rect
          key={`stem-${i}`}
          x={stemX(x) - STEM_WIDTH / 2}
          y={beamBottom}
          width={STEM_WIDTH}
          height={BASELINE_Y - beamBottom}
          fill={color}
        />
      ))}

      {/* Noteheads — handle rests by swapping to a small square placeholder */}
      {positions.map((x, i) => {
        const el = elements[i];
        if (el.isRest) {
          return (
            <Rect
              key={`rest-${i}`}
              x={x - 4}
              y={BASELINE_Y - 3}
              width={8}
              height={6}
              fill={color}
              opacity={0.5}
            />
          );
        }
        return (
          <G
            key={`nh-${i}`}
            transform={`translate(${x} ${BASELINE_Y}) rotate(-20)`}
          >
            <Ellipse
              cx={0}
              cy={0}
              rx={NOTEHEAD_RX}
              ry={NOTEHEAD_RY}
              fill={color}
            />
          </G>
        );
      })}
    </Svg>
  );
}

// ----- Main component -----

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
          <View key={i} style={[styles.groupCell, { flex }]}>
            <BeamedGroup
              elements={b.elements}
              width={Math.max(60, flex * width)}
              color={color}
              kind={b.kind}
            />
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
    height: GROUP_HEIGHT,
  },
  cell: {
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
  },
  groupCell: {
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
});
