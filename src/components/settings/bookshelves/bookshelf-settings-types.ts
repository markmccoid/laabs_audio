import type { BookshelfActionId } from "./bookshelf-kinds";

export type BookshelfKindTone = "derived" | "custom" | "playlist";

export type BookshelfSyncStatus = {
  label: "Missing" | "Unsynced" | "Pending";
  tone: "warning" | "error" | "pending";
};

export type BookshelfSettingsItem = {
  id: string;
  title: string;
  kindTone: BookshelfKindTone;
  homeItemCount: number;
  isVisible: boolean;
  syncStatus: BookshelfSyncStatus | null;
};

export type SuppressedBookshelfSettingsItem = {
  id: string;
  title: string;
  /** Like "12 books". */
  itemLabel: string;
  /** The server no longer has it. */
  isMissing: boolean;
};

export type NewBookshelf = { name: string; kind: "custom" | "playlist" };

export type BookshelvesSettingsController = {
  scopeKey: string | null;
  shelves: BookshelfSettingsItem[];
  suppressedShelves: SuppressedBookshelfSettingsItem[];
  /** Playlist Shelves need a server, so there are none to make while signed out or offline. */
  canCreatePlaylist: boolean;
  /** Adds a shelf at the top, shown on Home. Resolves to its id, or null if it wasn't created. */
  addShelf: (shelf: NewBookshelf) => Promise<string | null>;
  /** Brings a playlist that was removed from the app back, at the top and shown on Home. */
  addRemovedPlaylist: (shelfId: string) => void;
  /** Gets the playlists from the server again, so the lists here are up to date. */
  refreshPlaylists: () => Promise<unknown>;
  renameShelf: (shelfId: string, name: string) => void;
  setHomeItemCount: (shelfId: string, count: number) => void;
  /** Asks first, then does it. */
  runAction: (shelfId: string, action: BookshelfActionId) => void;
  toggleVisibility: (shelfId: string, nextVisibility: boolean) => void;
  reorderShelves: (orderedShelfIds: string[]) => void;
  restoreSuppressedShelf: (shelfId: string) => void;
};
