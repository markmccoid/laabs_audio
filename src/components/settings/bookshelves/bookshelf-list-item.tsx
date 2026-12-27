import { ensureReadableTint } from "@/auth/session-color";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useDangerColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { Keyboard, Pressable, Text, TextInput, View } from "react-native";
import Sortable from "react-native-sortables";
import { BOOKSHELF_KINDS, type BookshelfKind } from "./bookshelf-kinds";
import { BookshelfRowMenu } from "./bookshelf-row-menu";
import type {
  BookshelfSettingsItem,
  BookshelfSyncStatus,
  BookshelvesSettingsController,
} from "./bookshelf-settings-types";

const ROW_HEIGHT = 52;

const SYNC_SYMBOLS = {
  warning: "exclamationmark.triangle.fill",
  error: "exclamationmark.circle.fill",
  pending: "clock.fill",
} as const;

/** What each built-in shelf holds. The other types use their type's symbol. */
const BUILT_IN_SYMBOLS: Record<string, SymbolViewProps["name"]> = {
  continueListening: "headphones",
  recentlyAdded: "sparkles",
  recentEpisodes: "clock",
  discover: "binoculars.fill",
  downloaded: "arrow.down.circle.fill",
  imported: "square.and.arrow.down.fill",
  podcasts: "antenna.radiowaves.left.and.right",
};

const useKindTint = (kind: BookshelfKind) => {
  const { surface } = useThemeColors();
  return ensureReadableTint(kind.color, useIsDarkTheme() ? "dark" : "light", surface, 4.5);
};

type RowFrameProps = {
  kind: BookshelfKind;
  symbol?: SymbolViewProps["name"];
  isOnHome: boolean;
  isFirst: boolean;
  /** Under the row's content, which makes the row taller. */
  error?: string | null;
  width?: number;
  children: ReactNode;
};

/**
 * The band down the left edge is the shelf's type. Rows touch, so neighbors of one type make one
 * longer band.
 */
