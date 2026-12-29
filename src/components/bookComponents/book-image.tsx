import { CoverImage } from "@/components/images/cover-image";
import { useCoverPalette } from "@/cover-palette/use-cover-palette";
import { useThemeColors } from "@/theme/use-app-theme";
import { Link } from "expo-router";
import type { ReactNode } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";

type Props = {
  libraryItemId?: string;
  coverURL: string | undefined;
  localCoverUri?: string | null;
  leftAccessory?: ReactNode;
  maxSize?: number;
  /** Let the cover reach both screen edges, with square corners and no border. */
  edgeToEdge?: boolean;
  borderColor?: string;
  progressPercent?: number;
  showFavoriteIndicator?: boolean;
  showProgressLine?: boolean;
  showFinishedIndicator?: boolean;
  showDownloadedIndicator?: boolean;
  showDownloadStatus?: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const BookImage = ({
  libraryItemId,
  coverURL,
  localCoverUri,
  leftAccessory,
  maxSize = 360,
  edgeToEdge = false,
  borderColor = "black",
  progressPercent = 0,
  showFavoriteIndicator = false,
  showProgressLine = false,
  showFinishedIndicator = false,
  showDownloadedIndicator = false,
  showDownloadStatus = false,
}: Props) => {
  const themeColors = useThemeColors();
  const { width } = useWindowDimensions();
  const imageSize = Math.min(maxSize, edgeToEdge ? width : width - 48);
  const resolvedProgressPercent = clamp(progressPercent, 0, 1);
  const palette = useCoverPalette({ libraryItemId, coverUri: coverURL, localCoverUri });

  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          width: imageSize,
          height: imageSize,
          position: "relative",
          margin: edgeToEdge ? 0 : -2,
        }}
      >
        {/* Landing spot for the native zoom transition. It does nothing unless the
            screen was opened from a Link.AppleZoom source (Home cover, mini player). */}
        <Link.AppleZoomTarget>
          <CoverImage
            libraryItemId={libraryItemId}
            coverUri={coverURL}
            localCoverUri={localCoverUri}
            variant="full"
            showFavoriteIndicator={showFavoriteIndicator}
            showFinishedIndicator={showFinishedIndicator}
            showDownloadedIndicator={showDownloadedIndicator}
            showDownloadStatus={showDownloadStatus}
            style={{
              width: imageSize,
              height: imageSize,
              borderRadius: edgeToEdge ? 0 : 10,
              borderWidth: edgeToEdge ? 0 : StyleSheet.hairlineWidth,
              borderColor,
              // The cover's own dominant color while the full-size image loads, so
              // the zoom lands on the right color instead of a grey square.
              backgroundColor: palette?.dominant ?? themeColors.surface,
            }}
            contentFit="cover"
            transition={250}
          />
        </Link.AppleZoomTarget>

        {leftAccessory ? (
          <View
            style={{
              position: "absolute",
              left: -32,
              top: imageSize / 2 - 25,
            }}
          >
            {leftAccessory}
          </View>
        ) : null}
      </View>
      {showProgressLine ? (
        <View
          style={{
            width: imageSize,
            height: 4,
            borderRadius: 999,
            borderCurve: "continuous",
            overflow: "hidden",
            backgroundColor: "rgba(148, 163, 184, 0.35)",
            marginTop: 8,
          }}
        >
          <View
            style={{
              width: `${resolvedProgressPercent * 100}%`,
              height: "100%",
              backgroundColor: themeColors.accent,
            }}
          />
        </View>
      ) : null}
    </View>
  );
};

export default BookImage;
