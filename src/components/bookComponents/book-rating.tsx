import { useAuthStore } from "@/auth/auth-store";
import { useBookmarkSidecarStore } from "@/bookmark-sidecar/bookmark-sidecar-store";
import { BOOK_RATING_MAX } from "@/bookmark-sidecar/book-rating-scale";
import type { SidecarItemInfo } from "@/bookmark-sidecar/sidecar-format";
import { useBookRating } from "@/bookmark-sidecar/use-book-rating";
import { useThemeColors } from "@/theme/use-app-theme";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type AccessibilityActionEvent } from "react-native";
import Animated, {
  FadeIn,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

type Props = {
  libraryItemId: string | undefined;
  item?: SidecarItemInfo;
  /** Frames the row as a page section. Not called while ratings are unavailable. */
  renderSection?: (content: ReactNode) => ReactNode;
};

const STAR_VALUES = Array.from({ length: BOOK_RATING_MAX }, (_, index) => index + 1);
/** How long the picked stars stay open before the row closes. */
const CLOSE_AFTER_PICK_MS = 600;
const STAGGER_MS = 40;
/** Delay between stars filling in one by one after a rating is picked. */
const REVEAL_STAGGER_MS = 90;
const starSpring = () => ZoomIn.springify().stiffness(300).damping(22);
/** The closed row matches the open stars so nothing jumps between states. */
const STAR_SIZE = 22;
const STAR_GAP = 8;

type StarProps = {
  starValue: number;
  filled: boolean;
  /** Bumped each time this star is picked, to replay the pop. */
  popKey: number;
  color: string;
  onPick: (value: number) => void;
};

const OpenStar = ({ starValue, filled, popKey, color, onPick }: StarProps) => {
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!popKey) return;
    scale.value = withSequence(
      withTiming(1.35, { duration: 110 }),
      withSpring(1, { damping: 18, stiffness: 260 }),
    );
  }, [popKey, scale]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View entering={starSpring().delay((starValue - 1) * STAGGER_MS)}>
      <Pressable
        hitSlop={{ top: 8, bottom: 8, left: 3, right: 3 }}
        onPress={() => onPick(starValue)}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <Animated.View style={popStyle}>
          <SymbolView name={filled ? "star.fill" : "star"} size={STAR_SIZE} tintColor={color} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
};

/**
 * The user's Book Rating, shown as the last line of the key-details block.
 * Closed it is quiet: "Rate this book", or the stars given. Tapping opens five
 * stars; picking one saves it, pops, and closes the row. Shown only when a
 * LAABS Companion that serves Journal Sidecars is reachable.
 */
const BookRating = ({ libraryItemId, item, renderSection }: Props) => {
  const themeColors = useThemeColors();
  const { value, support, setRating } = useBookRating(libraryItemId, item);
  const sessionKey = useAuthStore((state) => state.activeSessionKey);
  const companionAvailable = useBookmarkSidecarStore((state) =>
    sessionKey ? state.companionBySession[sessionKey]?.status === "available" : false,
  );
  const [isOpen, setIsOpen] = useState(false);
  const [pop, setPop] = useState({ star: 0, key: 0 });
  /** True when the row just closed after a pick: the stars then fill in one by one. */
  const [revealOnClose, setRevealOnClose] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  useEffect(() => cancelClose, []);
  // A different book starts closed.
  useEffect(() => {
    cancelClose();
    setIsOpen(false);
    setRevealOnClose(false);
  }, [libraryItemId]);

  if (!libraryItemId || !companionAvailable || support === "unsupported") return null;

  const starColor = themeColors.accent;

  const toggleOpen = () => {
    cancelClose();
    void Haptics.selectionAsync();
    setRevealOnClose(false);
    setIsOpen((open) => !open);
  };

  const pick = (stars: number) => {
    cancelClose();
    void Haptics.selectionAsync();
    setRating(stars);
    setPop((current) => ({ star: stars, key: current.key + 1 }));
    closeTimer.current = setTimeout(() => {
      setRevealOnClose(true);
      setIsOpen(false);
    }, CLOSE_AFTER_PICK_MS);
  };

  const clear = () => {
    cancelClose();
    void Haptics.selectionAsync();
    setRating(null);
    setIsOpen(false);
  };

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const current = value ?? 0;
    if (event.nativeEvent.actionName === "increment" && current < BOOK_RATING_MAX) {
      setRating(current + 1);
    } else if (event.nativeEvent.actionName === "decrement" && current > 0) {
      setRating(current > 1 ? current - 1 : null);
    }
  };

  const content = (
    // No exit or layout animations: the card around this row resizes at once,
    // so a fading-out row would be clipped by the card's edge.
    <Animated.View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Your rating"
      accessibilityValue={{
        text: value === null ? "Not rated" : `${value} of ${BOOK_RATING_MAX} stars`,
      }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={onAccessibilityAction}
    >
      {isOpen ? (
        <Animated.View
          key="open"
          entering={FadeIn.duration(120)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 4,
            // Edit mode sits in a tinted tray; the negative margin keeps the stars in place.
            marginHorizontal: -8,
            paddingHorizontal: 8,
            borderRadius: 999,
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: starColor,
            overflow: "hidden",
          }}
        >
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: starColor, opacity: 0.12 }]}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: STAR_GAP }}>
            {STAR_VALUES.map((starValue) => (
              <OpenStar
                key={starValue}
                starValue={starValue}
                filled={value !== null && starValue <= value}
                popKey={pop.star === starValue ? pop.key : 0}
                color={starColor}
                onPick={pick}
              />
            ))}
          </View>
          <View style={{ flex: 1 }} />
          {value !== null ? (
            <Animated.View entering={FadeIn.delay(STAR_VALUES.length * STAGGER_MS)}>
              <Pressable
                hitSlop={8}
                onPress={clear}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: themeColors.textMuted }}>
                  Clear
                </Text>
              </Pressable>
            </Animated.View>
          ) : null}
          <Pressable hitSlop={8} onPress={toggleOpen}>
            <SymbolView name="xmark" size={11} tintColor={themeColors.textMuted} />
          </Pressable>
        </Animated.View>
      ) : (
        <Animated.View key="closed" entering={FadeIn.duration(160)}>
          <Pressable
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={toggleOpen}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: STAR_GAP,
              paddingVertical: 4,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {value === null ? (
              <>
                <SymbolView name="star" size={STAR_SIZE} tintColor={themeColors.textMuted} />
                <Text style={{ fontSize: 16, color: themeColors.textMuted }}>Rate this book</Text>
              </>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: STAR_GAP }}>
                {STAR_VALUES.map((starValue) => (
                  <View key={starValue}>
                    <SymbolView name="star" size={STAR_SIZE} tintColor={themeColors.textMuted} />
                    {starValue <= value ? (
                      <Animated.View
                        style={StyleSheet.absoluteFill}
                        entering={
                          revealOnClose
                            ? starSpring().delay(120 + (starValue - 1) * REVEAL_STAGGER_MS)
                            : undefined
                        }
                      >
                        <SymbolView name="star.fill" size={STAR_SIZE} tintColor={starColor} />
                      </Animated.View>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </Pressable>
        </Animated.View>
      )}
    </Animated.View>
  );
  return renderSection ? renderSection(content) : content;
};

export default BookRating;
