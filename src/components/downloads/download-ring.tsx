import { SymbolView, type SFSymbol } from "expo-symbols";
import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";

type Props = {
  /** 0..100 */
  percent: number;
  size: number;
  strokeWidth: number;
  color: string;
  trackColor: string;
  symbol?: SFSymbol;
  symbolSize?: number;
};

/** A progress ring with an optional symbol in the middle. */
export const DownloadRing = ({
  percent,
  size,
  strokeWidth,
  color,
  trackColor,
  symbol,
  symbolSize = size * 0.45,
}: Props) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - Math.min(100, Math.max(0, percent)) / 100)}
          transform={`rotate(-90 ${center} ${center})`}
        />
      </Svg>
      {symbol ? <SymbolView name={symbol} size={symbolSize} tintColor={color} /> : null}
    </View>
  );
};
