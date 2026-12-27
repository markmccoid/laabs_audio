import { useThemeColors } from "@/theme/use-app-theme";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

/** A titled group of shelf rows. */
export const BookshelfSection = ({ title, children }: { title: string; children: ReactNode }) => {
  const themeColors = useThemeColors();
  return (
    <View style={{ gap: 7 }}>
      <Text
        accessibilityRole="header"
        style={{ color: themeColors.textMuted, fontSize: 14, fontWeight: "600", paddingLeft: 14 }}
      >
        {title}
      </Text>
      <View
        style={{
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          overflow: "hidden",
        }}
      >
        {children}
      </View>
    </View>
  );
};
