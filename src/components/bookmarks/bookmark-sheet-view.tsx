import { useSheetBackgroundColor } from "@/components/bookComponents/book-detail-sheet-theme";
import {
  ZOOM_SPANS_SECONDS,
  type BookmarkSheetKind,
  type BookmarkSheetLifecycle,
  type TrimWindow,
} from "@/bookmarks/bookmark-sheet-model";
import { formatBookmarkDraftDuration, formatBookmarkDraftTime } from "@/bookmarks/bookmark-draft";
import { useDangerColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BookmarkTape, type TapeEdge } from "./bookmark-tape";
import { resolveClipMarkerColors } from "./clip-marker-colors";

/**
 * The two-detent Bookmark Sheet (ADR 0047 as revised by the plan review).
 *
 * Medium detent — everything a quick bookmark needs: title (pre-filled), Point/Clip,
 * the Tape and its transport, zoom. One tap on Save.
 * Large detent (drag up) — Local Note, and for clips, Share.
 *
 * Presentational only: the controller owns drafts, saving, previews and export.
 */

export type BookmarkSheetExportModel = {
  canExportAudio: boolean;
  canExportTranscript: boolean;
  isExportingAudio: boolean;
  isExportingTranscript: boolean;
  audioUnavailableReason: string | null;
  transcriptUnavailableReason: string | null;
  /** Shown when exporting will save the bookmark first. */
  willSaveFirst: boolean;
};

export type BookmarkSheetViewModel = {
  lifecycle: BookmarkSheetLifecycle;
  /** Set when there is nothing to edit (no book loaded, or the record is gone). */
  unavailableMessage: string | null;
  isSaving: boolean;
  kind: BookmarkSheetKind;
  title: string;
  titleIsSuggested: boolean;
  note: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  window: TrimWindow;
  rangeVersion: number;
  playheadSeconds: number | null;
  chapterStartsSeconds: readonly number[];
  chapterLabel: string | null;
  preview: {
    available: boolean;
    reason: string | null;
    isPlaying: boolean;
    isLoading: boolean;
  };
  export: BookmarkSheetExportModel | null;
};

export type BookmarkSheetViewActions = {
  onCancel: () => void;
  onDone: () => void;
  onRevert: () => void;
  onSave: () => void;
  onTitleChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onKindChange: (kind: BookmarkSheetKind) => void;
  onWindowChange: (window: TrimWindow) => void;
  onDragStart: (edge: TapeEdge) => void;
  onDragChange: (edge: TapeEdge, startSeconds: number, endSeconds: number) => void;
  onDragEnd: (edge: TapeEdge, startSeconds: number, endSeconds: number) => void;
  /** A pinch took over a handle drag: drop the live range without committing. */
  onDragCancel: () => void;
  onTapSeconds: (seconds: number) => void;
  onPlayToggle: () => void;
  onMarkIn: () => void;
  onMarkOut: () => void;
  onNudge: (edge: TapeEdge, deltaSeconds: number) => void;
  /** An edge was picked for fine adjustment: bring it into view. */
  onNudgeEdgeSelect: (edge: TapeEdge) => void;
  onZoom: (spanSeconds: number | "fit") => void;
  onReset: () => void;
  onPlayheadMove: (seconds: number) => void;
  onPlayTail: () => void;
  onExportAudio: () => void;
  onExportTranscript: () => void;
};

/** How much larger the playhead readout grows while the playhead dot is held. */
const PLAYHEAD_READOUT_ENGAGED_SCALE = 0.45;

const zoomLabel = (span: number) => (span < 60 ? `${span}s` : `${span / 60}m`);

