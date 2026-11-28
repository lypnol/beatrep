// Engraved one-line (percussion) staff for a single bar, drawn with
// react-native-svg from Bravura glyph outlines (src/glyphs.ts), so it renders
// identically on every platform with no font loading.
//
// Notation is proportional: each notehead is centred on its onset, and the
// playhead maps time linearly across the same note area, so the cursor
// crosses a notehead exactly when that note is due.

import { memo } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { G, Line, Path, Rect } from "react-native-svg";
import { GLYPHS, UNITS_PER_SPACE, type GlyphName } from "./glyphs";
import { type Element, type MatchResult, type Pattern, TICKS_PER_BEAT, TIGHT_MS } from "./rhythm";

// ----- Geometry (px), all derived from the staff space -----

export const DEFAULT_SPACE = 10;

function geometry(S: number) {
  const K = S / UNITS_PER_SPACE; // glyph units → px
  const LINE_Y = 5.8 * S; // the staff line (room above for stems, beams, tuplets)
  const STEM_LEN = 3.5 * S;
  const LANE_Y = LINE_Y + 2.6 * S; // tap lane (below the staff)
  const LANE_H = Math.max(10, 1.2 * S);
  const CLEF_X = 0.9 * S;
  const TS_X = CLEF_X + GLYPHS.unpitchedPercussionClef1.x2 * K + 0.8 * S;
  return {
    S,
    K,
    LINE_Y,
    STEM_W: Math.max(1.2, 0.12 * S),
    BEAM_TOP: LINE_Y - STEM_LEN,
    BEAM_H: 0.5 * S,
    BEAM_STEP: 0.75 * S,
    HEAD_W: GLYPHS.noteheadBlack.x2 * K,
    LANE_Y,
    LANE_H,
    HEIGHT: LANE_Y + LANE_H + 6,
    CLEF_X,
    TS_X,
    // Left gutter (barline, clef, time signature) is reserved on every row
    // so bars stacked vertically line up beat for beat.
    GUTTER: TS_X + GLYPHS.timeSig4.x2 * K + 1.6 * S,
    PAD_R: 1.6 * S,
  };
}

export function staffHeight(space = DEFAULT_SPACE) {
  return geometry(space).HEIGHT;
}

export function noteArea(width: number, space = DEFAULT_SPACE) {
  const g = geometry(space);
  return { left: g.GUTTER + g.HEAD_W / 2, right: width - g.PAD_R - g.HEAD_W / 2 };
}

/**
 * Staff space that fits the densest rhythm a level can produce in `width`
 * (big and readable for simple levels, smaller only when notes would collide).
 */
export function fitSpace(width: number, beatsPerBar: number, level: number) {
  const perBeat = level >= 5 ? 6 : level >= 3 ? 4 : 2;
  const area = width - 7 * DEFAULT_SPACE;
  return Math.max(7.5, Math.min(12, area / (beatsPerBar * perBeat) / 1.45));
}

// ----- Colours -----

export type StaffColors = {
  ink: string;
  dim: string;
  hit: string;
  loose: string;
  miss: string;
  cursor: string;
};

// ----- Primitive helpers -----

function Glyph({ name, x, y, k, color }: { name: GlyphName; x: number; y: number; k: number; color: string }) {
  return <Path d={GLYPHS[name].d} transform={`translate(${x} ${y}) scale(${k})`} fill={color} />;
}

function flagCount(kind: Element["kind"]) {
  if (kind === "eighth" || kind === "dotted-eighth" || kind === "triplet-eighth") return 1;
  if (kind === "sixteenth" || kind === "sextuplet") return 2;
  return 0;
}

const isDotted = (kind: Element["kind"]) =>
  kind === "dotted-quarter" || kind === "dotted-eighth" || kind === "dotted-half";

function headFor(kind: Element["kind"]): GlyphName {
  if (kind === "whole") return "noteheadWhole";
  if (kind === "half" || kind === "dotted-half") return "noteheadHalf";
  return "noteheadBlack";
}

function restFor(kind: Element["kind"]): GlyphName {
  switch (kind) {
    case "whole":
      return "restWhole";
    case "half":
    case "dotted-half":
      return "restHalf";
    case "quarter":
    case "dotted-quarter":
      return "restQuarter";
    case "sixteenth":
    case "sextuplet":
      return "rest16th";
    default:
      return "rest8th";
  }
}

// ----- Component -----

type Props = {
  pattern: Pattern;
  width: number;
  colors: StaffColors;
  /** Draw the time signature (first bar of a line of music). */
  showTimeSig?: boolean;
  /** Fade the whole bar (e.g. upcoming bar in flow mode). */
  dim?: boolean;
  /** Scored result: colours notes and marks taps. */
  result?: MatchResult;
  /** Taps relative to bar start (ms) to show in the lane. */
  taps?: number[];
  /** Show beat ticks in the lane (guides). */
  beatTicks?: boolean;
  /** 0..1 playhead position, or null to hide. */
  cursor?: Animated.Value | null;
  barMs: number;
  /** Staff space in px (see fitSpace). */
  space?: number;
};

