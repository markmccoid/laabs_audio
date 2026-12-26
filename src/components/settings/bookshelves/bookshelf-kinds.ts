import { getAccentForegroundColor } from "@/theme/accent-color";
import type { SymbolViewProps } from "expo-symbols";
import type { BookshelfKindTone, BookshelfSettingsItem } from "./bookshelf-settings-types";

type SymbolName = SymbolViewProps["name"];

export type BookshelfKind = {
  label: string;
  /** What the type means, for people who don't know the terms. */
  description: string;
  symbol: SymbolName;
  color: string;
  /** Text and icons on `color`. */
  ink: string;
};

const kind = (values: Omit<BookshelfKind, "ink">): BookshelfKind => ({
  ...values,
  ink: getAccentForegroundColor(values.color) === "#000000" ? "#000000" : "#FFFFFF",
});

/** Fixed colors, not the accent, so a type looks the same whatever accent the user picks. */
export const BOOKSHELF_KINDS: Record<BookshelfKindTone, BookshelfKind> = {
  derived: kind({
    label: "Built-in",
    description: "Filled by the app",
    symbol: "sparkles",
    color: "#35607F",
  }),
  custom: kind({
    label: "Device-only",
    description: "Kept on this device",
    symbol: "iphone",
    color: "#7B3F6E",
  }),
  playlist: kind({
    label: "Playlist",
    description: "Synced with Audiobookshelf",
    symbol: "music.note.list",
    color: "#D4A032",
  }),
};

export type BookshelfActionId = "convert" | "removeFromApp" | "delete";

export type BookshelfAction = {
  id: BookshelfActionId;
  label: string;
  symbol: SymbolName;
  isDestructive: boolean;
};

/** A playlist the server no longer has. It can only be removed. */
export const isMissingPlaylist = (shelf: BookshelfSettingsItem) =>
  shelf.syncStatus?.label === "Missing";

export const canRenameShelf = (shelf: BookshelfSettingsItem) =>
  shelf.kindTone !== "derived" && !isMissingPlaylist(shelf);

export const getShelfActions = (
  shelf: BookshelfSettingsItem,
  { canCreatePlaylist }: { canCreatePlaylist: boolean },
): BookshelfAction[] => {
  if (shelf.kindTone === "derived") return [];
  if (shelf.kindTone === "custom") {
    return [
      ...(canCreatePlaylist
        ? [
            {
              id: "convert" as const,
              label: "Make Playlist",
              symbol: BOOKSHELF_KINDS.playlist.symbol,
              isDestructive: false,
            },
          ]
        : []),
      { id: "delete", label: "Delete", symbol: "trash", isDestructive: true },
    ];
  }
  if (isMissingPlaylist(shelf)) {
    return [{ id: "delete", label: "Remove", symbol: "trash", isDestructive: true }];
  }
  return [
    {
      id: "removeFromApp",
      label: "Remove from App",
      symbol: "rectangle.stack.badge.minus",
      isDestructive: false,
    },
    { id: "delete", label: "Delete", symbol: "trash", isDestructive: true },
  ];
};
