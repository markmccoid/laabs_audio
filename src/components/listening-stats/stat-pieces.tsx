import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";

/** One number with its label underneath. */
export const StatValue = ({
  value,
  label,
  accessibilityLabel,
}: {
  value: string;
  label: string;
  accessibilityLabel?: string;
}) => {
  const themeColors = useThemeColors();
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel ?? `${label}: ${value}`}
      style={{ flex: 1, gap: 2 }}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color: themeColors.text, fontSize: 20, fontWeight: "700" }}
      >
        {value}
      </Text>
      <Text
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color: themeColors.textMuted, fontSize: 12 }}
      >
        {label}
      </Text>
    </View>
  );
};

export const StatsCard = ({ children }: { children: ReactNode }) => {
  const themeColors = useThemeColors();
  return (
    <View
      style={{
        borderRadius: 18,
        borderCurve: "continuous",
        backgroundColor: themeColors.surface,
        padding: 14,
        borderWidth: 1,
        borderColor: themeColors.border,
        gap: 14,
      }}
    >
      {children}
    </View>
  );
};

export const SectionHeading = ({ children }: { children: ReactNode }) => {
  const themeColors = useThemeColors();
  return (
    <Text
      accessibilityRole="header"
      style={{ fontSize: 16, fontWeight: "600", color: themeColors.text }}
    >
      {children}
    </Text>
  );
};
