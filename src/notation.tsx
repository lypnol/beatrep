import { StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  Ellipse,
  G,
  Path,
  Rect,
  Text as SvgText,
} from "react-native-svg";
import { BAR_TICKS, Element, GroupKind, Pattern } from "./rhythm";

type Props = {
  pattern: Pattern;
  width: number;
  color: string;
};

// ----- Constants shared by all SVG note rendering -----

const CANVAS_H = 100;
const BASELINE_Y = 72;
const STEM_H = 44;
const BEAM_Y = BASELINE_Y - STEM_H;
const BEAM_THICK = 4;
const BEAM_GAP = 3.5;
const NH_RX = 6.5;
const NH_RY = 4.8;
const STEM_W = 1.6;

// ----- Helpers -----

function isFilled(kind: string): boolean {
  return kind !== "whole" && kind !== "half";
}

function hasStem(kind: string): boolean {
  return kind !== "whole";
}

function flagCount(kind: string): number {
  if (kind === "eighth" || kind === "dotted-eighth" || kind === "triplet-eighth")
    return 1;
  if (kind === "sixteenth" || kind === "sextuplet") return 2;
  return 0;
}

function isDotted(kind: string): boolean {
  return kind === "dotted-quarter" || kind === "dotted-eighth";
}

// ----- Single note (SVG) -----

function NoteGlyph({
  el,
  width: w,
  color,
}: {
  el: Element;
  width: number;
  color: string;
}) {
  if (el.isRest) {
    return <RestGlyph kind={el.kind} color={color} />;
  }

  const cx = w / 2;
  const stemTopY = BEAM_Y;
  const stemRightX = cx + NH_RX - STEM_W / 2;
  const filled = isFilled(el.kind);
  const stem = hasStem(el.kind);
  const flags = flagCount(el.kind);
  const dot = isDotted(el.kind);

  return (
    <Svg width={w} height={CANVAS_H}>
      {/* Notehead */}
      <G transform={`translate(${cx} ${BASELINE_Y}) rotate(-20)`}>
        <Ellipse
          cx={0}
          cy={0}
          rx={NH_RX}
          ry={NH_RY}
          fill={filled ? color : "none"}
          stroke={color}
          strokeWidth={filled ? 0 : 1.8}
        />
      </G>
      {/* Stem */}
      {stem && (
        <Rect
          x={stemRightX}
          y={stemTopY}
          width={STEM_W}
          height={BASELINE_Y - stemTopY}
          fill={color}
        />
      )}
      {/* Flags */}
      {flags >= 1 && (
        <Path
          d={`M ${stemRightX + STEM_W} ${stemTopY} C ${stemRightX + 5} ${stemTopY + 12}, ${stemRightX + 13} ${stemTopY + 10}, ${stemRightX + 10} ${stemTopY + 22}`}
          stroke={color}
          strokeWidth={2.2}
          fill="none"
        />
      )}
      {flags >= 2 && (
        <Path
          d={`M ${stemRightX + STEM_W} ${stemTopY + 9} C ${stemRightX + 5} ${stemTopY + 21}, ${stemRightX + 13} ${stemTopY + 19}, ${stemRightX + 10} ${stemTopY + 31}`}
          stroke={color}
          strokeWidth={2.2}
          fill="none"
        />
      )}
      {/* Augmentation dot */}
      {dot && (
        <Circle cx={cx + NH_RX + 7} cy={BASELINE_Y - 2} r={2.2} fill={color} />
      )}
    </Svg>
  );
}

// ----- Rest (BravuraText via Text) -----

const REST_GLYPH: Record<string, string> = {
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

function RestGlyph({ kind, color }: { kind: string; color: string }) {
  return (
    <View style={styles.restWrap}>
      <Text style={[styles.restText, { color }]}>{REST_GLYPH[kind] ?? "\uE4E5"}</Text>
    </View>
  );
}

// ----- Beamed group (SVG) -----

function beamCountForKind(kind: GroupKind): number {
  return kind === "beam-sixteenth" || kind === "sextuplet" ? 2 : 1;
}

function BeamedGroup({
  elements,
  width: w,
  color,
  kind,
}: {
  elements: Element[];
  width: number;
  color: string;
  kind: GroupKind;
}) {
  const n = elements.length;
  const positions = elements.map((_, i) => ((i + 0.5) / n) * w);
  const beams = beamCountForKind(kind);
  const showLabel = kind === "triplet" || kind === "sextuplet";
  const label = kind === "triplet" ? "3" : "6";
  const stemX = (p: number) => p + NH_RX - STEM_W / 2;
  const beamBottom = BEAM_Y + beams * BEAM_THICK + (beams - 1) * BEAM_GAP;

  return (
    <Svg width={w} height={CANVAS_H}>
      {showLabel && (
        <SvgText
          x={w / 2}
          y={BEAM_Y - 6}
          fill={color}
          fontSize={12}
          fontWeight="bold"
          textAnchor="middle"
        >
          {label}
        </SvgText>
      )}

      {/* Beams */}
      {Array.from({ length: beams }).map((_, bi) => (
        <Rect
          key={`b${bi}`}
          x={stemX(positions[0]) - STEM_W / 2}
          y={BEAM_Y + bi * (BEAM_THICK + BEAM_GAP)}
          width={stemX(positions[n - 1]) - stemX(positions[0]) + STEM_W}
          height={BEAM_THICK}
          fill={color}
        />
      ))}

      {/* Stems */}
      {positions.map((x, i) => (
        <Rect
          key={`s${i}`}
          x={stemX(x) - STEM_W / 2}
          y={beamBottom}
          width={STEM_W}
          height={BASELINE_Y - beamBottom}
          fill={color}
        />
      ))}

      {/* Noteheads / rest placeholders */}
      {positions.map((x, i) => {
        const el = elements[i];
        if (el.isRest) {
          return (
            <Rect
              key={`r${i}`}
              x={x - 4}
              y={BASELINE_Y - 3}
              width={8}
              height={6}
              fill={color}
              opacity={0.45}
            />
          );
        }
        return (
          <G
            key={`n${i}`}
            transform={`translate(${x} ${BASELINE_Y}) rotate(-20)`}
          >
            <Ellipse cx={0} cy={0} rx={NH_RX} ry={NH_RY} fill={color} />
          </G>
        );
      })}
    </Svg>
  );
}

// ----- Grouping -----

type Block =
  | { type: "single"; el: Element }
  | { type: "group"; kind: GroupKind; elements: Element[]; ticks: number };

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
              <NoteGlyph
                el={b.el}
                width={Math.max(36, flex * width)}
                color={color}
              />
            </View>
          );
        }
        return (
          <View key={i} style={[styles.cell, { flex }]}>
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
    height: CANVAS_H,
  },
  cell: {
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
  },
  restWrap: {
    height: CANVAS_H,
    alignItems: "center",
    justifyContent: "center",
  },
  restText: {
    fontFamily: "BravuraText",
    fontSize: 56,
    lineHeight: 72,
    textAlign: "center",
    includeFontPadding: false,
  },
});
