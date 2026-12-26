import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import { getSessionBaseColor } from "@/auth/session-color";
import { useThemeColors } from "@/theme/use-app-theme";
import type { Library } from "@/types/absTypes";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";
import Animated, {
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CARD_HEIGHT,
  CARD_STRIP_HEIGHT,
  getCardProps,
  SignInCard,
} from "./sign-in-card";
import { SignInCardInset, SignInCardStatusAction } from "./sign-in-card-controls";
import {
  LIBRARY_TRAY_LIP,
  LIBRARY_TRAY_OVERLAP,
  LIBRARY_TRAY_SETTLE_MS,
  LIBRARY_TRAY_SPRING,
  SignInLibraryTray,
  SignInLibraryWindow,
} from "./sign-in-library-tray";
import { SignInScreenHeader } from "./sign-in-screen-header";
import { useSignIns, type SignIns } from "./use-sign-ins";

const TRAY_TOP = CARD_HEIGHT - LIBRARY_TRAY_OVERLAP;
const PILE_GAP = 28;

type StackedCardProps = {
  session: RememberedSessionRecord;
  signIns: SignIns;
  top: number;
  order: number;
  isOnTop: boolean;
  isTrayOpen: boolean;
  openingLibrary: Library | null;
  onPress: () => void;
  onToggleTray: () => void;
  onSignOut: () => void;
};

/** One card in the wallet. It springs to `top` when another card is lifted out. */
function StackedCard({
  session,
  signIns,
  top,
  order,
  isOnTop,
  isTrayOpen,
  openingLibrary,
  onPress,
  onToggleTray,
  onSignOut,
}: StackedCardProps) {
  const y = useDerivedValue(() => withSpring(top, LIBRARY_TRAY_SPRING));
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const status = signIns.getStatus(session);

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: 0,
          right: 0,
          zIndex: order,
          // On top it falls on the tray, which comes out from behind the card.
          boxShadow: isOnTop ? "0 5px 12px rgba(0,0,0,0.32)" : "0 -2px 12px rgba(0,0,0,0.18)",
          borderRadius: 22,
        },
        style,
      ]}
    >
      <Pressable
        // On top, the controls on the card are what can be pressed, not the card.
        accessible={!isOnTop}
        accessibilityRole="button"
        accessibilityLabel={`${getSessionDisplayName(session)}, ${
          status === "active" ? "active sign-in" : status === "ready" ? "not active" : "signed out"
        }`}
        accessibilityHint={isOnTop ? undefined : "Shows this sign-in's libraries and options"}
        onPress={onPress}
        disabled={isOnTop || signIns.pending !== null}
      >
        <SignInCard
          {...getCardProps(session, status, getSessionBaseColor(session))}
          footer={
            <SignInLibraryWindow
              session={session}
              signIns={signIns}
              openingLibrary={openingLibrary}
              isOpen={isOnTop && isTrayOpen}
              onPress={isOnTop ? onToggleTray : undefined}
            />
          }
          {...(isOnTop && {
            statusAction: (
              <SignInCardStatusAction
                session={session}
                signIns={signIns}
                onSignOut={onSignOut}
              />
            ),
            inset: <SignInCardInset session={session} signIns={signIns} />,
          })}
        />
      </Pressable>
    </Animated.View>
  );
}

/**
 * Sign-ins as cards in a wallet. The active one is lifted out on top, with its actions on
 * the card and its Libraries in a tray that slides out from behind it; tapping another card
 * lifts that one instead, without switching to it yet.
 */
