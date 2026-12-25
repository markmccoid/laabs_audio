import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import { getSessionBaseColor } from "@/auth/session-color";
import { useDangerColor, useThemeColors } from "@/theme/use-app-theme";
import { Button, Host } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  controlSize,
  disabled,
  font,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import * as Haptics from "expo-haptics";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";
import Animated, {
  FadeIn,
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
import { SignInLibraryPanel } from "./sign-in-library-panel";
import { SignInScreenHeader } from "./sign-in-screen-header";
import { useSignIns, type SignIns } from "./use-sign-ins";

const SPRING = { damping: 26, stiffness: 240, mass: 0.9 };
const PANEL_GAP = 18;

type StackedCardProps = {
  session: RememberedSessionRecord;
  signIns: SignIns;
  top: number;
  order: number;
  isOnTop: boolean;
  onPress: () => void;
};

/** One card in the wallet. It springs to `top` when another card is lifted out. */
function StackedCard({ session, signIns, top, order, isOnTop, onPress }: StackedCardProps) {
  const y = useDerivedValue(() => withSpring(top, SPRING), [top]);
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
          boxShadow: "0 -2px 12px rgba(0,0,0,0.18)",
          borderRadius: 22,
        },
        style,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${getSessionDisplayName(session)}, ${
          status === "active" ? "active sign-in" : status === "ready" ? "not active" : "signed out"
        }`}
        accessibilityHint={isOnTop ? undefined : "Shows this sign-in's libraries and options"}
        accessibilityState={{ expanded: isOnTop }}
        onPress={onPress}
        disabled={isOnTop || signIns.pending !== null}
      >
        <SignInCard {...getCardProps(session, status, getSessionBaseColor(session))} />
      </Pressable>
    </Animated.View>
  );
}

type CardActionProps = {
  symbol: SFSymbol;
  label: string;
  onPress: () => void;
  isDestructive?: boolean;
  isDisabled?: boolean;
};

function CardAction({ symbol, label, onPress, isDestructive, isDisabled }: CardActionProps) {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  const color = isDestructive ? dangerColor : themeColors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 64,
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        borderRadius: 18,
        borderCurve: "continuous",
        backgroundColor: themeColors.surface,
        opacity: pressed || isDisabled ? 0.6 : 1,
      })}
    >
      <SymbolView name={symbol} tintColor={color} size={21} />
      <Text style={{ color, fontSize: 14, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

/** What can be done with the card on top. */
function CardPanel({
  session,
  signIns,
  onSignOut,
}: {
  session: RememberedSessionRecord;
  signIns: SignIns;
  onSignOut: () => void;
}) {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  const status = signIns.getStatus(session);
  const isActive = status === "active";
  const isBusy = signIns.pending !== null;
  const message = signIns.error?.sessionKey === session.key ? signIns.error.message : null;

  return (
    <View style={{ gap: 18 }}>
      {isActive ? null : (
        <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
          <Button
            label={
              status === "signInNeeded"
                ? "Sign In"
                : isBusy
                  ? "Switching…"
                  : `Switch to ${getSessionDisplayName(session)}`
            }
            onPress={() => void signIns.switchTo(session)}
            modifiers={[
              buttonStyle("borderedProminent"),
              controlSize("large"),
              tint(themeColors.accent),
              font({ textStyle: "headline" }),
              frame({ maxWidth: Infinity }),
              disabled(isBusy),
            ]}
          />
        </Host>
      )}
      {message ? (
        <Text accessibilityRole="alert" style={{ color: dangerColor, fontSize: 15 }}>
          {message}
        </Text>
      ) : null}
      <SignInLibraryPanel session={session} signIns={signIns} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <CardAction
          symbol="pencil"
          label="Edit"
          onPress={() => signIns.openEdit(session)}
          isDisabled={isBusy}
        />
        {isActive ? (
          <CardAction
            symbol="rectangle.portrait.and.arrow.right"
            label="Sign Out"
            onPress={onSignOut}
            isDisabled={isBusy}
          />
        ) : null}
        <CardAction
          symbol="trash"
          label="Delete"
          onPress={() => signIns.remove(session)}
          isDestructive
          isDisabled={isBusy}
        />
      </View>
    </View>
  );
}

/**
 * Sign-ins as cards in a wallet. The active one is lifted out on top with its Libraries and
 * actions under it; tapping another card lifts that one instead, without switching to it yet.
 */
export function SignInListScreen() {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const signIns = useSignIns();
  const { activeSession, otherSessions } = signIns;
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [panelHeight, setPanelHeight] = useState(260);
  const headerHeight = useHeaderHeight();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const sessions = [...(activeSession ? [activeSession] : []), ...otherSessions];
  // Falls back to the active card when the picked one was deleted.
  const topSession = sessions.find((session) => session.key === pickedKey) ?? sessions[0];
  const pile = sessions.filter((session) => session.key !== topSession?.key);
  const pileTop = CARD_HEIGHT + PANEL_GAP + panelHeight + 28;
  const pileHeight = pile.length ? CARD_STRIP_HEIGHT * (pile.length - 1) + CARD_HEIGHT : 0;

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
              // Remounts per card so the options fade over instead of changing in place.
              key={topSession.key}
              entering={FadeIn.duration(220).delay(80)}
              exiting={FadeOut.duration(100)}
              onLayout={(event) => setPanelHeight(Math.ceil(event.nativeEvent.layout.height))}
              style={{ position: "absolute", top: CARD_HEIGHT + PANEL_GAP, left: 0, right: 0 }}
            >
              <CardPanel
                session={topSession}
                signIns={signIns}
                onSignOut={() => {
                  // Keep this card on top; without a pick, the next one would take its place.
                  setPickedKey(topSession.key);
                  signIns.signOut(topSession);
                }}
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
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setPickedKey(session.key);
                    // The lifted card goes to the top, which may be scrolled out of view.
                    scrollRef.current?.scrollTo({ y: -headerHeight, animated: true });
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
