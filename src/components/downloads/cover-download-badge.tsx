import { useBookDownloadItem, useDownloadPercent } from "@/downloads/use-book-download";
import { selectIsBookFullyDownloaded, useDeviceBooksStore } from "@/store/device-books-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { View } from "react-native";
import { DownloadRing } from "./download-ring";

const FAILED_COLOR = "#c0392b";

type FrameProps = { inset: number; isTight?: boolean; children: ReactNode };

export const CoverBadgeFrame = ({ inset, isTight = false, children }: FrameProps) => (
  <View
    pointerEvents="none"
    style={{
      position: "absolute",
      bottom: inset,
      left: inset,
      borderRadius: 999,
      borderCurve: "continuous",
      backgroundColor: "rgba(255,255,255,0.88)",
      boxShadow: "0 4px 10px rgba(15, 23, 42, 0.22)",
      padding: isTight ? 2 : 4,
    }}
  >
    {children}
  </View>
);

/** Only this small part redraws as the number climbs, never the cover itself. */
const RunningRing = ({ id, size, color }: { id: string; size: number; color: string }) => (
  <DownloadRing
    percent={useDownloadPercent(id)}
    size={size}
    strokeWidth={Math.max(2, size * 0.13)}
    color={color}
    trackColor="rgba(15, 23, 42, 0.16)"
    symbol="arrow.down"
  />
);

/** The book's download state in the corner of its cover: waiting, progress, failed or on device. */
export const CoverDownloadBadge = ({
  libraryItemId,
  size,
  inset,
}: {
  libraryItemId?: string;
  size: number;
  inset: number;
}) => {
  const themeColors = useThemeColors();
  const item = useBookDownloadItem(libraryItemId);
  const isDownloaded = useDeviceBooksStore((state) =>
    libraryItemId ? selectIsBookFullyDownloaded(state, libraryItemId) : false,
  );
  if (!item && !isDownloaded) return null;

  return (
    <CoverBadgeFrame inset={inset} isTight={size < 20}>
      {item?.status === "downloading" ? (
        <RunningRing id={item.id} size={size} color={themeColors.accent} />
      ) : item?.status === "failed" ? (
        <SymbolView name="exclamationmark.circle.fill" size={size} tintColor={FAILED_COLOR} />
      ) : item ? (
        <SymbolView name="clock" size={size} tintColor={themeColors.accent} />
      ) : (
        <SymbolView name="icloud.fill" size={size} tintColor={themeColors.accent} />
      )}
    </CoverBadgeFrame>
  );
};