export const BookmarkSheetView = ({
  model,
  actions,
}: {
  model: BookmarkSheetViewModel;
  actions: BookmarkSheetViewActions;
}) => {
  const themeColors = useThemeColors();
  const sheetBackground = useSheetBackgroundColor();
  const insets = useSafeAreaInsets();
  const isDark = useIsDarkTheme();
  const dangerColor = useDangerColor();
  const markerColors = resolveClipMarkerColors(isDark);
  const playheadColor = markerColors.playhead;
  // On dark, a lighter track around a darker selected tab reads backwards: fill the tab instead.
  const modeSwitchColors = isDark
    ? {
        track: themeColors.surface,
        selected: themeColors.accent,
        selectedText: themeColors.accentForeground,
        selectedIcon: themeColors.accentForeground,
      }
    : {
        track: themeColors.border,
        selected: themeColors.surface,
        selectedText: themeColors.text,
        selectedIcon: themeColors.accent,
      };
  const [nudgeEdge, setNudgeEdge] = useState<TapeEdge | null>(null);
  /** Live position while the playhead dot is being dragged. */
  const [draggedPlayheadSeconds, setDraggedPlayheadSeconds] = useState<number | null>(null);
  const shownPlayheadSeconds = draggedPlayheadSeconds ?? model.playheadSeconds;
  /** Driven by the Tape on the UI thread: springs to 1 while the playhead dot is held. */
  const playheadEngaged = useSharedValue(0);
  const playheadReadoutStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + playheadEngaged.get() * PLAYHEAD_READOUT_ENGAGED_SCALE }],
  }));
  const playheadHaloStyle = useAnimatedStyle(() => ({ opacity: playheadEngaged.get() * 0.16 }));
  const isClip = model.kind === "clip";
  const isBusy = model.lifecycle === "busy";
  const lengthSeconds = isClip ? model.endSeconds - model.startSeconds : 0;
  const headerTitle =
    model.lifecycle === "new"
      ? isClip
        ? "New Clip"
        : "New Bookmark"
      : isClip
        ? "Clip"
        : "Bookmark";
  const canSave = Boolean(model.title.trim()) && !isBusy && model.lifecycle !== "clean";
  const activeNudgeEdge: TapeEdge | null = !nudgeEdge
    ? null
    : isClip
      ? nudgeEdge === "pin"
        ? "start"
        : nudgeEdge
      : "pin";

  const headerButton = (
    label: string,
    onPress: () => void,
    options?: { primary?: boolean; disabled?: boolean; accessibilityLabel?: string },
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={options?.accessibilityLabel ?? label}
      onPress={onPress}
      disabled={options?.disabled}
      hitSlop={8}
      style={({ pressed }) => ({
        minWidth: 72,
        borderRadius: 18,
        borderCurve: "continuous",
        paddingHorizontal: 14,
        paddingVertical: 8,
        alignItems: "center",
        backgroundColor: options?.primary ? themeColors.accent : "transparent",
        opacity: options?.disabled ? 0.4 : pressed ? 0.75 : 1,
      })}
    >
      <Text
        style={{
          color: options?.primary ? themeColors.accentForeground : themeColors.accent,
          fontSize: 15,
          fontWeight: options?.primary ? "700" : "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  const renderHeader = () => {
    const left =
      model.lifecycle === "dirty"
        ? headerButton("Revert", actions.onRevert, { accessibilityLabel: "Revert unsaved changes" })
        : model.lifecycle === "clean"
          ? headerButton("Done", actions.onDone)
          : headerButton("Cancel", actions.onCancel, { disabled: isBusy });
    const right =
      model.lifecycle === "clean" ? (
        <View style={{ minWidth: 72 }} />
      ) : (
        headerButton(model.isSaving ? "Saving…" : "Save", actions.onSave, {
          primary: true,
          disabled: !canSave,
          accessibilityLabel: isClip ? "Save clip" : "Save bookmark",
        })
      );
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {left}
        <Text
          numberOfLines={1}
          style={{ flex: 1, textAlign: "center", color: themeColors.text, fontSize: 17, fontWeight: "700" }}
        >
          {headerTitle}
        </Text>
        {right}
      </View>
    );
  };

  const renderTitle = () => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: model.title.trim() ? themeColors.border : dangerColor,
        backgroundColor: themeColors.surface,
        paddingHorizontal: 12,
      }}
    >
      <TextInput
        value={model.title}
        onChangeText={actions.onTitleChange}
        editable={!isBusy}
        accessibilityLabel="Bookmark title"
        accessibilityHint={model.titleIsSuggested ? "Suggested title. Type to replace it." : undefined}
        placeholder="Title"
        placeholderTextColor={themeColors.textMuted}
        selectionColor={themeColors.accent}
        selectTextOnFocus={model.titleIsSuggested}
        returnKeyType="done"
        style={{ flex: 1, color: themeColors.text, fontSize: 15, paddingVertical: 11 }}
      />
      {model.titleIsSuggested ? (
        <Text style={{ color: themeColors.accent, fontSize: 11, fontWeight: "700" }}>✦ AUTO</Text>
      ) : null}
    </View>
  );

  const renderModeSwitch = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          borderRadius: 10,
          borderCurve: "continuous",
          backgroundColor: modeSwitchColors.track,
          padding: 2,
        }}
      >
        {(["point", "clip"] as const).map((option) => {
          const selected = model.kind === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={option === "point" ? "Point bookmark" : "Clip"}
              disabled={isBusy}
              onPress={() => actions.onKindChange(option)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 14,
                paddingVertical: 6,
                borderRadius: 8,
                borderCurve: "continuous",
                backgroundColor: selected ? modeSwitchColors.selected : "transparent",
              }}
            >
              <SymbolView
                name={option === "point" ? "bookmark.fill" : "scissors"}
                size={13}
                tintColor={selected ? modeSwitchColors.selectedIcon : themeColors.textMuted}
              />
              <Text
                style={{
                  color: selected ? modeSwitchColors.selectedText : themeColors.textMuted,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                {option === "point" ? "Point" : "Clip"}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text numberOfLines={1} style={{ flex: 1, textAlign: "right", color: themeColors.textMuted, fontSize: 12 }}>
        {model.chapterLabel ?? ""}
      </Text>
    </View>
  );

  const readout = (edge: TapeEdge, label: string, seconds: number, color: string, align: "left" | "right") => {
    const selected = activeNudgeEdge === edge;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} ${formatBookmarkDraftTime(seconds)}. Tap for fine adjustment.`}
        accessibilityState={{ selected }}
        onPress={() => {
          setNudgeEdge(selected ? null : edge);
          if (!selected) actions.onNudgeEdgeSelect(edge);
        }}
        disabled={isBusy}
        style={{
          flex: 1,
          alignItems: align === "left" ? "flex-start" : "flex-end",
          borderRadius: 10,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: selected ? themeColors.border : "transparent",
          paddingHorizontal: 7,
          paddingVertical: 3,
          backgroundColor: selected ? themeColors.surface : "transparent",
        }}
      >
        <Text style={{ color, fontSize: 10, fontWeight: "800", letterSpacing: 0.6 }}>{label}</Text>
        <Text
          style={{ color: themeColors.text, fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] }}
        >
          {formatBookmarkDraftTime(seconds)}
        </Text>
      </Pressable>
    );
  };

  /**
   * The live playhead readout, kept up here between the edges, away from the finger on the Tape.
   * While the playhead dot is held it springs larger over a soft halo, so the grab reads at a glance.
   */
  const renderPlayheadReadout = () =>
    shownPlayheadSeconds !== null ? (
      <Animated.View
        accessible
        accessibilityLabel={`Playhead at ${formatBookmarkDraftTime(shownPlayheadSeconds)}`}
        style={[{ alignItems: "center", paddingHorizontal: 10, paddingVertical: 2 }, playheadReadoutStyle]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              top: 0,
              bottom: 0,
              left: 0,
              right: 0,
              borderRadius: 10,
              borderCurve: "continuous",
              backgroundColor: playheadColor,
            },
            playheadHaloStyle,
          ]}
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: playheadColor }} />
          <Text style={{ color: playheadColor, fontSize: 10, fontWeight: "800", letterSpacing: 0.6 }}>
            {model.preview.isPlaying ? "PLAYING" : "PLAYHEAD"}
          </Text>
        </View>
        <Text style={{ color: playheadColor, fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
          {formatBookmarkDraftTime(shownPlayheadSeconds)}
        </Text>
      </Animated.View>
    ) : null;

  const renderReadouts = () => (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {isClip ? (
          <>
            {readout("start", "START", model.startSeconds, themeColors.accent, "left")}
            {renderPlayheadReadout()}
            {readout("end", "END", model.endSeconds, markerColors.end, "right")}
          </>
        ) : (
          <>
            {readout("pin", "AT", model.startSeconds, themeColors.accent, "left")}
            {renderPlayheadReadout()}
            <View style={{ flex: 1 }} />
          </>
        )}
      </View>
      {activeNudgeEdge ? (
        <View style={{ flexDirection: "row", justifyContent: "center", gap: 8 }}>
          {[-10, -1, 1, 10].map((delta) => (
            <Pressable
              key={delta}
              accessibilityRole="button"
              accessibilityLabel={`Move ${activeNudgeEdge === "end" ? "end" : activeNudgeEdge === "start" ? "start" : "bookmark"} ${Math.abs(delta)} seconds ${delta < 0 ? "earlier" : "later"}`}
              onPress={() => actions.onNudge(activeNudgeEdge, delta)}
              style={({ pressed }) => ({
                minWidth: 58,
                alignItems: "center",
                borderRadius: 16,
                borderCurve: "continuous",
                borderWidth: 1,
                borderColor: themeColors.border,
                backgroundColor: themeColors.surface,
                paddingVertical: 6,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text style={{ color: themeColors.text, fontSize: 13, fontWeight: "700" }}>
                {delta < 0 ? `−${Math.abs(delta)}s` : `+${delta}s`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  const transportButton = (
    label: string,
    symbol: SymbolViewProps["name"],
    onPress: () => void,
    options: { disabled?: boolean; accessibilityLabel: string; tint?: string },
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={options.accessibilityLabel}
      onPress={onPress}
      disabled={options.disabled}
      style={({ pressed }) => ({
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        paddingVertical: 8,
        borderRadius: 12,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
        opacity: options.disabled ? 0.4 : pressed ? 0.75 : 1,
      })}
    >
      <SymbolView name={symbol} size={15} tintColor={options.tint ?? themeColors.text} />
      <Text style={{ color: themeColors.text, fontSize: 11, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );

  const renderTransport = () => {
    const previewDisabled = !model.preview.available || isBusy;
    return (
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {transportButton(isClip ? "Set Start" : "Pin Here", isClip ? "arrow.right.to.line" : "mappin.and.ellipse", actions.onMarkIn, {
            disabled: previewDisabled,
            accessibilityLabel: isClip ? "Set clip start at the playhead" : "Move bookmark to the playhead",
            tint: themeColors.accent,
          })}
          {transportButton("Reset", "backward.end.fill", actions.onReset, {
            disabled: previewDisabled,
            accessibilityLabel: isClip ? "Back to the clip start" : "Back to the bookmark",
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              model.preview.isPlaying ? "Pause preview" : isClip ? "Play clip" : "Play from playhead"
            }
            onPress={actions.onPlayToggle}
            disabled={previewDisabled}
            style={({ pressed }) => ({
              width: 56,
              height: 56,
              borderRadius: 28,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: themeColors.accent,
              opacity: previewDisabled ? 0.4 : pressed ? 0.8 : 1,
            })}
          >
            {model.preview.isLoading ? (
              <ActivityIndicator color={themeColors.accentForeground} />
            ) : (
              <SymbolView
                name={model.preview.isPlaying ? "pause.fill" : "play.fill"}
                size={22}
                tintColor={themeColors.accentForeground}
              />
            )}
          </Pressable>
          {isClip
            ? transportButton("Last 5s", "gobackward.5", actions.onPlayTail, {
                disabled: previewDisabled,
                accessibilityLabel: "Play the last five seconds of the clip",
              })
            : null}
          {transportButton(isClip ? "Set End" : "Make Clip", isClip ? "arrow.left.to.line" : "scissors", actions.onMarkOut, {
            disabled: isClip ? previewDisabled : isBusy,
            accessibilityLabel: isClip
              ? "Set clip end at the playhead"
              : "Turn this bookmark into a clip ending at the playhead",
            tint: markerColors.end,
          })}
        </View>
        {model.preview.reason ? (
          <Text style={{ color: themeColors.textMuted, fontSize: 12, textAlign: "center" }}>
            {model.preview.reason}
          </Text>
        ) : null}
      </View>
    );
  };

  const renderZoom = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {ZOOM_SPANS_SECONDS.filter((span) => span <= Math.max(15, model.durationSeconds)).map((span) => {
        const selected = Math.abs(model.window.spanSeconds - span) < 0.5;
        return (
          <Pressable
            key={span}
            accessibilityRole="button"
            accessibilityLabel={`Zoom to ${zoomLabel(span)}`}
            accessibilityState={{ selected }}
            onPress={() => actions.onZoom(span)}
            style={{
              flex: 1,
              alignItems: "center",
              paddingVertical: 5,
              borderRadius: 8,
              borderCurve: "continuous",
              backgroundColor: selected ? themeColors.text : themeColors.surface,
              borderWidth: 1,
              borderColor: selected ? themeColors.text : themeColors.border,
            }}
          >
            <Text
              style={{
                color: selected ? themeColors.bg : themeColors.textMuted,
                fontSize: 12,
                fontWeight: "700",
              }}
            >
              {zoomLabel(span)}
            </Text>
          </Pressable>
        );
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isClip ? "Fit the clip" : "Center on the bookmark"}
        onPress={() => actions.onZoom("fit")}
        style={{
          flex: 1,
          alignItems: "center",
          paddingVertical: 5,
          borderRadius: 8,
          borderCurve: "continuous",
          backgroundColor: themeColors.surface,
          borderWidth: 1,
          borderColor: themeColors.accent,
        }}
      >
        <Text style={{ color: themeColors.accent, fontSize: 12, fontWeight: "700" }}>Fit</Text>
      </Pressable>
    </View>
  );

  const card = (children: React.ReactNode) => (
    <View
      style={{
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: themeColors.border,
        backgroundColor: themeColors.surface,
        padding: 12,
        gap: 10,
      }}
    >
      {children}
    </View>
  );

  const exportButton = (
    label: string,
    symbol: SymbolViewProps["name"],
    onPress: () => void,
    enabled: boolean,
    busy: boolean,
    reason: string | null,
  ) => (
    <View style={{ flex: 1, gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={reason ?? undefined}
        onPress={onPress}
        disabled={!enabled}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          paddingVertical: 12,
          borderRadius: 12,
          borderCurve: "continuous",
          backgroundColor: enabled ? themeColors.accent : themeColors.bg,
          borderWidth: 1,
          borderColor: enabled ? themeColors.accent : themeColors.border,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        {busy ? (
          <ActivityIndicator size="small" color={themeColors.accentForeground} />
        ) : (
          <SymbolView
            name={symbol}
            size={15}
            tintColor={enabled ? themeColors.accentForeground : themeColors.textMuted}
          />
        )}
        <Text
          style={{
            color: enabled ? themeColors.accentForeground : themeColors.textMuted,
            fontSize: 14,
            fontWeight: "700",
          }}
        >
          {label}
        </Text>
      </Pressable>
      {reason ? (
        <Text style={{ color: themeColors.textMuted, fontSize: 11, textAlign: "center" }}>{reason}</Text>
      ) : null}
    </View>
  );

  if (model.unavailableMessage) {
    return (
      <View style={{ flex: 1, padding: 16, gap: 16, backgroundColor: sheetBackground }}>
        {renderHeader()}
        <Text style={{ color: themeColors.textMuted, fontSize: 14 }}>{model.unavailableMessage}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: sheetBackground }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      // The note sits at the bottom of a tall sheet: inset the scroll content by the
      // keyboard so the focused field scrolls into view instead of hiding behind it.
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        gap: 12,
        paddingHorizontal: 16,
        paddingTop: 18,
        paddingBottom: Math.max(24, insets.bottom + 16),
      }}
    >
      {renderHeader()}
      {renderTitle()}
      {renderModeSwitch()}
      {renderReadouts()}
      <BookmarkTape
        rangeVersion={model.rangeVersion}
        kind={model.kind}
        startSeconds={model.startSeconds}
        endSeconds={model.endSeconds}
        durationSeconds={model.durationSeconds}
        window={model.window}
        playheadSeconds={model.playheadSeconds}
        playheadEngaged={playheadEngaged}
        clipLengthLabel={isClip ? formatBookmarkDraftDuration(lengthSeconds) : undefined}
        chapterStartsSeconds={model.chapterStartsSeconds}
        disabled={isBusy}
        colors={{
          text: themeColors.text,
          textMuted: themeColors.textMuted,
          border: themeColors.border,
          surface: themeColors.surface,
          bg: themeColors.bg,
          accent: themeColors.accent,
          accentForeground: themeColors.accentForeground,
          outHandle: markerColors.end,
          onOutHandle: markerColors.onEnd,
          playhead: playheadColor,
        }}
        onWindowChange={actions.onWindowChange}
        onDragStart={(edge) => {
          setNudgeEdge(null);
          actions.onDragStart(edge);
        }}
        onDragChange={actions.onDragChange}
        onDragEnd={actions.onDragEnd}
        onDragCancel={actions.onDragCancel}
        onPlayheadCancel={() => setDraggedPlayheadSeconds(null)}
        onTapSeconds={actions.onTapSeconds}
        onPlayheadDrag={setDraggedPlayheadSeconds}
        onPlayheadMove={(seconds) => {
          setDraggedPlayheadSeconds(null);
          actions.onPlayheadMove(seconds);
        }}
      />
      {renderTransport()}
      {renderZoom()}

      <Text
        style={{
          color: themeColors.textMuted,
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 0.6,
          marginTop: 6,
        }}
      >
        MORE
      </Text>
      {card(
        <TextInput
          value={model.note}
          onChangeText={actions.onNoteChange}
          editable={!isBusy}
          accessibilityLabel="Local note"
          placeholder="Add a note (kept on this device)"
          placeholderTextColor={themeColors.textMuted}
          selectionColor={themeColors.accent}
          multiline
          textAlignVertical="top"
          style={{ minHeight: 72, color: themeColors.text, fontSize: 14 }}
        />,
      )}
      {isClip && model.export
        ? card(
            <View style={{ gap: 8 }}>
              <Text style={{ color: themeColors.text, fontSize: 14, fontWeight: "600" }}>Share this clip</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {exportButton(
                  "Share Audio",
                  "waveform",
                  actions.onExportAudio,
                  model.export.canExportAudio,
                  model.export.isExportingAudio,
                  model.export.audioUnavailableReason,
                )}
                {exportButton(
                  "Share Text",
                  "doc.text",
                  actions.onExportTranscript,
                  model.export.canExportTranscript,
                  model.export.isExportingTranscript,
                  model.export.transcriptUnavailableReason,
                )}
              </View>
              {model.export.willSaveFirst ? (
                <Text style={{ color: themeColors.textMuted, fontSize: 12 }}>
                  Sharing saves this clip to your bookmarks first.
                </Text>
              ) : null}
            </View>,
          )
        : null}
    </ScrollView>
  );
};
