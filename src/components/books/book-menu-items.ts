import type { BookActionId, ResolvedBookAction } from "@/components/books/book-action-types";
import type { SFSymbol } from "sf-symbols-typescript";

/**
 * One item of the long-press context menu on a Home cover or a book row. An item with `submenu` opens a nested
 * menu (Bookshelves, several authors) instead of running `onPress`, unless `layout` is "row": then its items sit
 * side by side in this menu, each an icon above its label.
 */
export type BookMenuItem = {
  key: string;
  label: string;
  icon?: SFSymbol;
  disabled?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  submenu?: readonly BookMenuItem[];
  layout?: "row";
};

const run = (handler?: () => void | Promise<void>) => () => {
  void handler?.();
};

type BookMenuState = { isFavorite: boolean; isFinished: boolean };

/**
 * The actions in the row across the top of the menu, in order. Their short labels don't change
 * with the book's state, so a filled icon shows when it is already a favorite or read.
 */
const TOP_ROW_ACTIONS: readonly {
  id: BookActionId;
  label: string;
  icon: (state: BookMenuState) => SFSymbol;
}[] = [
  {
    id: "favorite",
    label: "Fav",
    icon: ({ isFavorite }) => (isFavorite ? "heart.fill" : "heart"),
  },
  {
    id: "readUnread",
    label: "Read",
    icon: ({ isFinished }) => (isFinished ? "checkmark.circle.fill" : "checkmark.circle"),
  },
  { id: "share", label: "Share", icon: () => "square.and.arrow.up" },
];

const toListItem = (action: ResolvedBookAction): BookMenuItem => {
  if (action.authorOptions) {
    return {
      key: action.id,
      label: action.label,
      icon: action.systemImage,
      submenu: action.authorOptions.map(({ name, onPress }) => ({
        key: name,
        label: name,
        icon: "person",
        onPress,
      })),
    };
  }

  if (action.id !== "bookshelves") {
    return {
      key: action.id,
      label: action.label,
      icon: action.systemImage,
      disabled: action.disabled,
      onPress: run(action.onPress),
    };
  }

  const shelfOptions = action.shelfOptions ?? [];
  return {
    key: action.id,
    label: action.label,
    icon: action.systemImage,
    submenu:
      shelfOptions.length > 0
        ? shelfOptions.map((option) => ({
            key: option.shelfId,
            label: option.title,
            icon: option.isMember ? "checkmark.circle.fill" : "circle",
            disabled: action.disabled || !option.canMutate,
            onPress: run(() => action.onSelectShelfOption?.(option)),
          }))
        : [{ key: "none", label: "No shelves", disabled: true }],
  };
};

/**
 * Maps the shared book-action controller's resolved actions onto the long-press menu: Fav, Read and
 * Share in a row across the top, then the rest as a list.
 */
export const toBookMenuItems = (
  actions: readonly ResolvedBookAction[],
  state: BookMenuState,
): BookMenuItem[] => {
  const visibleActions = actions.filter((action) => action.visible);
  const topRow = TOP_ROW_ACTIONS.flatMap(({ id, label, icon }) => {
    const action = visibleActions.find((candidate) => candidate.id === id);
    return action ? [{ ...toListItem(action), label, icon: icon(state) }] : [];
  });
  const list = visibleActions
    .filter((action) => !TOP_ROW_ACTIONS.some(({ id }) => id === action.id))
    .map(toListItem);

  return topRow.length > 0
    ? [{ key: "topRow", label: "", layout: "row", submenu: topRow }, ...list]
    : list;
};
