import { linearBackgroundStyle } from "@/cover-palette/palette";
import { useCachedCoverPalette } from "@/cover-palette/use-cover-palette";
import { useIsDarkTheme, useNavigationTheme, useThemeColors } from "@/theme/use-app-theme";
import { Stack, useLocalSearchParams } from "expo-router";
import { ThemeProvider } from "expo-router/react-navigation";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { ScopedVariables } from "uniwind";
import { resolveBookDetailSheetColors } from "./book-detail-sheet-colors";

type BookSheet = {
  /** Which cover's colors to use; passed on to sheets opened from this one. */
  paletteKey: string;
  /** False while the cover's colors are unknown: the sheet then keeps the app theme. */
  hasGradient: boolean;
};

const BookSheetContext = createContext<BookSheet | null>(null);

// Child sheets inherit the originating book's colors across root stack presentations.
export const useBookSheetPaletteKey = () => useContext(BookSheetContext)?.paletteKey;

const useHasGradient = () => useContext(BookSheetContext)?.hasGradient ?? false;

/** Fill for a sheet's root view: see-through when the book's gradient is behind it. */
export const useSheetBackgroundColor = () => {
  const { bg } = useThemeColors();
  return useHasGradient() ? "transparent" : bg;
};

/**
 * Colors for a sheet's own title bar. It normally stands out as a card; in a sheet
 * opened from book details the gradient continues behind it and its buttons stand out.
 */
export const useSheetHeaderColors = () => {
  const { bg, surface } = useThemeColors();
  return useHasGradient()
    ? { headerBackground: "transparent", headerControl: surface }
    : { headerBackground: surface, headerControl: bg };
};

/** Nested stacks paint the navigation theme's background, which would hide the gradient. */
const BookSheetNavigationTheme = ({ children }: { children: ReactNode }) => {
  const theme = useNavigationTheme();
  const hasGradient = useHasGradient();
  const value = useMemo(
    () =>
      hasGradient ? { ...theme, colors: { ...theme.colors, background: "transparent" } } : theme,
    [hasGradient, theme],
  );
  return <ThemeProvider value={value}>{children}</ThemeProvider>;
};

const NO_VARIABLES = {};

/** Roughly a sheet's native title bar; the gradient starts below it. */
const NATIVE_HEADER_HEIGHT = 70;

type Props = {
  children: ReactNode;
  /** Set for sheets that show the native title bar rather than drawing their own. */
  nativeHeader?: boolean;
};

const BookColoredSheet = ({ paletteKey, nativeHeader, children }: Props & { paletteKey: string }) => {
  const mode = useIsDarkTheme() ? "dark" : "light";
  const { accent, bg } = useThemeColors();
  const { width, height } = useWindowDimensions();
  const palette = useCachedCoverPalette(paletteKey);
  const hasGradient = palette !== null;

  const variables = useMemo(() => {
    if (!palette) return NO_VARIABLES;
    const colors = resolveBookDetailSheetColors(palette, mode, bg, accent);
    return {
      "--color-bg": colors.bg,
      "--color-surface": colors.surface,
      "--color-text-muted": colors.textMuted,
      "--color-border": colors.border,
      "--color-accent": colors.accent,
      "--color-accent-foreground": colors.accentForeground,
    };
  }, [accent, bg, mode, palette]);
  const sheet = useMemo(() => ({ paletteKey, hasGradient }), [hasGradient, paletteKey]);

  return (
    <BookSheetContext.Provider value={sheet}>
      <ScopedVariables variables={variables}>
        {palette ? (
          <Stack.Screen
            options={{
              // A style on the sheet itself: a backdrop view would sit between the sheet
              // and its scroll view, which UIKit needs to find to resize the sheet.
              contentStyle: {
                backgroundColor: palette.colors[0],
                ...linearBackgroundStyle(
                  palette,
                  bg,
                  { width, height },
                  nativeHeader ? NATIVE_HEADER_HEIGHT : 0,
                ),
              },
              // Opaque: lists scroll underneath it.
              headerStyle: { backgroundColor: palette.colors[0] },
              headerShadowVisible: false,
            }}
          />
        ) : null}
        <BookSheetNavigationTheme>{children}</BookSheetNavigationTheme>
      </ScopedVariables>
    </BookSheetContext.Provider>
  );
};

export const BookDetailSheetTheme = ({ children, nativeHeader = false }: Props) => {
  const { bookPaletteKey } = useLocalSearchParams<{ bookPaletteKey?: string }>();
  if (typeof bookPaletteKey !== "string" || !bookPaletteKey) return children;

  return (
    <BookColoredSheet paletteKey={bookPaletteKey} nativeHeader={nativeHeader}>
      {children}
    </BookColoredSheet>
  );
};