function StaffImpl({
  pattern,
  width,
  colors,
  showTimeSig,
  dim,
  result,
  taps,
  beatTicks,
  cursor,
  barMs,
  space = DEFAULT_SPACE,
}: Props) {
  const { S, K, LINE_Y, STEM_W, BEAM_TOP, BEAM_H, BEAM_STEP, HEAD_W, LANE_Y, LANE_H, HEIGHT, CLEF_X, TS_X } =
    geometry(space);
  const stemRight = (x: number) => x + HEAD_W / 2;
  const { left, right } = noteArea(width, space);
  const barTicks = pattern.beats * TICKS_PER_BEAT;
  const xOf = (tick: number) => left + (tick / barTicks) * (right - left);
  const msToX = (ms: number) => left + (ms / barMs) * (right - left);

  // Colour per note (index among non-rest elements).
  let noteIdx = 0;
  const noteColor = new Map<Element, string>();
  for (const el of pattern.elements) {
    if (el.isRest) continue;
    const err = result?.noteErrorMs[noteIdx++];
    noteColor.set(
      el,
      !result ? colors.ink : err == null ? colors.miss : Math.abs(err) <= TIGHT_MS ? colors.hit : colors.loose,
    );
  }
  const notes = pattern.elements.filter((el) => !el.isRest);

  // Groups for beaming.
  const groups = new Map<number, Element[]>();
  for (const el of pattern.elements) {
    if (el.groupId == null || el.isRest) continue;
    groups.set(el.groupId, [...(groups.get(el.groupId) ?? []), el]);
  }

  const parts: React.ReactNode[] = [];
  const ink = colors.ink;

  // Staff line, barlines, clef, time signature.
  parts.push(
    <Line key="staff" x1={2} x2={width - 2} y1={LINE_Y} y2={LINE_Y} stroke={colors.dim} strokeWidth={1} />,
    <Rect key="bl0" x={2} y={LINE_Y - 2 * S} width={1.2} height={4 * S} fill={colors.dim} />,
    <Rect key="bl1" x={width - 3.2} y={LINE_Y - 2 * S} width={1.2} height={4 * S} fill={colors.dim} />,
    <Glyph key="clef" name="unpitchedPercussionClef1" x={CLEF_X} y={LINE_Y} k={K} color={colors.dim} />,
  );
  if (showTimeSig) {
    const tx = TS_X;
    parts.push(
      <Glyph key="ts-top" name={`timeSig${pattern.beats}` as GlyphName} x={tx} y={LINE_Y - S} k={K} color={ink} />,
      <Glyph key="ts-bot" name="timeSig4" x={tx} y={LINE_Y + S} k={K} color={ink} />,
    );
  }

  // Rests.
  for (const el of pattern.elements) {
    if (!el.isRest) continue;
    const g = GLYPHS[restFor(el.kind)];
    const w = (g.x2 - g.x1) * K;
    // Nudged right of the onset (as engravers do) so a rest never crowds a
    // short note just before it; rests take no taps, so timing is unaffected.
    const x = xOf(el.startTick) - w / 2 + 0.4 * S;
    parts.push(<Glyph key={`r${el.startTick}`} name={restFor(el.kind)} x={x} y={LINE_Y} k={K} color={ink} />);
    if (isDotted(el.kind)) {
      parts.push(
        <Glyph key={`rd${el.startTick}`} name="augmentationDot" x={x + w + 0.4 * S} y={LINE_Y - 0.5 * S} k={K} color={ink} />,
      );
    }
  }

  // Notes: heads, stems, dots, flags (unbeamed).
  for (const el of notes) {
    const x = xOf(el.startTick);
    const c = noteColor.get(el)!;
    const head = headFor(el.kind);
    parts.push(<Glyph key={`h${el.startTick}`} name={head} x={x - (GLYPHS[head].x2 * K) / 2} y={LINE_Y} k={K} color={c} />);
    if (isDotted(el.kind)) {
      parts.push(
        <Glyph
          key={`d${el.startTick}`}
          name="augmentationDot"
          x={x + (GLYPHS[head].x2 * K) / 2 + 0.4 * S}
          y={LINE_Y - 0.5 * S}
          k={K}
          color={c}
        />,
      );
    }
    if (el.kind === "whole") continue;
    const sx = stemRight(x) - STEM_W;
    parts.push(
      <Rect key={`s${el.startTick}`} x={sx} y={BEAM_TOP} width={STEM_W} height={LINE_Y - 0.17 * S - BEAM_TOP} fill={c} />,
    );
    const flags = flagCount(el.kind);
    if (flags && el.groupId == null) {
      parts.push(
        <Glyph key={`f${el.startTick}`} name={flags === 2 ? "flag16thUp" : "flag8thUp"} x={sx} y={BEAM_TOP} k={K} color={c} />,
      );
    }

    // Early/late marker for loose hits: a small chevron under the note.
    const err = result ? result.noteErrorMs[notes.indexOf(el)] : null;
    if (err != null && Math.abs(err) > TIGHT_MS) {
      const dir = err < 0 ? -1 : 1; // early ← / late →
      const cy = LINE_Y + 1.6 * S;
      parts.push(
        <Path
          key={`m${el.startTick}`}
          d={`M${x - 3 * dir} ${cy - 3.5}L${x + 3 * dir} ${cy}L${x - 3 * dir} ${cy + 3.5}`}
          stroke={colors.loose}
          strokeWidth={1.6}
          fill="none"
        />,
      );
    }
  }

  // Beams (+ tuplet numbers).
  for (const [gid, els] of groups) {
    const kind = els[0].groupKind;
    const xs = els.map((el) => stemRight(xOf(el.startTick)));
    const x0 = xs[0] - STEM_W;
    const x1 = xs[xs.length - 1];
    parts.push(<Rect key={`b${gid}`} x={x0} y={BEAM_TOP} width={x1 - x0} height={BEAM_H} fill={ink} />);
    // Secondary (16th) beams: full across runs, stubs for single notes.
    const level2 = els.map((el) => flagCount(el.kind) >= 2);
    for (let i = 0; i < els.length; ) {
      if (!level2[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < els.length && level2[j + 1]) j++;
      if (j > i) {
        parts.push(
          <Rect key={`b2${gid}-${i}`} x={xs[i] - STEM_W} y={BEAM_TOP + BEAM_STEP} width={xs[j] - xs[i] + STEM_W} height={BEAM_H} fill={ink} />,
        );
      } else {
        const stub = 1.1 * S;
        const toLeft = i === els.length - 1;
        parts.push(
          <Rect
            key={`b2${gid}-${i}`}
            x={toLeft ? xs[i] - stub : xs[i] - STEM_W}
            y={BEAM_TOP + BEAM_STEP}
            width={stub}
            height={BEAM_H}
            fill={ink}
          />,
        );
      }
      i = j + 1;
    }
    if (kind === "triplet" || kind === "sextuplet") {
      const g = GLYPHS[kind === "triplet" ? "tuplet3" : "tuplet6"];
      parts.push(
        <Glyph
          key={`t${gid}`}
          name={kind === "triplet" ? "tuplet3" : "tuplet6"}
          x={(x0 + x1) / 2 - ((g.x2 - g.x1) * K) / 2}
          y={BEAM_TOP - 0.5 * S}
          k={K}
          color={ink}
        />,
      );
    }
  }

  // Tap lane: beat ticks, taps (coloured once scored).
  if (beatTicks) {
    for (let b = 0; b < pattern.beats; b++) {
      parts.push(
        <Rect key={`bt${b}`} x={xOf(b * TICKS_PER_BEAT) - 0.5} y={LANE_Y + LANE_H / 2 - 2} width={1} height={4} fill={colors.dim} />,
      );
    }
  }
  (taps ?? []).forEach((ms, i) => {
    const x = Math.min(Math.max(msToX(ms), 2), width - 2);
    const hit = result ? result.tapHit[i] : undefined;
    if (hit === false) {
      // Stray tap: a small ✕.
      const y = LANE_Y + LANE_H / 2;
      parts.push(
        <Path key={`tap${i}`} d={`M${x - 3.5} ${y - 3.5}L${x + 3.5} ${y + 3.5}M${x + 3.5} ${y - 3.5}L${x - 3.5} ${y + 3.5}`} stroke={colors.miss} strokeWidth={1.8} />,
      );
    } else {
      parts.push(<Rect key={`tap${i}`} x={x - 1} y={LANE_Y} width={2} height={LANE_H} rx={1} fill={result ? colors.hit : colors.cursor} />);
    }
  });

  return (
    <View style={{ width, height: HEIGHT, opacity: dim ? 0.45 : 1 }}>
      <Svg width={width} height={HEIGHT}>{parts}</Svg>
      {cursor && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.cursor,
            {
              top: BEAM_TOP - 6,
              height: LANE_Y + LANE_H - BEAM_TOP + 6,
              backgroundColor: colors.cursor,
              transform: [{ translateX: cursor.interpolate({ inputRange: [0, 1], outputRange: [left - 1, right - 1] }) }],
            },
          ]}
        />
      )}
    </View>
  );
}

export const Staff = memo(StaffImpl);

const styles = StyleSheet.create({
  cursor: {
    position: "absolute",
    left: 0,
    width: 2,
    borderRadius: 1,
    opacity: 0.85,
  },
});
