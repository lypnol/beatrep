import { Animated, StyleSheet, View } from "react-native";
import { NOTATION_PAD_L, notationInnerWidth } from "./notation";

const BAR_H = 18;
const BAR_GAP = 5;
const MARKER_W = 2;
const CURSOR_W = 1.5;

type Props = {
  /** Same width as the <Notation> above it; the track is inset identically. */
  width: number;
  barDurationMs: number;
  expectedMs: number[];
  taps: number[];
  /** Optional per-note hit flags (shows misses in errorColor). */
  noteHit?: boolean[];
  /** Optional per-tap hit flags (shows wrong taps in errorColor). */
  tapHit?: boolean[];
  cursorProgress: Animated.Value;
  showExpectedCursor: boolean;
  showTapsCursor: boolean;
  color: string;
  accentColor: string;
  errorColor: string;
  dimColor: string;
};

export function Timeline({
  width,
  barDurationMs,
  expectedMs,
  taps,
  noteHit,
  tapHit,
  cursorProgress,
  showExpectedCursor,
  showTapsCursor,
  color,
  accentColor,
  errorColor,
  dimColor,
}: Props) {
  const trackW = notationInnerWidth(width);

  const msToX = (ms: number) =>
    Math.min(Math.max((ms / barDurationMs) * trackW, 0), trackW) - MARKER_W / 2;

  const cursorX = cursorProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [-CURSOR_W / 2, trackW - CURSOR_W / 2],
  });

  const track = [styles.track, { width: trackW, borderColor: dimColor }];

  return (
    <View style={[styles.container, { width, paddingLeft: NOTATION_PAD_L }]}>
      <View style={track}>
        {expectedMs.map((ms, i) => (
          <View
            key={i}
            style={[
              styles.marker,
              {
                left: msToX(ms),
                backgroundColor: noteHit && !noteHit[i] ? errorColor : color,
              },
            ]}
          />
        ))}
        {showExpectedCursor && (
          <Animated.View
            style={[styles.cursor, { left: cursorX, backgroundColor: accentColor }]}
          />
        )}
      </View>

      <View style={{ height: BAR_GAP }} />

      <View style={track}>
        {taps.map((ms, i) => (
          <View
            key={i}
            style={[
              styles.marker,
              {
                left: msToX(ms),
                backgroundColor: tapHit && !tapHit[i] ? errorColor : accentColor,
              },
            ]}
          />
        ))}
        {showTapsCursor && (
          <Animated.View
            style={[styles.cursor, { left: cursorX, backgroundColor: accentColor }]}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
  },
  track: {
    height: BAR_H,
    borderWidth: 1,
    borderRadius: 3,
    justifyContent: "center",
  },
  marker: {
    position: "absolute",
    width: MARKER_W,
    height: BAR_H - 4,
    borderRadius: 1,
  },
  cursor: {
    position: "absolute",
    width: CURSOR_W,
    height: "100%",
  },
});
