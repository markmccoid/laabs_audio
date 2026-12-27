import { favoritesApi } from "@/api/favorites-api";
import { useAuthStore } from "@/auth/auth-store";
import type { useGetItemDetails } from "@/hooks/abs-data-hooks";
import { useFavoriteBookAction } from "@/hooks/use-favorite-book-action";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { getBookDetailHref } from "@/navigation/book-links";
import { resolveTabsLocation } from "@/navigation/tabs-location";
import { shareBook } from "@/sharing/book-share";
import { Link, router, useNavigation } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

type MainPlayerCoverMenuProps = {
  libraryItemId: string;
  title: string;
  author?: string | null;
  bookData: ReturnType<typeof useGetItemDetails>["data"];
  localCoverUri?: string | null;
  size: number;
  children: ReactNode;
};

/** The native long-press menu on the main player's book cover. */
export const MainPlayerCoverMenu = ({
  libraryItemId,
  title,
  author,
  bookData,
  localCoverUri,
  size,
  children,
}: MainPlayerCoverMenuProps) => {
  const navigation = useNavigation();
  const { canToggleFavorite, isToggleFavoritePending, toggleFavorite } = useFavoriteBookAction();
  const favoriteTagValue = useAuthStore((state) =>
    favoritesApi.buildFavoriteTagValue(state.storedUsername),
  );
  // Same source as the detail page. Without tags the toggle stays disabled: it writes the
  // whole tag list back, so starting from an empty one would drop the book's other tags.
  const tags = bookData?.media?.tags ?? bookData?.tags;
  const isFavorite = Boolean(
    tags && favoriteTagValue && favoritesApi.hasFavoriteTag(tags, favoriteTagValue),
  );
  // Favorites and shared links belong to Audiobookshelf, which has no Imported Audiobooks.
  const isLibraryBook = !isImportedAudiobookId(libraryItemId);

  const openBookDetails = () => {
    const { routeSource, visibleLibraryItemId } = resolveTabsLocation(
      navigation.getState()?.routes ?? [],
    );
    // Close the player first: pushing from it would stack a second copy of the tabs on top.
    router.dismissAll();
    if (visibleLibraryItemId !== libraryItemId) {
      router.push(getBookDetailHref(libraryItemId, { routeSource }));
    }
  };

  return (
    // Link only supplies the native menu. Its trigger is a plain View, which ignores the
    // onPress Link passes down, so a tap on the cover does nothing.
    <Link
      href={getBookDetailHref(libraryItemId)}
      asChild
      role="img"
      accessibilityLabel={`${title} cover`}
      accessibilityHint="Touch and hold for book options"
    >
      <Link.Trigger>
        <View
          accessible
          style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
        >
          {children}
        </View>
      </Link.Trigger>
      <Link.Menu title={title}>
        {isLibraryBook ? (
          <Link.MenuAction
            icon="square.and.arrow.up"
            onPress={() =>
              void shareBook({
                libraryItemId,
                title,
                author,
                coverUri: bookData?.coverUri,
                localCoverUri,
                version: bookData?.updatedAt,
              })
            }
          >
            Share Book
          </Link.MenuAction>
        ) : null}
        {isLibraryBook ? (
          <Link.MenuAction
            icon={isFavorite ? "heart.slash" : "heart"}
            disabled={!tags || !canToggleFavorite || isToggleFavoritePending}
            onPress={() =>
              void toggleFavorite({ libraryItemId, currentTags: tags ?? [], isFavorite })
            }
          >
            {isFavorite ? "Remove Favorite" : "Mark as Favorite"}
          </Link.MenuAction>
        ) : null}
        <Link.MenuAction icon="book.fill" onPress={openBookDetails}>
          Book Details
        </Link.MenuAction>
      </Link.Menu>
    </Link>
  );
};