export function SignInListScreen() {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const signIns = useSignIns();
  const { activeSession, otherSessions } = signIns;
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [isTrayOpen, setIsTrayOpen] = useState(false);
  const [trayHeight, setTrayHeight] = useState(200);
  const [pickedLibrary, setPickedLibrary] = useState<Library | null>(null);
  const [shownError, setShownError] = useState(signIns.error);
  const headerHeight = useHeaderHeight();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const sessions = [...(activeSession ? [activeSession] : []), ...otherSessions];
  // Falls back to the active card when the picked one was deleted.
  const topSession = sessions.find((session) => session.key === pickedKey) ?? sessions[0];
  const pile = sessions.filter((session) => session.key !== topSession?.key);
  const trayBottom = isTrayOpen ? TRAY_TOP + trayHeight : CARD_HEIGHT + LIBRARY_TRAY_LIP;
  const pileTop = trayBottom + PILE_GAP;
  const pileHeight = pile.length ? CARD_STRIP_HEIGHT * (pile.length - 1) + CARD_HEIGHT : 0;

  // An error is shown in the tray, so bring the tray out for a new one.
  if (signIns.error !== shownError) {
    setShownError(signIns.error);
    if (signIns.error) setIsTrayOpen(true);
  }

  // VoiceOver doesn't read text that appears by itself.
  useEffect(() => {
    if (signIns.error) AccessibilityInfo.announceForAccessibility(signIns.error.message);
  }, [signIns.error]);

  const toggleTray = () => {
    void Haptics.selectionAsync();
    setIsTrayOpen((isOpen) => !isOpen);
  };

  const openLibrary = (session: RememberedSessionRecord, library: Library) => {
    setPickedLibrary(library);
    setIsTrayOpen(false);
    // Opening it goes Home, so let the tray go in first.
    void signIns.openLibrary(session, library, {
      leaveAfter: new Promise((resolve) => setTimeout(resolve, LIBRARY_TRAY_SETTLE_MS)),
    });
  };

  return (
    <>
      <SignInScreenHeader
        title="Sign-Ins"
        canLeave={signIns.canLeave}
        action={{ label: "Add", onPress: signIns.openAdd }}
      />
      <ScrollView
        ref={scrollRef}
        // Without this, scrollTo stops at 0, which is under the header.
        scrollToOverflowEnabled
        style={{ flex: 1, backgroundColor: themeColors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
      >
        {topSession ? (
          <View style={{ height: pileTop + pileHeight }}>
            <Animated.View
              // Remounts per card so its tray comes out with it instead of changing in place.
              key={topSession.key}
              entering={FadeInUp.duration(220).delay(80)}
              exiting={FadeOut.duration(100)}
              style={{ position: "absolute", top: TRAY_TOP, left: 0, right: 0 }}
            >
              <SignInLibraryTray
                session={topSession}
                signIns={signIns}
                isOpen={isTrayOpen}
                onPick={(library) => openLibrary(topSession, library)}
                onToggle={toggleTray}
                onHeightChange={setTrayHeight}
              />
            </Animated.View>
            {sessions.map((session) => {
              const pileIndex = pile.indexOf(session);
              const isOnTop = pileIndex === -1;
              return (
                <StackedCard
                  key={session.key}
                  session={session}
                  signIns={signIns}
                  top={isOnTop ? 0 : pileTop + pileIndex * CARD_STRIP_HEIGHT}
                  order={isOnTop ? 0 : pileIndex + 1}
                  isOnTop={isOnTop}
                  isTrayOpen={isTrayOpen}
                  openingLibrary={
                    signIns.pending?.sessionKey === session.key &&
                    signIns.pending.libraryId === pickedLibrary?.id
                      ? pickedLibrary
                      : null
                  }
                  onToggleTray={toggleTray}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setPickedKey(session.key);
                    setIsTrayOpen(false);
                    // The lifted card goes to the top, which may be scrolled out of view.
                    scrollRef.current?.scrollTo({ y: -headerHeight, animated: true });
                  }}
                  onSignOut={() => {
                    // Keep this card on top; without a pick, the next one would take its place.
                    setPickedKey(session.key);
                    signIns.signOut(session);
                  }}
                />
              );
            })}
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={signIns.openAdd}
            style={{
              marginTop: windowHeight * 0.08,
              height: CARD_HEIGHT,
              borderRadius: 22,
              borderCurve: "continuous",
              borderWidth: 2,
              borderStyle: "dashed",
              borderColor: themeColors.textMuted,
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              padding: 24,
            }}
          >
            <SymbolView name="plus.circle.fill" tintColor={themeColors.accent} size={36} />
            <Text style={{ color: themeColors.text, fontSize: 20, fontWeight: "700" }}>
              Add a Sign-In
            </Text>
            <Text style={{ color: themeColors.textMuted, fontSize: 15, textAlign: "center" }}>
              Connect to your Audiobookshelf server.
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </>
  );
}
