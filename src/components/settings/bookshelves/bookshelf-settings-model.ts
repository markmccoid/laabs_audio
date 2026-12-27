import type { HomeShelf } from "@/hooks/use-home-shelves";
import type { PodcastHomeShelf } from "@/podcast/podcast-shelf-types";
import type { PodcastPlaylistEpisodeShelf } from "@/store/podcast-shelves-store";
import type { HomeShelfSettings } from "@/store/settings-store";
import { isSameShelfName } from "@/library/shelf-names";
import type {
  BookshelfSettingsItem,
  BookshelfSyncStatus,
  BookshelvesSettingsController,
} from "./bookshelf-settings-types";

const DEFAULT_HOME_ITEM_COUNT = 15;

export const toSyncStatus = (
  syncState: "synced" | "pending" | "missing" | "unsynced",
): BookshelfSyncStatus | null => {
  switch (syncState) {
    case "missing":
      return { label: "Missing", tone: "warning" };
    case "unsynced":
      return { label: "Unsynced", tone: "error" };
    case "pending":
      return { label: "Pending", tone: "pending" };
    case "synced":
      return null;
  }
};

export const toBookBookshelfSettingsItem = (
  shelf: HomeShelf,
): BookshelfSettingsItem => ({
  id: shelf.id,
  title: shelf.title,
  kindTone: shelf.kind,
  homeItemCount: shelf.homeItemCount,
  isVisible: shelf.isVisible,
  syncStatus:
    shelf.kind === "playlist" ? toSyncStatus(shelf.syncState) : null,
});

export const toPodcastBookshelfSettingsItem = (
  shelf: PodcastHomeShelf,
): BookshelfSettingsItem => ({
  id: shelf.id,
  title: shelf.title,
  kindTone:
    shelf.kind === "derivedEpisode" || shelf.kind === "derivedPodcast"
      ? "derived"
      : shelf.kind === "deviceEpisode"
        ? "custom"
        : "playlist",
  homeItemCount: shelf.homeItemCount,
  isVisible: shelf.isVisible,
  syncStatus:
    shelf.kind === "playlistEpisode"
      ? toSyncStatus(shelf.syncState)
      : null,
});

export const toMissingPodcastPlaylistSettingsItem = (
  shelf: PodcastPlaylistEpisodeShelf,
  settings?: HomeShelfSettings,
): BookshelfSettingsItem => ({
  id: shelf.id,
  title: shelf.name,
  kindTone: "playlist",
  homeItemCount: settings?.homeItemCount ?? DEFAULT_HOME_ITEM_COUNT,
  isVisible: settings?.isVisible ?? false,
  syncStatus: toSyncStatus(shelf.syncState),
});

/**
 * Why a shelf can't have this name, or null if it can. Playlists removed from the app count too:
 * they are still on the server, so the same name would make a second one there.
 */
export const getShelfNameError = (
  name: string,
  {
    shelves,
    suppressedShelves,
  }: Pick<BookshelvesSettingsController, "shelves" | "suppressedShelves">,
  /** The shelf being renamed, which may keep its own name. */
  shelfId?: string,
): string | null => {
  const shelf = shelves.find(({ id, title }) => id !== shelfId && isSameShelfName(title, name));
  if (shelf) {
    return `You already have a shelf named “${shelf.title}”${shelf.isVisible ? "" : ". It’s not on Home"}.`;
  }
  const removed = suppressedShelves.find(
    ({ isMissing, title }) => !isMissing && isSameShelfName(title, name),
  );
  return removed
    ? `“${removed.title}” is a playlist you removed from the app. Add it back or use another name.`
    : null;
};
