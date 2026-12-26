import { useMemo, useState } from "react";
import type { SortableFlexDragEndParams } from "react-native-sortables";
import type {
  BookshelfSettingsItem,
  BookshelvesSettingsController,
} from "./bookshelf-settings-types";

const areIdsEqual = (left: string[], right: string[]) =>
  left.length === right.length && left.every((id, index) => id === right[index]);

/**
 * The shelves in the order the user dragged them to, before the store catches up. With
 * `sortsVisibleOnly`, only the shown shelves are being dragged and the hidden ones keep their place.
 */
export const useShelfOrder = (
  { shelves, reorderShelves }: Pick<BookshelvesSettingsController, "shelves" | "reorderShelves">,
  { sortsVisibleOnly }: { sortsVisibleOnly: boolean },
) => {
  const sourceIds = useMemo(() => shelves.map((shelf) => shelf.id), [shelves]);
  const [dragged, setDragged] = useState<{ sourceIds: string[]; orderedIds: string[] }>({
    sourceIds: [],
    orderedIds: [],
  });
  const orderedIds = areIdsEqual(dragged.sourceIds, sourceIds) ? dragged.orderedIds : sourceIds;
  const orderedShelves = useMemo(() => {
    const shelfById = new Map(shelves.map((shelf) => [shelf.id, shelf]));
    return orderedIds
      .map((id) => shelfById.get(id))
      .filter((shelf): shelf is BookshelfSettingsItem => Boolean(shelf));
  }, [orderedIds, shelves]);

  const handleDragEnd = ({ order }: SortableFlexDragEndParams) => {
    let nextIds: string[];
    if (sortsVisibleOnly) {
      const visibleIds = order(
        orderedShelves.filter((shelf) => shelf.isVisible).map((shelf) => shelf.id),
      );
      let visibleIndex = 0;
      nextIds = orderedShelves.map((shelf) =>
        shelf.isVisible ? (visibleIds[visibleIndex++] ?? shelf.id) : shelf.id,
      );
    } else {
      nextIds = order(orderedIds);
    }
    setDragged({ sourceIds, orderedIds: nextIds });
    reorderShelves(nextIds);
  };

  return { orderedShelves, handleDragEnd };
};
