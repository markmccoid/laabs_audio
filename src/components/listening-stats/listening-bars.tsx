import { Pressable, View } from "react-native";
import { useThemeColors } from "@/theme/use-app-theme";

export type BarDatum = { key: string; seconds: number; accessibilityLabel: string };

type Props = {
  bars: readonly BarDatum[];
  height: number;
  selectedKey?: string | null;
  /** Makes each bar's full column tappable. */
  onSelect?: (key: string) => void;
};

/** Single-colour bars on a shared baseline. Days without listening keep a faint stub. */
export const ListeningBars = ({ bars, height, selectedKey, onSelect }: Props) => {
  const themeColors = useThemeColors();
  const max = Math.max(1, ...bars.map((bar) => bar.seconds));
  const isDense = bars.length > 14;

  return (
    <View
      accessible={!onSelect}
      style={{ height, flexDirection: "row", alignItems: "flex-end", gap: isDense ? 2 : 6 }}
    >
      {bars.map((bar) => {
        const hasListening = bar.seconds > 0;
        const fill = (
          <View
            style={{
              width: "100%",
              maxWidth: 28,
              height: hasListening ? Math.max(4, (bar.seconds / max) * height) : 2,
              borderTopLeftRadius: isDense ? 2 : 4,
              borderTopRightRadius: isDense ? 2 : 4,
              backgroundColor: hasListening ? themeColors.accent : themeColors.border,
              opacity: selectedKey && selectedKey !== bar.key ? 0.4 : 1,
            }}
          />
        );
        const columnStyle = {
          flex: 1,
          height,
          justifyContent: "flex-end",
          alignItems: "center",
        } as const;
        return onSelect ? (
          <Pressable
            key={bar.key}
            onPress={() => onSelect(bar.key)}
            accessibilityRole="button"
            accessibilityLabel={bar.accessibilityLabel}
            accessibilityState={{ selected: selectedKey === bar.key }}
            style={columnStyle}
          >
            {fill}
          </Pressable>
        ) : (
          <View key={bar.key} style={columnStyle}>
            {fill}
          </View>
        );
      })}
    </View>
  );
};
