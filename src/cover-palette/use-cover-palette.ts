import { useAuthStore } from "@/auth/auth-store";
import { useCoverRetry } from "@/components/images/use-cover-retry";
import { useSettingsStore } from "@/store/settings-store";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  forgetFailedCoverPalette,
  getCachedSwatches,
  requestCoverPalette,
  resolveCoverPaletteRequest,
  subscribeCoverPalettes,
  type CoverPaletteInput,
} from "./cover-palette-store";
import { buildBackgroundPalette, type CoverBackgroundPalette } from "./palette";

/** Theme-shaped colors already extracted (or being extracted) for a palette key. */
export const useCachedCoverPalette = (key: string | null): CoverBackgroundPalette | null => {
  const isDark = useIsDarkTheme();
  const { accent } = useThemeColors();
  const swatches = useSyncExternalStore(subscribeCoverPalettes, () => getCachedSwatches(key));

  return useMemo(
    () => (swatches ? buildBackgroundPalette(swatches, isDark ? "dark" : "light", accent) : null),
    [accent, isDark, swatches],
  );
};

/**
 * Theme-shaped background colors for a cover. Returns null until the colors are
 * known (or when they cannot be extracted, e.g. on a build without the native
 * module), so callers keep their existing background as the fallback.
 */
export const useCoverPalette = (
  input: CoverPaletteInput & { enabled?: boolean },
): CoverBackgroundPalette | null => {
  const { libraryItemId, coverUri, localCoverUri, enabled = true } = input;
  const accessToken = useAuthStore((state) => state.accessToken);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const preferTokened = useSettingsStore((state) => state.useTokenWithCoverImages);

  const request = useMemo(
    () =>
      resolveCoverPaletteRequest(
        { libraryItemId, coverUri, localCoverUri },
        { accessToken, serverUrl, preferTokened },
      ),
    [accessToken, coverUri, libraryItemId, localCoverUri, preferTokened, serverUrl],
  );
  const key = request?.key ?? null;

  const swatches = useSyncExternalStore(subscribeCoverPalettes, () => getCachedSwatches(key));

  useEffect(() => {
    if (enabled && swatches === undefined) requestCoverPalette(request, true);
  }, [enabled, request, swatches]);

  // A cover that timed out has no colors yet either. Local files fail for good.
  const isRemote = Boolean(request?.sources.every((uri) => /^https?:/i.test(uri)));
  useCoverRetry(enabled && isRemote ? key : null, swatches === null, () => {
    if (key) forgetFailedCoverPalette(key);
  });

  return useCachedCoverPalette(key);
};
