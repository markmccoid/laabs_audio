import { isSameShelfName } from "@/library/shelf-names";
import { useThemeColors } from "@/theme/use-app-theme";
import * as Haptics from "expo-haptics";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Text, View } from "react-native";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Sortable from "react-native-sortables";
import { BOOKSHELF_KINDS } from "./bookshelf-kinds";
import { BookshelfListItem, BookshelfRowFrame, RowNameInput } from "./bookshelf-list-item";
import { getShelfNameError } from "./bookshelf-settings-model";
import type {
  BookshelfSettingsItem,
  BookshelvesSettingsController,
  NewBookshelf,
} from "./bookshelf-settings-types";
import { RemovedBookshelves } from "./removed-bookshelves";
import { useShelfOrder } from "./use-shelf-order";

const Section = ({ title, children }: { title: string; children: ReactNode }) => {
  const themeColors = useThemeColors();
  return (
    <View style={{ gap: 7 }}>
      <Text
        accessibilityRole="header"
        style={{ color: themeColors.textMuted, fontSize: 14, fontWeight: "600", paddingLeft: 14 }}
      >
        {title}
      </Text>
      <View
        style={{
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          overflow: "hidden",
        }}
      >
        {children}
      </View>
    </View>
  );
};

/** Home's shelves as one list in Home's order, with the shelves that aren't on Home below it. */
export const BookshelvesSettingsView = ({
  controller,
}: {
  controller: BookshelvesSettingsController;
}) => {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<NewBookshelf["kind"] | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [listWidth, setListWidth] = useState(0);
  const { orderedShelves, handleDragEnd } = useShelfOrder(controller, { sortsVisibleOnly: true });
  const shelvesOnHome = orderedShelves.filter((shelf) => shelf.isVisible);
  const otherShelves = orderedShelves.filter((shelf) => !shelf.isVisible);

  const removedPlaylists = controller.suppressedShelves.filter((shelf) => !shelf.isMissing);

  const renamedShelf = renaming && controller.shelves.find((shelf) => shelf.id === renaming.id);
  const renameError =
    renaming && renaming.name.trim() !== renamedShelf?.title
      ? getShelfNameError(renaming.name, controller, renaming.id)
      : null;
  // Not while adding, when the new shelf itself comes to have the name.
  const newNameError = newKind && !isAdding ? getShelfNameError(newName, controller) : null;

  // The playlists to pick from and their names may have changed on the server.
  const refreshPlaylists = useEffectEvent(() => {
    if (controller.canCreatePlaylist) void controller.refreshPlaylists();
  });
  useEffect(() => refreshPlaylists(), []);

  // Also saves a name that is still being typed when another shelf's Rename is picked.
  const saveRename = () => {
    if (renaming && !renameError) controller.renameShelf(renaming.id, renaming.name);
    setRenaming(null);
  };

  const startNewShelf = (kind: NewBookshelf["kind"]) => {
    saveRename();
    setNewName("");
    setNewKind(kind);
  };

  const addRemovedPlaylist = (shelfId: string) => {
    saveRename();
    setNewKind(null);
    controller.addRemovedPlaylist(shelfId);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const addShelf = async (kind: NewBookshelf["kind"]) => {
    const name = newName.trim();
    if (name && !isAdding) {
      setIsAdding(true);
      const shelfId = await controller.addShelf({ name, kind });
      setIsAdding(false);
      if (shelfId) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setNewKind(null);
  };

  const renderShelf = (shelf: BookshelfSettingsItem, index: number) => (
    <BookshelfListItem
      key={shelf.id}
      shelf={shelf}
      controller={controller}
      isFirst={index === 0 && !(shelf.isVisible && newKind)}
      draftName={renaming?.id === shelf.id ? renaming.name : null}
      draftError={renaming?.id === shelf.id ? renameError : null}
      onStartRename={() => {
        saveRename();
        setRenaming({ id: shelf.id, name: shelf.title });
      }}
      onChangeDraftName={(name) => setRenaming({ id: shelf.id, name })}
      onEndRename={() => {
        // A name that can't be used stays, with the reason, until it is changed or cancelled.
        if (renaming?.id === shelf.id && !renameError) saveRename();
      }}
      onCancelRename={() => setRenaming(null)}
      width={listWidth || undefined}
    />
  );

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" title="New Shelf" hidden={!controller.scopeKey}>
          <Stack.Toolbar.MenuAction icon="iphone" onPress={() => startNewShelf("custom")}>
            Device-only Shelf
          </Stack.Toolbar.MenuAction>
          {removedPlaylists.length > 0 && controller.canCreatePlaylist ? (
            <Stack.Toolbar.Menu icon="music.note.list" title="Playlist Shelf">
              <Stack.Toolbar.Menu inline title="Already on Your Server">
                {removedPlaylists.map((playlist) => {
                  const isNameTaken = controller.shelves.some((shelf) =>
                    isSameShelfName(shelf.title, playlist.title),
                  );
                  return (
                    <Stack.Toolbar.MenuAction
                      key={playlist.id}
                      disabled={isNameTaken}
                      subtitle={
                        isNameTaken
                          ? `${playlist.itemLabel} · Name already in use`
                          : playlist.itemLabel
                      }
                      onPress={() => addRemovedPlaylist(playlist.id)}
                    >
                      {playlist.title}
                    </Stack.Toolbar.MenuAction>
                  );
                })}
              </Stack.Toolbar.Menu>
              <Stack.Toolbar.MenuAction icon="plus" onPress={() => startNewShelf("playlist")}>
                New Playlist
              </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
          ) : (
            <Stack.Toolbar.MenuAction
              icon="music.note.list"
              disabled={!controller.canCreatePlaylist}
              subtitle={controller.canCreatePlaylist ? "Makes a new playlist" : "Needs your server"}
              onPress={() => startNewShelf("playlist")}
            >
              Playlist Shelf
            </Stack.Toolbar.MenuAction>
          )}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Animated.ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: themeColors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        // Without this, scrolling for the keyboard stops at 0, which is under the header.
        scrollToOverflowEnabled
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        // Ends any naming, which saves it, also with a hardware keyboard.
        onScrollBeginDrag={Keyboard.dismiss}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 12,
          paddingBottom: insets.bottom + 24,
          gap: 22,
        }}
      >
        {!controller.scopeKey ? (
          <Text style={{ color: themeColors.textMuted, fontSize: 15, paddingHorizontal: 4 }}>
            Select a library to manage bookshelf settings.
          </Text>
        ) : (
          <Section title="On Home">
            <View onLayout={(event) => setListWidth(Math.round(event.nativeEvent.layout.width))}>
              {newKind ? (
                <BookshelfRowFrame
                  kind={BOOKSHELF_KINDS[newKind]}
                  isOnHome
                  isFirst
                  error={newNameError}
                >
                  {isAdding ? (
                    <>
                      <Text style={{ flex: 1, color: themeColors.textMuted, fontSize: 16 }}>
                        {newName}
                      </Text>
                      <ActivityIndicator
                        color={themeColors.textMuted}
                        style={{ marginRight: 14 }}
                      />
                    </>
                  ) : (
                    <RowNameInput
                      label="New shelf name"
                      name={newName}
                      hasError={newNameError !== null}
                      onChangeName={setNewName}
                      onEnd={() => {
                        if (!newNameError) void addShelf(newKind);
                      }}
                      onCancel={() => setNewKind(null)}
                    />
                  )}
                </BookshelfRowFrame>
              ) : null}
              {shelvesOnHome.length === 0 && !newKind ? (
                <Text style={{ color: themeColors.textMuted, fontSize: 16, padding: 16 }}>
                  No shelves on Home.
                </Text>
              ) : null}
              <Sortable.Flex
                customHandle
                width="fill"
                flexDirection="column"
                flexWrap="nowrap"
                scrollableRef={scrollRef}
                // The list runs under the header and the tab bar, so scrolling starts and stops clear of them.
                autoScrollActivationOffset={[headerHeight + 80, 220]}
                autoScrollMaxOverscroll={[headerHeight + 36, 170]}
                // It slows down near the end and stops at a pixel a frame, which is too early at the default.
                autoScrollMaxVelocity={2500}
                rowGap={0}
                activeItemScale={1}
                inactiveItemOpacity={1}
                onDragEnd={handleDragEnd}
              >
                {shelvesOnHome.map(renderShelf)}
              </Sortable.Flex>
            </View>
          </Section>
        )}

        {otherShelves.length > 0 ? (
          <Section title="Not on Home">{otherShelves.map(renderShelf)}</Section>
        ) : null}

        <RemovedBookshelves controller={controller} />
      </Animated.ScrollView>
    </>
  );
};
