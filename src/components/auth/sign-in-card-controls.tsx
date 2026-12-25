import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import type { SignIns } from "./use-sign-ins";

// These sit on the card's own color, so they look the same in light and dark mode.
const PAPER = "#FFFFFF";
const INK = "#1C1C1E";
const DANGER = "#B91C1C";
const HAIRLINE = "rgba(0,0,0,0.14)";

const fadeIn = FadeIn.duration(220).delay(80);

type PillButtonProps = {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  isBusy?: boolean;
  isDisabled?: boolean;
};

function PillButton({
  label,
  accessibilityLabel,
  onPress,
  isBusy,
  isDisabled,
}: PillButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: isBusy, disabled: isDisabled }}
      onPress={onPress}
      disabled={isDisabled}
      hitSlop={{ top: 9, bottom: 9, left: 3, right: 8 }}
      style={({ pressed }) => ({
        minHeight: 28,
        paddingHorizontal: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderRadius: 99,
        backgroundColor: PAPER,
        opacity: pressed || (isDisabled && !isBusy) ? 0.6 : 1,
      })}
    >
      {isBusy ? <ActivityIndicator size="small" color={INK} /> : null}
      <Text
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color: INK, fontSize: 13, fontWeight: "700" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type CardControlsProps = {
  session: RememberedSessionRecord;
  signIns: SignIns;
};

/** The one action that changes whether this sign-in is in use. It goes next to the status. */
export function SignInCardStatusAction({
  session,
  signIns,
  onSignOut,
}: CardControlsProps & { onSignOut: () => void }) {
  const name = getSessionDisplayName(session);
  const status = signIns.getStatus(session);
  const isBusy = signIns.pending !== null;
  const isSwitching = signIns.pending?.sessionKey === session.key;

  return (
    <Animated.View entering={fadeIn}>
      {status === "active" ? (
        <PillButton
          label="Sign Out"
          accessibilityLabel={`Sign out of ${name}`}
          onPress={onSignOut}
          isDisabled={isBusy}
        />
      ) : (
        <PillButton
          label={isSwitching ? "Switching…" : status === "ready" ? "Switch" : "Sign In"}
          accessibilityLabel={status === "ready" ? `Switch to ${name}` : `Sign in to ${name}`}
          onPress={() => void signIns.switchTo(session)}
          isBusy={isSwitching}
          isDisabled={isBusy}
        />
      )}
    </Animated.View>
  );
}

type InsetActionProps = {
  symbol: SFSymbol;
  label: string;
  accessibilityLabel: string;
  color: string;
  onPress: () => void;
  isDisabled: boolean;
};

function InsetAction({
  symbol,
  label,
  accessibilityLabel,
  color,
  onPress,
  isDisabled,
}: InsetActionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isDisabled }}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => ({
        minWidth: 62,
        minHeight: 52,
        paddingHorizontal: 8,
        paddingVertical: 7,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        opacity: pressed || isDisabled ? 0.45 : 1,
      })}
    >
      <SymbolView name={symbol} tintColor={color} size={18} />
      <Text
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color, fontSize: 12, fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A small card set into the lifted card, with the actions every sign-in has. */
export function SignInCardInset({ session, signIns }: CardControlsProps) {
  const name = getSessionDisplayName(session);
  const isBusy = signIns.pending !== null;

  return (
    <Animated.View
      entering={fadeIn}
      style={{
        flexDirection: "row",
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: PAPER,
        boxShadow: "0 2px 8px rgba(0,0,0,0.22)",
      }}
    >
      <InsetAction
        symbol="pencil"
        label="Edit"
        accessibilityLabel={`Edit ${name}`}
        color={INK}
        onPress={() => signIns.openEdit(session)}
        isDisabled={isBusy}
      />
      <View style={{ width: 1, marginVertical: 10, backgroundColor: HAIRLINE }} />
      <InsetAction
        symbol="trash"
        label="Delete"
        accessibilityLabel={`Delete ${name}`}
        color={DANGER}
        onPress={() => signIns.remove(session)}
        isDisabled={isBusy}
      />
    </Animated.View>
  );
}
