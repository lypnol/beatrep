import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { BAR_TICKS, Element, GroupKind, Pattern } from "./rhythm";

type Props = {
  pattern: Pattern;
  width: number;
  color: string;
};

// ----- Layout shared with the timeline -----
//
// Notation is proportional: each notehead is drawn at its onset, and onset
// tick → x is the same linear map the timeline uses, so the playhead crosses
// a notehead exactly when that note should be played.

export const NOTATION_PAD_L = 10;
export const NOTATION_PAD_R = 14;

export function notationInnerWidth(width: number) {
  return width - NOTATION_PAD_L - NOTATION_PAD_R;
}

export function tickToX(tick: number, width: number) {
  return NOTATION_PAD_L + (tick / BAR_TICKS) * notationInnerWidth(width);
}

// ----- Glyph constants -----

const CANVAS_H = 100;
const BASELINE_Y = 72;
const STEM_H = 44;
const BEAM_Y = BASELINE_Y - STEM_H;
const BEAM_THICK = 4;
const BEAM_GAP = 3.5;
const NH_RX = 6;
const NH_RY = 4.5;
const STEM_W = 1.6;
const PARTIAL_BEAM_W = 9;
const REST_BOX_W = 40;

function isFilled(kind: string) {
  return kind !== "whole" && kind !== "half";
}

function hasStem(kind: string) {
  return kind !== "whole";
}

function flagCount(kind: string) {
  if (kind === "eighth" || kind === "dotted-eighth" || kind === "triplet-eighth")
    return 1;
  if (kind === "sixteenth" || kind === "sextuplet") return 2;
  return 0;
}

function isDotted(kind: string) {
  return kind === "dotted-quarter" || kind === "dotted-eighth";
}

const stemX = (x: number) => x + NH_RX - STEM_W / 2;

function Notehead({ x, filled, color }: { x: number; filled: boolean; color: string }) {
  return (
    <G transform={`translate(${x} ${BASELINE_Y}) rotate(-20)`}>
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
  );
}

function Dot({ x, color }: { x: number; color: string }) {
  return <Circle cx={x + NH_RX + 6} cy={BASELINE_Y - 2} r={2.2} fill={color} />;
}

// ----- Single (flagged / unbeamed) note -----

function SingleNote({ el, x, color }: { el: Element; x: number; color: string }) {
  const sx = stemX(x);
  const flags = flagCount(el.kind);
  return (
    <G>
      <Notehead x={x} filled={isFilled(el.kind)} color={color} />
      {hasStem(el.kind) && (
        <Rect x={sx - STEM_W / 2} y={BEAM_Y} width={STEM_W} height={BASELINE_Y - BEAM_Y} fill={color} />
      )}
      {Array.from({ length: flags }).map((_, fi) => {
        const y = BEAM_Y + fi * 9;
        return (
          <Path
            key={fi}
            d={`M ${sx + STEM_W / 2} ${y} C ${sx + 5} ${y + 12}, ${sx + 13} ${y + 10}, ${sx + 10} ${y + 22}`}
            stroke={color}
            strokeWidth={2.2}
            fill="none"
          />
        );
      })}
      {isDotted(el.kind) && <Dot x={x} color={color} />}
    </G>
  );
}

// ----- Beamed group -----

function BeamedGroup({
  elements,
  xs,
  color,
  kind,
}: {
  elements: Element[];
  xs: number[];
  color: string;
  kind: GroupKind;
}) {
  const n = elements.length;
  const first = stemX(xs[0]) - STEM_W / 2;
  const last = stemX(xs[n - 1]) + STEM_W / 2;
  const beam2Y = BEAM_Y + BEAM_THICK + BEAM_GAP;
  const fullSecondBeam = kind === "beam-sixteenth" || kind === "sextuplet";
  const label = kind === "triplet" ? "3" : kind === "sextuplet" ? "6" : null;

  return (
    <G>
      {label && (
        <SvgText
          x={(first + last) / 2}
          y={BEAM_Y - 6}
          fill={color}
          fontSize={12}
          fontWeight="bold"
          textAnchor="middle"
        >
          {label}
        </SvgText>
      )}
      <Rect x={first} y={BEAM_Y} width={last - first} height={BEAM_THICK} fill={color} />
      {fullSecondBeam && (
        <Rect x={first} y={beam2Y} width={last - first} height={BEAM_THICK} fill={color} />
      )}
      {kind === "beam-dotted" && (
        // Partial beam on the sixteenth, pointing back toward the dotted eighth.
        <Rect
          x={last - PARTIAL_BEAM_W}
          y={beam2Y}
          width={PARTIAL_BEAM_W}
          height={BEAM_THICK}
          fill={color}
        />
      )}
      {xs.map((x, i) => (
        <G key={i}>
          <Rect
            x={stemX(x) - STEM_W / 2}
            y={BEAM_Y}
            width={STEM_W}
            height={BASELINE_Y - BEAM_Y}
            fill={color}
          />
          <Notehead x={x} filled color={color} />
          {isDotted(elements[i].kind) && <Dot x={x} color={color} />}
        </G>
      ))}
    </G>
  );
}

// ----- Rests (BravuraText SMuFL glyphs) -----

const REST_GLYPH: Record<string, string> = {
  whole: "",
  half: "",
  "dotted-quarter": "",
  quarter: "",
  "dotted-eighth": "",
  eighth: "",
  sixteenth: "",
  "triplet-eighth": "",
  sextuplet: "",
};
const AUGMENTATION_DOT = "";

// ----- Grouping -----

type Block =
  | { type: "single"; el: Element }
  | { type: "group"; kind: GroupKind; elements: Element[] };

function groupElements(els: Element[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < els.length) {
    const e = els[i];
    if (e.groupId != null && e.groupKind) {
      const gid = e.groupId;
      const group: Element[] = [];
      while (i < els.length && els[i].groupId === gid) {
        group.push(els[i]);
        i++;
      }
      out.push({ type: "group", kind: e.groupKind, elements: group });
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
  const x = (el: Element) => tickToX(el.startTick, width);
  const rests = pattern.elements.filter((e) => e.isRest);

  return (
    <View style={{ width, height: CANVAS_H }}>
      <Svg width={width} height={CANVAS_H} style={StyleSheet.absoluteFill}>
        {blocks.map((b, i) => {
          if (b.type === "single") {
            if (b.el.isRest) return null;
            return <SingleNote key={i} el={b.el} x={x(b.el)} color={color} />;
          }
          return (
            <BeamedGroup
              key={i}
              elements={b.elements}
              xs={b.elements.map(x)}
              color={color}
              kind={b.kind}
            />
          );
        })}
      </Svg>
      {rests.map((el) => (
        <View
          key={`rest-${el.startTick}`}
          pointerEvents="none"
          style={[styles.restWrap, { left: x(el) - REST_BOX_W / 2 }]}
        >
          <Text style={[styles.restText, { color }]}>
            {(REST_GLYPH[el.kind] ?? "") + (isDotted(el.kind) ? AUGMENTATION_DOT : "")}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  restWrap: {
    position: "absolute",
    top: 0,
    width: REST_BOX_W,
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
