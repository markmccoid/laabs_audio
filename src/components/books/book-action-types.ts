import type { ShelfMembershipOption } from "@/hooks/use-shelf-membership-options";
import type { SFSymbols7_0 } from "sf-symbols-typescript";

export type BookActionId =
  | "playPause"
  | "bookshelves"
  | "favorite"
  | "readUnread"
  | "share"
  | "viewAuthor"
  | "continueListeningVisibility";

export const LIBRARY_BOOK_ACTIONS = [
  "playPause",
  "bookshelves",
  "viewAuthor",
  "favorite",
  "readUnread",
  "share",
] as const satisfies readonly BookActionId[];

export const HOME_BOOK_ACTIONS = [
  "playPause",
  "bookshelves",
  "viewAuthor",
  "favorite",
  "readUnread",
  "share",
  "continueListeningVisibility",
] as const satisfies readonly BookActionId[];

export type ResolvedBookAction = {
  id: BookActionId;
  label: string;
  systemImage?: SFSymbols7_0;
  visible: boolean;
  disabled: boolean;
  onPress?: () => void | Promise<void>;
  shelfOptions?: readonly ShelfMembershipOption[];
  onSelectShelfOption?: (option: ShelfMembershipOption) => void | Promise<void>;
  /** Set when the book has several authors to choose from; `onPress` is then unset. */
  authorOptions?: readonly { name: string; onPress: () => void }[];
};
