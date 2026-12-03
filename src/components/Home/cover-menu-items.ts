import type { ResolvedBookAction } from "@/components/books/book-action-types";
import type { SFSymbol } from "sf-symbols-typescript";

/**
 * One row of the long-press context menu on a Home cover. A row with `submenu` opens a nested
 * menu (Bookshelves) instead of running `onPress`.
 */
export type CoverMenuItem = {
  key: string;
  label: string;
  icon?: SFSymbol;
  disabled?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  submenu?: readonly CoverMenuItem[];
};

const run = (handler?: () => void | Promise<void>) => () => {
  void handler?.();
};

/** Maps the shared book-action controller's resolved actions onto cover menu rows. */
export const toCoverMenuItems = (actions: readonly ResolvedBookAction[]): CoverMenuItem[] =>
  actions
    .filter((action) => action.visible)
    .map((action): CoverMenuItem => {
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
    });
