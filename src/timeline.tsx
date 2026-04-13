import { Animated, StyleSheet, View } from "react-native";

const BAR_H = 18;
const BAR_GAP = 5;
const MARKER_W = 2;
const CURSOR_W = 1.5;

type Props = {
  width: number;
  barDurationMs: number;
  expectedMs: number[];
  taps: number[];
  cursorProgress: Animated.Value;
  showExpectedCursor: boolean;
  showTapsCursor: boolean;
  color: string;
  accentColor: string;
  dimColor: string;
};

export function Timeline({
  width,
  barDurationMs,
  expectedMs,
  taps,
  cursorProgress,
  showExpectedCursor,
  showTapsCursor,
  color,
  accentColor,
  dimColor,
}: Props) {
  const trackW = width;

  const msToX = (ms: number) =>
    Math.min(Math.max((ms / barDurationMs) * trackW, 0), trackW);

  const cursorX = cursorProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, trackW],
  });

  return (
    <View style={[styles.container, { width }]}>
      <View style={[styles.track, { width: trackW, borderColor: dimColor }]}>
        {expectedMs.map((ms, i) => (
          <View
            key={i}
            style={[
              styles.marker,
              { left: msToX(ms), backgroundColor: color, height: BAR_H - 4 },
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

      <View style={[styles.track, { width: trackW, borderColor: dimColor }]}>
        {taps.map((ms, i) => (
          <View
            key={i}
            style={[
              styles.marker,
              { left: msToX(ms), backgroundColor: accentColor, height: BAR_H - 4 },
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
    overflow: "hidden",
    justifyContent: "center",
  },
  marker: {
    position: "absolute",
    width: MARKER_W,
    borderRadius: 1,
  },
  cursor: {
    position: "absolute",
    width: CURSOR_W,
    height: "100%",
  },
});
