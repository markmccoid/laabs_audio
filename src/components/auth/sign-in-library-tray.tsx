import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { getSessionBaseColor, getSessionTrayColors } from "@/auth/session-color";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useDangerColor, useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import type { Library } from "@/types/absTypes";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import Animated, {
  FadeInDown,
  FadeOutUp,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
} from "react-native-reanimated";
import { getLibrarySymbol } from "./sign-in-display";
import { LibraryRows } from "./sign-in-library-panel";
import type { SignIns } from "./use-sign-ins";

/** How far the tray goes under the card, enough to hide its top behind the card's corners. */
export const LIBRARY_TRAY_OVERLAP = 28;
/** The edge that stays visible below the card when the tray is in. */
export const LIBRARY_TRAY_LIP = 14;
/** Moves the tray and the cards below it, so they stay together. */
export const LIBRARY_TRAY_SPRING = { damping: 26, stiffness: 240, mass: 0.9 };
/** About how long LIBRARY_TRAY_SPRING takes to look settled. */
export const LIBRARY_TRAY_SETTLE_MS = 340;

/** The tray's side margins, so the window in the card lines up with the tray below it. */
const TRAY_INSET = 10;

const useTrayColors = (session: RememberedSessionRecord) =>
  getSessionTrayColors(getSessionBaseColor(session), useIsDarkTheme() ? "dark" : "light");

/** 0 when the tray is in, 1 when it is out. */
const useTrayProgress = (isOpen: boolean) =>
  useDerivedValue(() => withSpring(isOpen ? 1 : 0, LIBRARY_TRAY_SPRING));

type SignInLibraryWindowProps = {
  session: RememberedSessionRecord;
  signIns: SignIns;
  /** The Library being opened, shown before it is the sign-in's own. */
  openingLibrary: Library | null;
  isOpen: boolean;
  /** Without it, as on a card in the pile, the window only shows the Library. */
  onPress?: () => void;
};

/**
 * The selected Library, in a window cut into the card through which the tray shows. Pressing it
 * moves the tray in or out.
 */
