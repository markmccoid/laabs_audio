import { useAuthStore } from "@/auth/auth-store";
import {
  BookshelfPickerView,
  type BookshelfPickerItem,
} from "@/components/settings/bookshelves/bookshelf-picker-view";
import { toSyncStatus } from "@/components/settings/bookshelves/bookshelf-settings-model";
import { useHomeShelfScopeKey } from "@/hooks/use-home-shelf-scope-key";
import {
  useBookShelfManagementOptions,
  type ShelfMembershipOption,
} from "@/hooks/use-shelf-membership-options";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { useDeviceBooksActions } from "@/store/device-books-store";
import { useSettingsStore } from "@/store/settings-store";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";

const EMPTY_ORDER: string[] = [];

const resolveParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const BookBookshelvesSheet = () => {
  const [optimisticSelectionState, setOptimisticSelectionState] = useState<{
    libraryItemId?: string;
    byShelfId: Record<string, boolean>;
  }>({ byShelfId: {} });
  const { libraryItemId: libraryItemIdParam } = useLocalSearchParams<{
    libraryItemId?: string | string[];
  }>();
  const libraryItemId = resolveParam(libraryItemIdParam);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const shelfMembershipOptions = useBookShelfManagementOptions(libraryItemId);
  const {
    addBookToCustomShelf,
    removeBookFromCustomShelf,
    addBooksToPlaylistShelfOptimistic,
    removeBooksFromPlaylistShelfOptimistic,
  } = useDeviceBooksActions();
  const shelfScopeKey = useHomeShelfScopeKey();
  const shelfOrder = useSettingsStore((state) =>
    shelfScopeKey
      ? (state.homeShelvesByScope[shelfScopeKey]?.shelfOrder ?? EMPTY_ORDER)
      : EMPTY_ORDER,
  );
  const canMutate = Boolean(libraryItemId && shelfScopeKey);
  const shelves = useMemo(() => {
    if (!libraryItemId) return [];
    // Playlist Shelves are Audiobookshelf playlists, which can't hold Imported Audiobooks.
    const options = isImportedAudiobookId(libraryItemId)
      ? shelfMembershipOptions.filter((option) => option.kind === "custom")
      : shelfMembershipOptions;
    // Home's order, with shelves it has no place for yet at the end.
    const position = (option: ShelfMembershipOption) => {
      const index = shelfOrder.indexOf(option.shelfId);
      return index === -1 ? shelfOrder.length : index;
    };
    return [...options].sort((a, b) => position(a) - position(b));
  }, [libraryItemId, shelfMembershipOptions, shelfOrder]);
  const optimisticSelectionByShelfId =
    optimisticSelectionState.libraryItemId === libraryItemId
      ? optimisticSelectionState.byShelfId
      : {};

  const clearOptimisticSelection = (shelfId: string, expectedSelected: boolean) => {
    setOptimisticSelectionState((current) => {
      if (current.libraryItemId !== libraryItemId) return current;
      if (current.byShelfId[shelfId] !== expectedSelected) return current;
      const { [shelfId]: _cleared, ...remaining } = current.byShelfId;
      return { libraryItemId, byShelfId: remaining };
    });
  };

  const toggleMembership = (option: ShelfMembershipOption) => {
    if (!libraryItemId || !canMutate) return;
    if (!option.canMutate) return;
    const scopeOptions = { userKey: activeLibraryUserKey, libraryId: activeLibraryId };
    const nextSelected = !option.isMember;

    setOptimisticSelectionState((current) => ({
      libraryItemId,
      byShelfId: {
        ...(current.libraryItemId === libraryItemId ? current.byShelfId : {}),
        [option.shelfId]: nextSelected,
      },
    }));

    if (option.kind === "custom") {
      if (option.isMember) {
        removeBookFromCustomShelf(option.shelfId, libraryItemId, scopeOptions);
      } else {
        addBookToCustomShelf(option.shelfId, libraryItemId, scopeOptions);
      }
      setTimeout(() => clearOptimisticSelection(option.shelfId, nextSelected), 150);
      return;
    }

    const operation = option.isMember
      ? removeBooksFromPlaylistShelfOptimistic(option.shelfId, [libraryItemId], scopeOptions)
      : addBooksToPlaylistShelfOptimistic(option.shelfId, [libraryItemId], scopeOptions);

    void operation.finally(() => {
      clearOptimisticSelection(option.shelfId, nextSelected);
    });
  };

  const pickerItems = shelves.map<BookshelfPickerItem>((option) => ({
    id: option.shelfId,
    title: option.title,
    kindTone: option.kind,
    detail: option.bookCount === 1 ? "1 book" : `${option.bookCount} books`,
    placement: option.isSuppressed ? "removed" : option.isHiddenFromHome ? "notOnHome" : "onHome",
    syncStatus: option.syncState ? toSyncStatus(option.syncState) : null,
    isSelected: optimisticSelectionByShelfId[option.shelfId] ?? option.isMember,
    isDisabled: !canMutate || !option.canMutate,
  }));

  return (
    <BookshelfPickerView
      shelves={pickerItems}
      emptyMessage={
        libraryItemId
          ? "No shelves yet. Use Settings to create your first shelf."
          : "Book ID is missing. Close this sheet and open the book again."
      }
      onToggle={(shelfId) => {
        const option = shelves.find((shelf) => shelf.shelfId === shelfId);
        if (option) toggleMembership(option);
      }}
    />
  );
};
