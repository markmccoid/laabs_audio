import BookControls from "@/components/bookComponents/book-controls";
import { CoverImage } from "@/components/images/cover-image";
import { toImportedBookProgress } from "@/imported/imported-audiobook-presentation";
import { removeImportedAudiobook } from "@/imported/imported-audiobook-library";
import { useUpNextBookActions } from "@/player/use-up-next";
import { resolveImportedCoverUri, useImportedBookRecord } from "@/imported/use-imported-books";
import { useAuthStore } from "@/auth/auth-store";
import { useSettingsStore } from "@/store/settings-store";
import { useThemeColors } from "@/theme/use-app-theme";
import { Stack, router } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useMemo } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { IMPORTED_TINT, ImportedSourceLabel } from "./imported-badge";
import { describeImportedProgress, formatImportedDuration } from "./imported-books-segment";
import { AudioImportProgressOverlay, useAudioImportFlow } from "./use-audio-import-flow";

/** Confirms removing an Imported Audiobook; `onRemoving` runs first (e.g. to leave its screen). */
export const confirmRemoveImportedAudiobook = (
  id: string,
  title: string,
  onRemoving?: () => void,
) => {
  Alert.alert(
    "Remove Imported Audiobook",
    `Remove “${title}” from this device? The original file in Files is not affected.`,
    [
      {
        text: "Remove, Keep Progress",
        onPress: () => {
          onRemoving?.();
          void removeImportedAudiobook(id);
        },
      },
      {
        text: "Remove and Delete Progress",
        style: "destructive",
        onPress: () => {
          onRemoving?.();
          void removeImportedAudiobook(id, { deleteListeningState: true });
        },
      },
      { text: "Cancel", style: "cancel" },
    ],
  );
};

const ActionButton = ({
  title,
  icon,
  destructive,
  onPress,
}: {
  title: string;
  icon: SFSymbol;
  destructive?: boolean;
  onPress: () => void;
}) => {
  const themeColors = useThemeColors();
  const tint = destructive ? "#C0392B" : themeColors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 11,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <SymbolView name={icon} size={15} tintColor={tint} />
      <Text style={{ color: tint, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
};

/** Detail screen for an Imported Audiobook: never touches Audiobookshelf. */
export const ImportedAudiobookScreen = ({ libraryItemId }: { libraryItemId: string }) => {
  const themeColors = useThemeColors();
  const record = useImportedBookRecord(libraryItemId);
  const openMainPlayerOnStart = useSettingsStore((state) => state.openPlayerOnPlaybackStart);
  const importFlow = useAudioImportFlow();
  // Custom Shelves are scoped to a signed-in library, so the button needs one.
  const canUseBookshelves = useAuthStore((state) =>
    Boolean(state.activeLibraryId && state.activeLibraryUserKey),
  );
  const progress = useMemo(() => (record ? toImportedBookProgress(record) : undefined), [record]);

  const upNextActions = useUpNextBookActions(
    { id: libraryItemId, title: record?.title, author: record?.author },
    Boolean(progress?.isFinished),
  );

  if (!record || record.removedAt) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
        <Stack.Screen options={{ headerTitle: "" }} />
        <Text style={{ color: themeColors.textMuted }}>This imported audiobook was removed.</Text>
      </View>
    );
  }

  const coverUri = resolveImportedCoverUri(record);
  const metaParts = [
    formatImportedDuration(record.durationSeconds),
    record.chapters.length ? `${record.chapters.length} chapters` : null,
    record.tracks.length > 1 ? `${record.tracks.length} files` : null,
  ].filter(Boolean);

  return (
    // collapsable={false} keeps the list in UIKit's first-subview chain so the tab bar
    // minimizes on scroll (see src/app/(tabs)/(home)/index.tsx).
    <View collapsable={false} style={{ flex: 1, backgroundColor: themeColors.bg }}>
      <Stack.Screen options={{ headerTitle: record.title }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingBottom: 120, gap: 16 }}
      >
        <View style={{ alignItems: "center", gap: 14 }}>
          <CoverImage
            libraryItemId={record.id}
            coverUri={coverUri}
            showFinishedIndicator={Boolean(progress?.isFinished)}
            style={{
              width: 240,
              height: 240,
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: themeColors.border,
              backgroundColor: themeColors.surface,
              opacity: record.audioPresent ? 1 : 0.5,
            }}
          />
          <ImportedSourceLabel />
        </View>

        <View style={{ gap: 4 }}>
          <Text selectable style={{ color: themeColors.text, fontSize: 22, fontWeight: "700" }}>
            {record.title}
          </Text>
          {record.author ? (
            <Text selectable style={{ color: themeColors.text, fontSize: 16 }}>
              {record.author}
            </Text>
          ) : null}
          {record.narrator ? (
            <Text selectable style={{ color: themeColors.textMuted, fontSize: 14 }}>
              Narrated by {record.narrator}
            </Text>
          ) : null}
          <Text style={{ color: themeColors.textMuted, fontSize: 13, fontVariant: ["tabular-nums"] }}>
            {[...metaParts, record.audioPresent ? describeImportedProgress(record, progress) : null]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>

        {record.audioPresent ? (
          <BookControls libraryItemId={record.id} openMainPlayerOnStart={openMainPlayerOnStart} />
        ) : (
          <View
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 12,
              borderCurve: "continuous",
              borderWidth: 1,
              borderColor: IMPORTED_TINT,
              backgroundColor: themeColors.surface,
            }}
          >
            <Text style={{ color: themeColors.text, fontWeight: "600" }}>Audio missing</Text>
            <Text style={{ color: themeColors.textMuted }}>
              The audio for this book is no longer on this device, for example after restoring from a
              backup. Re-import the file to play it again. Your progress is kept.
            </Text>
            <ActionButton
              title="Re-import Audio"
              icon="arrow.down.doc"
              onPress={() => void importFlow.startReimport(record.id)}
            />
          </View>
        )}

        {upNextActions.length > 0 ? (
          <View style={{ flexDirection: "row", gap: 10 }}>
            {upNextActions.map((action) => (
              <ActionButton
                key={action.id}
                title={action.label}
                icon={action.systemImage}
                onPress={action.onPress}
              />
            ))}
          </View>
        ) : null}

        {canUseBookshelves ? (
          <ActionButton
            title="Bookshelves"
            icon="books.vertical"
            onPress={() =>
              router.push({ pathname: "/book-bookshelves", params: { libraryItemId: record.id } })
            }
          />
        ) : null}

        <View style={{ flexDirection: "row", gap: 10 }}>
          <ActionButton
            title="Edit Details"
            icon="pencil"
            onPress={() => router.push({ pathname: "/imported-book-edit", params: { libraryItemId: record.id } })}
          />
          <ActionButton
            title="Remove"
            icon="trash"
            destructive
            onPress={() => confirmRemoveImportedAudiobook(record.id, record.title, router.back)}
          />
        </View>

        {record.description ? (
          <Text selectable style={{ color: themeColors.text, fontSize: 15, lineHeight: 21 }}>
            {record.description}
          </Text>
        ) : null}
      </ScrollView>
      <AudioImportProgressOverlay progress={importFlow.progress} />
    </View>
  );
};
