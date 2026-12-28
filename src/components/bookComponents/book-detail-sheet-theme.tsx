import { primaryColorForMode } from "@/cover-palette/palette";
import { useIsDarkTheme, useNavigationTheme, useThemeColors } from "@/theme/use-app-theme";
import { Stack, useLocalSearchParams } from "expo-router";
import { ThemeProvider } from "expo-router/react-navigation";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { ScopedVariables } from "uniwind";
import { resolveBookDetailSheetColors } from "./book-detail-sheet-colors";

const BookDetailBackgroundContext = createContext<string | undefined>(undefined);

// Child sheets inherit the originating book color across root stack presentations.
export const useBookDetailSheetBackground = () => useContext(BookDetailBackgroundContext);

const BookDetailSheetNavigationTheme = ({ children }: { children: ReactNode }) => (
  <ThemeProvider value={useNavigationTheme()}>{children}</ThemeProvider>
);

/**
 * Colors for a sheet's own title bar. It normally stands out as a card; in a sheet
 * opened from book details it continues the sheet background and its buttons stand out.
 */
export const useSheetHeaderColors = () => {
  const { bg, surface } = useThemeColors();
  return useBookDetailSheetBackground()
    ? { headerBackground: bg, headerControl: surface }
    : { headerBackground: surface, headerControl: bg };
};

const BookColoredSheet = ({ background, children }: { background: string; children: ReactNode }) => {
  const mode = useIsDarkTheme() ? "dark" : "light";
  const { accent } = useThemeColors();
  const colors = useMemo(
    () => resolveBookDetailSheetColors(primaryColorForMode(background, mode), mode, accent),
    [accent, background, mode],
  );
  const variables = useMemo(
    () => ({
      "--color-bg": colors.bg,
      "--color-surface": colors.surface,
      "--color-text-muted": colors.textMuted,
      "--color-border": colors.border,
      "--color-accent": colors.accent,
      "--color-accent-foreground": colors.accentForeground,
    }),
    [colors],
  );

  return (
    <BookDetailBackgroundContext.Provider value={colors.bg}>
      <ScopedVariables variables={variables}>
        <Stack.Screen
          options={{
            contentStyle: { backgroundColor: colors.bg },
            headerStyle: { backgroundColor: colors.bg },
            headerShadowVisible: false,
          }}
        />
        <BookDetailSheetNavigationTheme>{children}</BookDetailSheetNavigationTheme>
      </ScopedVariables>
    </BookDetailBackgroundContext.Provider>
  );
};

export const BookDetailSheetTheme = ({ children }: { children: ReactNode }) => {
  const { bookDetailBackground } = useLocalSearchParams<{ bookDetailBackground?: string }>();
  if (typeof bookDetailBackground !== "string" || !/^#[0-9a-f]{6}$/i.test(bookDetailBackground)) {
    return children;
  }

  return <BookColoredSheet background={bookDetailBackground}>{children}</BookColoredSheet>;
};
