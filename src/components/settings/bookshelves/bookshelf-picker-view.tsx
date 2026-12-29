import { useSheetBackgroundColor } from "@/components/bookComponents/book-detail-sheet-theme";
import { useThemeColors } from "@/theme/use-app-theme";
import { router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BOOKSHELF_KINDS } from "./bookshelf-kinds";
import { BookshelfRowFrame, BookshelfRowTitle } from "./bookshelf-list-item";
import { BookshelfSection } from "./bookshelf-section";
import type { BookshelfSyncStatus } from "./bookshelf-settings-types";

export type BookshelfPickerItem = {
  id: string;
  title: string;
  kindTone: "custom" | "playlist";
  /** Like "12 books". */
  detail: string;
  placement: "onHome" | "notOnHome" | "removed";
  syncStatus: BookshelfSyncStatus | null;
  isSelected: boolean;
  isDisabled: boolean;
};

// The same groups and names as Bookshelf Settings.
const SECTIONS = [
  { placement: "onHome", title: "On Home" },
  { placement: "notOnHome", title: "Not on Home" },
  { placement: "removed", title: "Removed from App" },
] as const;

type BookshelfPickerRowProps = {
  shelf: BookshelfPickerItem;
  isFirst: boolean;
  onToggle: () => void;
};

const BookshelfPickerRow = ({ shelf, isFirst, onToggle }: BookshelfPickerRowProps) => {
  const themeColors = useThemeColors();
  const kind = BOOKSHELF_KINDS[shelf.kindTone];
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${shelf.title}, ${kind.label}, ${shelf.syncStatus?.label ?? shelf.detail}`}
      accessibilityState={{ checked: shelf.isSelected, disabled: shelf.isDisabled }}
      disabled={shelf.isDisabled}
      onPress={onToggle}
      style={({ pressed }) => ({ opacity: shelf.isDisabled ? 0.5 : pressed ? 0.7 : 1 })}
    >
      <BookshelfRowFrame kind={kind} isOnHome={shelf.placement === "onHome"} isFirst={isFirst}>
        <View style={{ flex: 1 }}>
          <BookshelfRowTitle
            title={shelf.title}
            kind={kind}
            syncStatus={shelf.syncStatus}
            detail={shelf.detail}
          />
        </View>
        <View style={{ width: 50, alignItems: "center" }}>
          <SymbolView
            name={shelf.isSelected ? "checkmark.circle.fill" : "circle"}
            tintColor={shelf.isSelected ? themeColors.accent : themeColors.textMuted}
            size={24}
          />
        </View>
      </BookshelfRowFrame>
    </Pressable>
  );
};

type BookshelfPickerViewProps = {
  shelves: BookshelfPickerItem[];
  /** Shown when there are no shelves to pick from. */
  emptyMessage: string;
  onToggle: (shelfId: string) => void;
};

/** Picks the shelves a book or an episode is on. Looks like the list in Bookshelf Settings. */
export const BookshelfPickerView = ({
  shelves,
  emptyMessage,
  onToggle,
}: BookshelfPickerViewProps) => {
  const themeColors = useThemeColors();
  const sheetBackground = useSheetBackgroundColor();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: sheetBackground }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: Math.max(24, insets.bottom + 12),
        gap: 22,
      }}
    >
      <Stack.Screen options={{ headerTitle: "Add To Bookshelves" }} />
      {shelves.length === 0 ? (
        <Text style={{ color: themeColors.textMuted, fontSize: 15, paddingHorizontal: 14 }}>
          {emptyMessage}
        </Text>
      ) : null}
      {SECTIONS.map(({ placement, title }) => {
        const sectionShelves = shelves.filter((shelf) => shelf.placement === placement);
        if (sectionShelves.length === 0) return null;
        return (
          <BookshelfSection key={placement} title={title}>
            {sectionShelves.map((shelf, index) => (
              <BookshelfPickerRow
                key={shelf.id}
                shelf={shelf}
                isFirst={index === 0}
                onToggle={() => onToggle(shelf.id)}
              />
            ))}
          </BookshelfSection>
        );
      })}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.dismissTo("/(tabs)/settings/bookshelves")}
        style={({ pressed }) => ({
          minHeight: 48,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: themeColors.accent, fontSize: 16, fontWeight: "600" }}>
          Open Bookshelf Settings
        </Text>
      </Pressable>
    </ScrollView>
  );
};
