import { useIsDarkTheme, useNavigationTheme } from "@/theme/use-app-theme";
import { Stack, useRoute } from "expo-router";
import { ThemeProvider, useNavigationState } from "expo-router/react-navigation";
import { useMemo, useState, type ReactNode } from "react";
import { View } from "react-native";
import { ScopedTheme, ScopedVariables } from "uniwind";
import { resolvePlayerSheetColors } from "./main-player-colors";
import { isSheetOverMainPlayer } from "./player-sheet-origin";
import { usePlayerColors } from "./use-player-colors";

/** Nested stacks (the bookmark lists and editors) paint the navigation theme's background. */
const ScopedNavigationTheme = ({ children }: { children: ReactNode }) => (
  <ThemeProvider value={useNavigationTheme()}>{children}</ThemeProvider>
);

/** Same size and place as the system grabber it stands in for. */
const LightGrabber = () => (
  <View
    pointerEvents="none"
    style={{
      position: "absolute",
      top: 5,
      alignSelf: "center",
      width: 57,
      height: 4,
      borderRadius: 2,
      backgroundColor: "rgba(255, 255, 255, 0.45)",
    }}
  />
);

type Props = {
  children: ReactNode;
  /** Set for full-screen modals, which have no grabber. */
  fullScreen?: boolean;
};

const CoverColoredSheet = ({ children, fullScreen = false }: Props) => {
  // The system grabber follows the app's appearance, not the scoped theme: in light mode
  // it is black on the cover color, so a light one replaces it. Dark mode keeps the
  // system's, which VoiceOver can also use to resize the sheet.
  const replaceGrabber = !useIsDarkTheme() && !fullScreen;
  const { background } = usePlayerColors();
  const colors = useMemo(() => resolvePlayerSheetColors(background), [background]);
  const variables = useMemo(
    () => ({
      "--color-bg": colors.bg,
      "--color-surface": colors.surface,
      "--color-text": colors.text,
      "--color-text-muted": colors.textMuted,
      "--color-border": colors.border,
      "--color-accent": colors.accent,
      "--color-accent-foreground": colors.accentForeground,
    }),
    [colors],
  );

  return (
    // The cover color is deep in both app themes, so everything inside renders as dark.
    <ScopedTheme theme="dark">
      <ScopedVariables variables={variables}>
        <Stack.Screen
          options={{
            contentStyle: { backgroundColor: colors.bg },
            ...(replaceGrabber ? { sheetGrabberVisible: false } : null),
          }}
        />
        <ScopedNavigationTheme>{children}</ScopedNavigationTheme>
        {replaceGrabber ? <LightGrabber /> : null}
      </ScopedVariables>
    </ScopedTheme>
  );
};

/**
 * Wrap a root sheet route in this to give it the main player's cover color when it is
 * opened over the player. `useThemeColors`, `useIsDarkTheme` and class names inside all
 * follow it. Opened from anywhere else, the sheet keeps the app theme.
 */
export const PlayerSheetTheme = ({ children, fullScreen }: Props) => {
  const { key } = useRoute();
  const isOverPlayerNow = useNavigationState((state) => isSheetOverMainPlayer(state.routes, key));
  // Fixed at open: closing the player underneath must not recolor a visible sheet.
  const [isOverPlayer] = useState(isOverPlayerNow);
  return isOverPlayer ? (
    <CoverColoredSheet fullScreen={fullScreen}>{children}</CoverColoredSheet>
  ) : (
    children
  );
};
