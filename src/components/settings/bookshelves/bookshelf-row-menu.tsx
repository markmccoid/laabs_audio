import { MAX_HOME_SHELF_ITEM_COUNT, MIN_HOME_SHELF_ITEM_COUNT } from "@/store/settings-store";
import { MenuView, type MenuAction } from "@expo/ui/community/menu";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { canRenameShelf, getShelfActions, type BookshelfActionId } from "./bookshelf-kinds";
import type {
  BookshelfSettingsItem,
  BookshelvesSettingsController,
} from "./bookshelf-settings-types";

const COUNT_PREFIX = "count:";
const COUNT_STEP = 5;

/** Every fifth count, and the shelf's own when it is another one. */
const getCountChoices = (current: number) => {
  const choices = new Set([current]);
  for (
    let count = MIN_HOME_SHELF_ITEM_COUNT;
    count <= MAX_HOME_SHELF_ITEM_COUNT;
    count += COUNT_STEP
  ) {
    choices.add(count);
  }
  return [...choices].sort((left, right) => left - right);
};

type BookshelfRowMenuProps = {
  shelf: BookshelfSettingsItem;
  controller: BookshelvesSettingsController;
  onRename: () => void;
  children: ReactNode;
};

/** Opens a shelf's settings as a menu, on the row that was tapped. */
export const BookshelfRowMenu = ({
  shelf,
  controller,
  onRename,
  children,
}: BookshelfRowMenuProps) => {
  // The menu sizes itself to its content, so give that the width the row has for it.
  const [width, setWidth] = useState<number>();
  const actions: MenuAction[] = [
    {
      id: "count",
      title: `Items on Home: ${shelf.homeItemCount}`,
      image: "number",
      subactions: getCountChoices(shelf.homeItemCount).map((count) => ({
        id: `${COUNT_PREFIX}${count}`,
        title: `${count}`,
        state: count === shelf.homeItemCount ? "on" : "off",
      })),
    },
    ...(canRenameShelf(shelf) ? [{ id: "rename", title: "Rename", image: "pencil" as const }] : []),
    ...getShelfActions(shelf, controller).map((action): MenuAction => ({
      id: action.id,
      title: action.label,
      image: action.symbol as MenuAction["image"],
      attributes: { destructive: action.isDestructive },
    })),
  ];

  return (
    <View
      style={{ flex: 1 }}
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}
    >
      <MenuView
        // The menu covers the row, so it says which shelf it is for.
        title={shelf.title}
        actions={actions}
        onPressAction={({ nativeEvent: { event } }) => {
          if (event === "rename") onRename();
          else if (event.startsWith(COUNT_PREFIX)) {
            controller.setHomeItemCount(shelf.id, Number(event.slice(COUNT_PREFIX.length)));
          } else controller.runAction(shelf.id, event as BookshelfActionId);
        }}
      >
        <View style={{ width }}>{children}</View>
      </MenuView>
    </View>
  );
};
