import type { LibraryItemSummary } from "@/api/library-items-api";
import type { UserBookProgress } from "@/api/me-api";
import type { BookMenuItem } from "@/components/books/book-menu-items";
import { setImportedBookFinished } from "@/imported/imported-audiobook-library";
import { usePlaybackStore } from "@/player";
import { requestPlaybackToggleForIdentity } from "@/player/request-playback-toggle";
import { showPlaybackError } from "@/player/show-playback-error";
import { usePlaybackControls } from "@/player/use-playback-controls";
import { useUpNextBookActions } from "@/player/use-up-next";
import {
  useBookMenuShelfOptions,
  useShelfMembershipContext,
} from "@/hooks/use-shelf-membership-options";
import { useDeviceBooksActions } from "@/store/device-books-store";
import { useImportedBooksStore } from "@/store/imported-books-store";
import { router } from "expo-router";
import { Alert } from "react-native";
import { confirmRemoveImportedAudiobook } from "./imported-audiobook-screen";

/**
 * Home cover menu rows for an Imported Audiobook. Only local actions: no favorites or sharing,
 * which belong to Audiobookshelf, and only Custom Shelves.
 */
export const useImportedBookCoverMenuItems = (
  book: LibraryItemSummary,
  progress?: UserBookProgress,
): BookMenuItem[] => {
  const isAudioPresent = useImportedBooksStore((state) =>
    Boolean(state.importedBooksById[book.id]?.audioPresent),
  );
  const isLoadedBook = usePlaybackStore((state) => state.libraryItemId === book.id);
  const { canToggle, action } = usePlaybackControls({ libraryItemId: book.id }, isAudioPresent);
  const isPlaying = action === "pause";
  const isFinished = Boolean(progress?.isFinished);
  const upNextActions = useUpNextBookActions(book, isFinished);
  const { activeLibraryId, activeLibraryUserKey } = useShelfMembershipContext();
  const { addBookToCustomShelf, removeBookFromCustomShelf } = useDeviceBooksActions();
  // Only Custom Shelves: Playlist Shelves are Audiobookshelf playlists and can't hold imported books.
  const customShelfOptions = useBookMenuShelfOptions(book.id).filter(
    (option) => option.kind === "custom",
  );

  const toggleShelf = (shelfId: string, isMember: boolean) => {
    const scope = { userKey: activeLibraryUserKey, libraryId: activeLibraryId };
    if (isMember) removeBookFromCustomShelf(shelfId, book.id, scope);
    else addBookToCustomShelf(shelfId, book.id, scope);
  };

  const togglePlayback = async () => {
    try {
      await requestPlaybackToggleForIdentity({ libraryItemId: book.id }, isAudioPresent);
    } catch (error) {
      showPlaybackError(error);
    }
  };

  const toggleFinished = () => {
    const title = isFinished ? "Mark as Unread" : "Mark as Read";
    const message = isFinished
      ? `Reset “${book.title}” to the beginning and mark it as unread?`
      : isLoadedBook
        ? `Stop playback, move “${book.title}” to the end, and mark it as finished?`
        : `Move “${book.title}” to the end and mark it as finished?`;
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: isFinished ? "Mark Unread" : "Mark Read",
        onPress: () =>
          void setImportedBookFinished(book.id, !isFinished).catch(() =>
            Alert.alert(isFinished ? "Unable to mark as unread" : "Unable to mark as read"),
          ),
      },
    ]);
  };

  return [
    {
      key: "playPause",
      label: isPlaying ? "Pause" : "Play",
      icon: isPlaying ? "pause.fill" : "play.fill",
      disabled: !canToggle,
      onPress: () => void togglePlayback(),
    },
    ...upNextActions.map(({ id, label, systemImage, onPress }) => ({
      key: id,
      label,
      icon: systemImage,
      onPress,
    })),
    // Custom Shelves belong to a signed-in library, so there are none in signed-out modes.
    ...(customShelfOptions.length > 0
      ? [
          {
            key: "bookshelves",
            label: "Bookshelves",
            icon: "books.vertical",
            submenu: customShelfOptions.map((option) => ({
              key: option.shelfId,
              label: option.title,
              icon: option.isMember ? "checkmark.circle.fill" : "circle",
              disabled: !option.canMutate,
              onPress: () => toggleShelf(option.shelfId, option.isMember),
            })),
          } satisfies BookMenuItem,
        ]
      : []),
    {
      key: "readUnread",
      label: isFinished ? "Mark as Unread" : "Mark as Read",
      icon: isFinished ? "arrow.counterclockwise.circle" : "checkmark.circle",
      onPress: toggleFinished,
    },
    {
      key: "edit",
      label: "Edit Details",
      icon: "pencil",
      onPress: () =>
        router.push({ pathname: "/imported-book-edit", params: { libraryItemId: book.id } }),
    },
    {
      key: "remove",
      label: "Remove",
      icon: "trash",
      destructive: true,
      onPress: () => confirmRemoveImportedAudiobook(book.id, book.title),
    },
  ];
};
