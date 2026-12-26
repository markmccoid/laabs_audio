import { isSameShelfName } from "@/library/shelf-names";
import { useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import { Pressable, Text, View } from "react-native";
import { alertShelfNameTaken } from "./bookshelf-confirmations";
import { BOOKSHELF_KINDS } from "./bookshelf-kinds";
import type {
  BookshelvesSettingsController,
  SuppressedBookshelfSettingsItem,
} from "./bookshelf-settings-types";

/** Playlists the user removed from the app, which are still on the server. */
export const RemovedBookshelves = ({
  controller: { shelves, suppressedShelves, restoreSuppressedShelf },
}: {
  controller: BookshelvesSettingsController;
}) => {
  const themeColors = useThemeColors();
  if (suppressedShelves.length === 0) return null;

  const restore = (removed: SuppressedBookshelfSettingsItem) => {
    const sameName = shelves.find((shelf) => isSameShelfName(shelf.title, removed.title));
    if (sameName) alertShelfNameTaken(sameName.title);
    else restoreSuppressedShelf(removed.id);
  };

  return (
    <View style={{ gap: 7 }}>
      <Text
        accessibilityRole="header"
        style={{ color: themeColors.textMuted, fontSize: 14, fontWeight: "600", paddingLeft: 14 }}
      >
        Removed from App
      </Text>
      <View
        style={{
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          overflow: "hidden",
        }}
      >
        {suppressedShelves.map((shelf, index) => (
          <View
            key={shelf.id}
            style={{
              minHeight: 48,
              paddingLeft: 14,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              borderTopWidth: index === 0 ? 0 : 0.5,
              borderTopColor: themeColors.border,
            }}
          >
            <SymbolView
              name={BOOKSHELF_KINDS.playlist.symbol}
              tintColor={BOOKSHELF_KINDS.playlist.color}
              size={19}
            />
            <Text numberOfLines={1} style={{ flex: 1, color: themeColors.textMuted, fontSize: 16 }}>
              {shelf.title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Restore ${shelf.title}`}
              onPress={() => restore(shelf)}
              style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 14 }}
            >
              <Text style={{ color: themeColors.accent, fontSize: 16, fontWeight: "600" }}>
                Restore
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
};