export const BookshelfRowFrame = ({
  kind,
  symbol = kind.symbol,
  isOnHome,
  isFirst,
  error,
  width,
  children,
}: RowFrameProps) => {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  const tint = useKindTint(kind);
  return (
    <View
      style={{
        width: width ?? "100%",
        flexDirection: "row",
        backgroundColor: themeColors.surface,
      }}
    >
      <View
        style={{
          width: 46,
          alignItems: "center",
          backgroundColor: isOnHome ? kind.color : `${kind.color}2E`,
        }}
      >
        <View style={{ height: ROW_HEIGHT, justifyContent: "center" }}>
          <SymbolView name={symbol} tintColor={isOnHome ? kind.ink : tint} size={21} />
        </View>
      </View>
      <View
        style={{
          flex: 1,
          paddingLeft: 12,
          borderTopWidth: isFirst ? 0 : 0.5,
          borderTopColor: themeColors.border,
        }}
      >
        <View
          style={{
            height: isFirst ? ROW_HEIGHT : ROW_HEIGHT - 0.5,
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          {children}
        </View>
        {error ? (
          <Text
            accessibilityRole="alert"
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            style={{ color: dangerColor, fontSize: 13, paddingRight: 14, paddingBottom: 10 }}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

type RowTitleProps = {
  title: string;
  kind: BookshelfKind;
  /** Shown instead of `detail`. */
  syncStatus: BookshelfSyncStatus | null;
  /** Like "12 books". */
  detail: string;
  /** After the detail. */
  children?: ReactNode;
};

/** A shelf's name, with its type and a detail under it. */
export const BookshelfRowTitle = ({
  title,
  kind,
  syncStatus,
  detail,
  children,
}: RowTitleProps) => {
  const themeColors = useThemeColors();
  const tint = useKindTint(kind);
  return (
    <>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color: themeColors.text, fontSize: 16, fontWeight: "600" }}
      >
        {title}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{ color: tint, fontSize: 13, fontWeight: "600" }}
        >
          {kind.label}
        </Text>
        {syncStatus ? (
          <SymbolView
            name={SYNC_SYMBOLS[syncStatus.tone]}
            tintColor={themeColors.textMuted}
            size={12}
          />
        ) : null}
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{ flexShrink: 1, color: themeColors.textMuted, fontSize: 13 }}
        >
          {syncStatus?.label ?? detail}
        </Text>
        {children}
      </View>
    </>
  );
};

type RowNameInputProps = {
  name: string;
  label: string;
  /** The name can't be used, so the button gives up on it instead of saving it. */
  hasError: boolean;
  onChangeName: (name: string) => void;
  onEnd: () => void;
  onCancel: () => void;
};

/** Replaces a row's title and controls while it is being named, so the row can't move meanwhile. */
export const RowNameInput = ({
  name,
  label,
  hasError,
  onChangeName,
  onEnd,
  onCancel,
}: RowNameInputProps) => {
  const themeColors = useThemeColors();
  return (
    <>
      <TextInput
        accessibilityLabel={label}
        autoFocus
        selectTextOnFocus
        // Autocorrect turns names like "Sci Fi" into something else.
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="done"
        clearButtonMode="while-editing"
        placeholder="Shelf name"
        placeholderTextColor={themeColors.textMuted}
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        value={name}
        onChangeText={onChangeName}
        onEndEditing={onEnd}
        style={{
          flex: 1,
          height: "100%",
          color: themeColors.text,
          fontSize: 16,
          fontWeight: "600",
        }}
      />
      {hasError ? (
        <Pressable
          accessibilityRole="button"
          onPress={onCancel}
          style={{ height: "100%", justifyContent: "center", paddingHorizontal: 14 }}
        >
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            style={{ color: themeColors.accent, fontSize: 16, fontWeight: "600" }}
          >
            Cancel
          </Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          // Ends the editing, which saves the name.
          onPress={Keyboard.dismiss}
          style={{ width: 50, height: "100%", alignItems: "center", justifyContent: "center" }}
        >
          <SymbolView name="checkmark.circle.fill" tintColor={themeColors.accent} size={24} />
        </Pressable>
      )}
    </>
  );
};

type BookshelfListItemProps = {
  shelf: BookshelfSettingsItem;
  controller: BookshelvesSettingsController;
  isFirst: boolean;
  /** The name being typed, or null when the shelf isn't being renamed. */
  draftName: string | null;
  draftError: string | null;
  onStartRename: () => void;
  onChangeDraftName: (name: string) => void;
  onEndRename: () => void;
  onCancelRename: () => void;
  width?: number;
};

/**
 * One shelf. Tapping it opens its settings as a menu. A shelf on Home can be dragged and taken
 * off; one that isn't can be put on.
 */
export const BookshelfListItem = ({
  shelf,
  controller,
  isFirst,
  draftName,
  draftError,
  onStartRename,
  onChangeDraftName,
  onEndRename,
  onCancelRename,
  width,
}: BookshelfListItemProps) => {
  const themeColors = useThemeColors();
  const kind = BOOKSHELF_KINDS[shelf.kindTone];
  const isOnHome = shelf.isVisible;

  return (
    <BookshelfRowFrame
      kind={kind}
      symbol={BUILT_IN_SYMBOLS[shelf.id]}
      isOnHome={isOnHome}
      isFirst={isFirst}
      error={draftError}
      width={width}
    >
      {draftName !== null ? (
        <RowNameInput
          label="Shelf name"
          name={draftName}
          hasError={draftError !== null}
          onChangeName={onChangeDraftName}
          onEnd={onEndRename}
          onCancel={onCancelRename}
        />
      ) : (
        <>
          <BookshelfRowMenu shelf={shelf} controller={controller} onRename={onStartRename}>
            <View
              accessible
              accessibilityRole="button"
              accessibilityLabel={`${shelf.title}, ${kind.label}, ${shelf.homeItemCount} items`}
              accessibilityHint="Opens this shelf's settings"
              style={{ height: ROW_HEIGHT - 1, justifyContent: "center" }}
            >
              <BookshelfRowTitle
                title={shelf.title}
                kind={kind}
                syncStatus={shelf.syncStatus}
                detail={`${shelf.homeItemCount} items`}
              >
                <SymbolView
                  name="chevron.up.chevron.down"
                  tintColor={themeColors.textMuted}
                  size={10}
                />
              </BookshelfRowTitle>
            </View>
          </BookshelfRowMenu>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isOnHome ? `Take ${shelf.title} off Home` : `Put ${shelf.title} on Home`
            }
            onPress={() => controller.toggleVisibility(shelf.id, !isOnHome)}
            style={{ width: 46, height: "100%", alignItems: "center", justifyContent: "center" }}
          >
            <SymbolView
              name={isOnHome ? "minus.circle" : "plus.circle.fill"}
              tintColor={isOnHome ? themeColors.textMuted : themeColors.accent}
              size={22}
            />
          </Pressable>
          {isOnHome ? (
            <Sortable.Handle>
              <View
                style={{
                  width: 40,
                  height: ROW_HEIGHT - 1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <SymbolView name="line.3.horizontal" tintColor={themeColors.textMuted} size={18} />
              </View>
            </Sortable.Handle>
          ) : (
            // Keeps the plus under the minuses, so the button stays put when a shelf changes lists.
            <View style={{ width: 40 }} />
          )}
        </>
      )}
    </BookshelfRowFrame>
  );
};