export function SignInLibraryWindow({
  session,
  signIns,
  openingLibrary,
  isOpen,
  onPress,
}: SignInLibraryWindowProps) {
  const themeColors = useThemeColors();
  const colors = useTrayColors(session);
  const progress = useTrayProgress(isOpen);
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${progress.value * 180}deg` }],
  }));
  const isActive = signIns.getStatus(session) === "active";
  const isSwitching = signIns.pending?.sessionKey === session.key;
  const name = openingLibrary?.name ?? session.activeLibraryName;
  const mediaType = openingLibrary?.mediaType ?? session.activeLibraryMediaType;
  const isLastUsed = Boolean(name) && !isActive && !openingLibrary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        name ? `${isLastUsed ? "Last used library" : "Library"}, ${name}` : "Choose a library"
      }
      accessibilityHint={isOpen ? "Hides the libraries" : "Shows this sign-in's libraries"}
      accessibilityState={{
        expanded: isOpen,
        busy: isSwitching,
        disabled: signIns.pending !== null,
      }}
      onPress={onPress}
      disabled={signIns.pending !== null}
      // In the pile, a touch here is one on the card.
      pointerEvents={onPress ? "auto" : "none"}
      style={{
        height: 48,
        marginHorizontal: TRAY_INSET,
        marginBottom: TRAY_INSET,
        borderRadius: 14,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: colors.background,
        // The shadow falls inside and the light edge is below, so it reads as cut out.
        boxShadow: "inset 0 2px 5px rgba(0,0,0,0.35), 0 1px 0 rgba(255,255,255,0.25)",
      }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingLeft: 13,
            paddingRight: 14,
            backgroundColor: pressed ? colors.divider : "transparent",
          }}
        >
          <LayoutAnimationConfig skipEntering skipExiting>
            <Animated.View
              // A newly picked Library comes up into the window as the tray goes in.
              key={name ?? "none"}
              entering={FadeInDown.duration(240)}
              exiting={FadeOutUp.duration(160)}
              style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  borderCurve: "continuous",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.tint,
                }}
              >
                <SymbolView
                  name={getLibrarySymbol(mediaType)}
                  tintColor={colors.background}
                  size={17}
                />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ flex: 1, color: themeColors.text, fontSize: 17, fontWeight: "600" }}
              >
                {name ?? "Choose a library"}
              </Text>
            </Animated.View>
          </LayoutAnimationConfig>
          {isSwitching ? (
            <ActivityIndicator color={colors.tint} />
          ) : isLastUsed ? (
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{ color: colors.muted, fontSize: 14 }}
            >
              Last used
            </Text>
          ) : name ? (
            <SymbolView name="checkmark" tintColor={colors.tint} size={17} weight="semibold" />
          ) : null}
          {onPress ? (
            <Animated.View style={chevronStyle}>
              <SymbolView
                name="chevron.down"
                tintColor={colors.muted}
                size={14}
                weight="semibold"
              />
            </Animated.View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

type SignInLibraryTrayProps = {
  session: RememberedSessionRecord;
  signIns: SignIns;
  isOpen: boolean;
  onPick: (library: Library) => void;
  onToggle: () => void;
  onHeightChange: (height: number) => void;
};

/**
 * The Libraries of the lifted card, in a tray of the card's color that slides out from behind it.
 * Place it LIBRARY_TRAY_OVERLAP above the card's bottom edge, under the card.
 */
export function SignInLibraryTray({
  session,
  signIns,
  isOpen,
  onPick,
  onToggle,
  onHeightChange,
}: SignInLibraryTrayProps) {
  const dangerColor = useDangerColor();
  const colors = useTrayColors(session);
  const progress = useTrayProgress(isOpen);
  // A share of its own height, so the lip stays put when the Libraries load while it is in.
  const slideStyle = useAnimatedStyle(() => {
    const hidden = 1 - progress.value;
    return {
      transform: [
        { translateY: `${-100 * hidden}%` },
        { translateY: (LIBRARY_TRAY_OVERLAP + LIBRARY_TRAY_LIP) * hidden },
      ],
    };
  });
  const message = signIns.error?.sessionKey === session.key ? signIns.error.message : null;

  return (
    // Cuts off what would come out above the card. The padding is room for the spring to overshoot.
    <View pointerEvents="box-none" style={{ overflow: "hidden", paddingBottom: 24 }}>
      <Animated.View
        onLayout={(event) => onHeightChange(Math.ceil(event.nativeEvent.layout.height))}
        style={[
          {
            marginHorizontal: TRAY_INSET,
            paddingTop: LIBRARY_TRAY_OVERLAP + 4,
            backgroundColor: colors.background,
            borderWidth: 1.5,
            borderTopWidth: 0,
            borderColor: colors.edge,
            borderBottomLeftRadius: 20,
            borderBottomRightRadius: 20,
            borderCurve: "continuous",
            overflow: "hidden",
          },
          slideStyle,
        ]}
      >
        <View pointerEvents={isOpen ? "auto" : "none"} accessibilityElementsHidden={!isOpen}>
          {message ? (
            <Text
              accessibilityRole="alert"
              style={{
                color: dangerColor,
                fontSize: 15,
                paddingHorizontal: 16,
                paddingVertical: 10,
              }}
            >
              {message}
            </Text>
          ) : null}
          <LibraryRows
            session={session}
            signIns={signIns}
            onPick={onPick}
            colors={{
              selected: colors.tint,
              icon: colors.tint,
              muted: colors.muted,
              divider: colors.divider,
              action: colors.muted,
            }}
          />
        </View>
        <Pressable
          // The window in the card does the same and is what VoiceOver reads.
          accessible={false}
          onPress={onToggle}
          disabled={signIns.pending !== null}
          style={{ height: LIBRARY_TRAY_LIP, alignItems: "center", justifyContent: "center" }}
        >
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.edge }} />
        </Pressable>
      </Animated.View>
    </View>
  );
}
