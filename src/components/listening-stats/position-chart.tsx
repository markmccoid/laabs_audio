import { useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { formatShortDate } from "@/listening-stats/format-listening";
import type { PositionPoint } from "@/listening-stats/listening-stats";
import { useThemeColors } from "@/theme/use-app-theme";

const HEIGHT = 150;
const INSET = 5;

type Props = {
  points: readonly PositionPoint[];
  durationSeconds: number;
  projectedFinish: Date | null;
};

/** Book position over time, with a dashed line to the projected finish. */
export const PositionChart = ({ points, durationSeconds, projectedFinish }: Props) => {
  const themeColors = useThemeColors();
  const [width, setWidth] = useState(0);
  const first = points[0];
  const last = points[points.length - 1];
  const topSeconds = Math.max(durationSeconds, ...points.map((point) => point.positionSeconds), 1);
  const endAt = Math.max(projectedFinish?.getTime() ?? 0, last.at);
  const span = Math.max(1, endAt - first.at);
  const x = (at: number) => INSET + ((at - first.at) / span) * Math.max(0, width - INSET * 2);
  const y = (seconds: number) => HEIGHT - INSET - (seconds / topSeconds) * (HEIGHT - INSET * 2);
  const percent = Math.min(100, Math.round((last.positionSeconds / topSeconds) * 100));

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Position over time, from ${formatShortDate(new Date(first.at))} to ${percent} percent on ${formatShortDate(new Date(last.at))}${
        projectedFinish ? `, finishing around ${formatShortDate(projectedFinish)}` : ""
      }`}
      style={{ gap: 6 }}
    >
      <View
        style={{ height: HEIGHT }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {[0, 0.5, 1].map((fraction) => (
              <Line
                key={fraction}
                x1={0}
                x2={width}
                y1={y(topSeconds * fraction)}
                y2={y(topSeconds * fraction)}
                stroke={themeColors.border}
                strokeWidth={1}
              />
            ))}
            <Path
              d={points
                .map(
                  (point, index) =>
                    `${index === 0 ? "M" : "L"}${x(point.at).toFixed(1)} ${y(point.positionSeconds).toFixed(1)}`,
                )
                .join(" ")}
              stroke={themeColors.accent}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            />
            {projectedFinish ? (
              <Line
                x1={x(last.at)}
                y1={y(last.positionSeconds)}
                x2={x(projectedFinish.getTime())}
                y2={y(durationSeconds)}
                stroke={themeColors.textMuted}
                strokeWidth={2}
                strokeDasharray="4 5"
              />
            ) : null}
            <Circle
              cx={x(last.at)}
              cy={y(last.positionSeconds)}
              r={4}
              fill={themeColors.accent}
              stroke={themeColors.surface}
              strokeWidth={2}
            />
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: themeColors.textMuted, fontSize: 11 }}>
          {formatShortDate(new Date(first.at))}
        </Text>
        <Text style={{ color: themeColors.textMuted, fontSize: 11 }}>
          {projectedFinish
            ? `Finish around ${formatShortDate(projectedFinish)}`
            : formatShortDate(new Date(last.at))}
        </Text>
      </View>
    </View>
  );
};
