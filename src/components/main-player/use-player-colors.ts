import { buildBackgroundPalette } from "@/cover-palette/palette";
import { useCoverPalette } from "@/cover-palette/use-cover-palette";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import { usePlayerDisplayMedia } from "@/player";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { useMemo } from "react";
import { resolvePlayerColors, type PlayerColors } from "./main-player-colors";

/** Colors of the main player for the media it is showing, shared with the sheets over it. */
export const usePlayerColors = (): PlayerColors => {
  const { displayLibraryItemId, isEpisodePlayback } = usePlayerDisplayMedia();
  const { accent } = useThemeColors();
  const { data: bookData } = useGetItemDetails(
    isEpisodePlayback ? undefined : displayLibraryItemId,
  );
  const localCoverUri = useDeviceBooksStore((state) =>
    displayLibraryItemId
      ? resolveStoredDownloadCoverUri(state.downloadedBookData[displayLibraryItemId])
      : null,
  );
  const coverPalette = useCoverPalette({
    libraryItemId: displayLibraryItemId,
    coverUri: bookData?.coverUri,
    localCoverUri,
  });

  // Until the cover's color is known (or if it can't be read) use an accent-tinted neutral.
  return useMemo(
    () => resolvePlayerColors((coverPalette ?? buildBackgroundPalette([], "dark", accent)).deep),
    [accent, coverPalette],
  );
};
