import { CoverImage } from "@/components/images/cover-image";
import { useGetItemDetails } from "@/hooks/abs-data-hooks";
import { resolveStoredDownloadCoverUri, useDeviceBooksStore } from "@/store/device-books-store";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The cover on black, as large as the screen allows. Pinch to zoom, X to close. */
export const BookCoverViewer = () => {
  const { libraryItemId } = useLocalSearchParams<{ libraryItemId: string }>();
  const { data: book } = useGetItemDetails(libraryItemId);
  const localCoverUri = useDeviceBooksStore((state) =>
    resolveStoredDownloadCoverUri(state.downloadedBookData[libraryItemId]),
  );
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={() => router.back()}
      style={{ flex: 1, backgroundColor: "#000000" }}
    >
      <StatusBar style="light" />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ width, height }}
        contentInsetAdjustmentBehavior="never"
        maximumZoomScale={4}
        centerContent
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
      >
        <CoverImage
          accessible
          accessibilityLabel={`Cover of ${book?.title ?? "this book"}`}
          libraryItemId={libraryItemId}
          coverUri={book?.coverUri}
          localCoverUri={localCoverUri}
          variant="full"
          contentFit="contain"
          style={{ width, height }}
        />
      </ScrollView>
      <Text
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 24,
          right: 24,
          bottom: insets.bottom + 20,
          textAlign: "center",
          fontSize: 15,
          fontWeight: "600",
          color: "#ffffff",
        }}
      >
        {book?.title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close cover"
        onPress={() => router.back()}
        hitSlop={8}
        style={({ pressed }) => ({
          position: "absolute",
          top: insets.top + 8,
          right: insets.right + 16,
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(60, 60, 60, 0.85)",
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <SymbolView name="xmark" size={17} weight="bold" tintColor="#ffffff" />
      </Pressable>
    </View>
  );
};
