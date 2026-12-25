import { useThemeColors } from "@/theme/use-app-theme";
import { router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, Text } from "react-native";

type SignInScreenHeaderProps = {
  title: string;
  canLeave?: boolean;
  onBack?: () => void;
  tintColor?: string;
  backgroundColor?: string;
  action?: { label: string; onPress: () => void; isBusy?: boolean; isDisabled?: boolean };
};

/** Navigation bar for the Sign-Ins stack, whose first screen has no automatic back button. */
export function SignInScreenHeader({
  title,
  canLeave = true,
  onBack = () => router.back(),
  tintColor,
  backgroundColor,
  action,
}: SignInScreenHeaderProps) {
  const themeColors = useThemeColors();
  const tint = tintColor ?? themeColors.accent;

  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        ...(tintColor ? { headerTintColor: tintColor, headerTitleStyle: { color: tintColor } } : {}),
        ...(backgroundColor
          ? { headerStyle: { backgroundColor }, headerShadowVisible: false }
          : {}),
        headerLeft: () =>
          canLeave ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={onBack}
              hitSlop={12}
              style={{ marginLeft: -8, padding: 8 }}
            >
              <SymbolView name="chevron.left" tintColor={tint} size={24} weight="semibold" />
            </Pressable>
          ) : null,
        headerRight: action
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled: action.isDisabled, busy: action.isBusy }}
                onPress={action.onPress}
                disabled={action.isBusy || action.isDisabled}
                hitSlop={12}
                style={{ paddingHorizontal: 6, opacity: action.isDisabled ? 0.4 : 1 }}
              >
                {action.isBusy ? (
                  <ActivityIndicator color={tint} />
                ) : (
                  <Text style={{ color: tint, fontSize: 17, fontWeight: "600" }}>
                    {action.label}
                  </Text>
                )}
              </Pressable>
            )
          : undefined,
      }}
    />
  );
}
