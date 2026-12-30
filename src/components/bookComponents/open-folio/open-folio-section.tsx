import { useThemeColors } from "@/theme/use-app-theme";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SERIF_BOLD } from "./open-folio-type";

/** Visible over any cover's gradient, where the theme's border color can vanish. */
export const Rule = () => {
  const colors = useThemeColors();
  return (
    <View
      style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.textMuted, opacity: 0.55 }}
    />
  );
};

export const Eyebrow = ({ children }: { children: ReactNode }) => {
  const colors = useThemeColors();
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 1,
        textTransform: "uppercase",
        fontVariant: ["tabular-nums"],
        color: colors.textMuted,
      }}
    >
      {children}
    </Text>
  );
};

type Props = {
  title: string;
  /** Makes the heading a button, marked with a chevron. */
  action?: { accessibilityLabel: string; onPress: () => void };
  children: ReactNode;
};

/** A serif heading with a rule from its last word to the margin, on whichever line that is. */
export const OpenFolioSection = ({ title, action, children }: Props) => {
  const colors = useThemeColors();
  const [ruleStart, setRuleStart] = useState<{ left: number; top: number } | null>(null);
  return (
    <View style={{ marginTop: 40, gap: 14 }}>
      <View>
        <Pressable
          disabled={!action}
          onPress={action?.onPress}
          accessibilityRole={action ? "button" : "header"}
          accessibilityLabel={action?.accessibilityLabel ?? title}
          hitSlop={12}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <Text
            numberOfLines={2}
            onTextLayout={({ nativeEvent: { lines } }) => {
              const line = lines.at(-1);
              if (!line) return;
              const next = { left: line.x + line.width + 12, top: line.y + line.height / 2 };
              setRuleStart((prev) =>
                prev?.left === next.left && prev.top === next.top ? prev : next,
              );
            }}
            style={{
              fontFamily: SERIF_BOLD,
              fontSize: 21,
              letterSpacing: -0.4,
              color: colors.text,
            }}
          >
            {title}
            {/* Part of the text, so it stays beside the last word when the title wraps. */}
            {action ? <Text style={{ color: colors.accent }}>{"\u00A0›"}</Text> : null}
          </Text>
        </Pressable>
        {ruleStart ? (
          <View pointerEvents="none" style={{ position: "absolute", right: 0, ...ruleStart }}>
            <Rule />
          </View>
        ) : null}
      </View>
      {children}
    </View>
  );
};
