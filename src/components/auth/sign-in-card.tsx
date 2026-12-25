import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import { getAccentForegroundColor, normalizeAccentHex } from "@/theme/accent-color";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { getLibrarySymbol, getServerHost } from "./sign-in-display";
import type { SignInStatus } from "./use-sign-ins";

export const CARD_HEIGHT = 208;
/** The part of a card that stays visible when another card covers it. */
export const CARD_STRIP_HEIGHT = 68;
const CARD_RADIUS = 22;

const shade = (hex: string, amount: number) => {
  const color = normalizeAccentHex(hex) ?? "#1F6F43";
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  const target = amount < 0 ? 0 : 255;
  return `#${channels
    .map((channel) => Math.round(channel + (target - channel) * Math.abs(amount)))
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
};

// A quiet audio waveform, the same on every card so the color is what tells them apart.
const WAVEFORM = [14, 26, 18, 38, 52, 30, 64, 44, 72, 40, 56, 28, 46, 20, 34, 16, 24, 10];

export type SignInCardProps = {
  name: string;
  username: string;
  host: string;
  color: string;
  status?: SignInStatus;
  libraryName?: string | null;
  libraryMediaType?: string | null;
  /** Goes next to the status badge in the top corner. */
  statusAction?: ReactNode;
  /** Replaces the waveform in the bottom corner. */
  inset?: ReactNode;
};

// Dark, because on a card white is for what can be tapped.
function StatusBadge({ status }: { status: "active" | "signInNeeded" }) {
  const isActive = status === "active";
  return (
    <View
      style={{
        minHeight: 28,
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingLeft: 8,
        paddingRight: 11,
        borderRadius: 99,
        backgroundColor: "rgba(0,0,0,0.45)",
      }}
    >
      <SymbolView
        name={isActive ? "checkmark.circle.fill" : "lock.fill"}
        tintColor={isActive ? "#4ADE80" : "#FFFFFF"}
        size={isActive ? 16 : 13}
      />
      <Text
        maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
        style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}
      >
        {isActive ? "Active" : "Signed out"}
      </Text>
    </View>
  );
}

/** The face of a sign-in's card. The wrapper handles touches outside its two slots. */
export function SignInCard({
  name,
  username,
  host,
  color,
  status,
  libraryName,
  libraryMediaType,
  statusAction,
  inset,
}: SignInCardProps) {
  const { fontScale } = useWindowDimensions();
  const textScale = Math.min(fontScale, COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER);
  const hasBadge = status === "active" || status === "signInNeeded";
  const isLongName = name.length * textScale > 17;
  // Wrap a long name between words, but never inside one.
  const canWrapName = isLongName && name.split(/\s+/).every((word) => word.length <= 16);
  // Side by side, a badge and an action leave room for about twelve characters.
  const isStatusStacked = hasBadge && Boolean(statusAction) && name.length * textScale > 12;
  // Judge the text color on the lighter end, where the name and status sit.
  const top = shade(color, 0.1);
  const ink = getAccentForegroundColor(top) === "#000000" ? "#000000" : "#FFFFFF";

  return (
    <View
      style={{
        height: CARD_HEIGHT,
        borderRadius: CARD_RADIUS,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: color,
      }}
    >
      <LinearGradient
        colors={[top, shade(color, -0.22)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ position: "absolute", inset: 0 }}
      />
      {inset ? null : (
        <View
          style={{
            position: "absolute",
            right: 20,
            bottom: 20,
            height: 72,
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 4,
            opacity: 0.2,
          }}
        >
          {WAVEFORM.map((height, index) => (
            <View
              key={index}
              style={{ width: 4, height, borderRadius: 2, backgroundColor: ink }}
            />
          ))}
        </View>
      )}

      <View
        style={{
          height: CARD_STRIP_HEIGHT,
          paddingHorizontal: 20,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <Text
          numberOfLines={canWrapName ? 2 : 1}
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{
            flex: 1,
            color: ink,
            fontSize: isLongName ? 18 : 22,
            fontWeight: "700",
            // Level with the badge when it wraps. The negative margin lets it go below the strip,
            // where a lifted card is empty; a card in the pile has no room there.
            ...(canWrapName && statusAction
              ? { alignSelf: "flex-start", marginTop: 22, marginBottom: -30 }
              : null),
          }}
        >
          {name}
        </Text>
        <View
          style={{
            // From the top, so a stacked action goes down the card.
            alignSelf: "flex-start",
            marginTop: 20,
            flexDirection: isStatusStacked ? "column" : "row",
            alignItems: isStatusStacked ? "flex-end" : "center",
            gap: isStatusStacked ? 8 : 6,
          }}
        >
          {hasBadge ? <StatusBadge status={status} /> : null}
          {statusAction}
        </View>
      </View>

      <View
        style={{
          flex: 1,
          paddingHorizontal: 20,
          paddingBottom: 18,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          {libraryName ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 10 }}>
              <SymbolView name={getLibrarySymbol(libraryMediaType)} tintColor={ink} size={16} />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
                style={{ color: ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}
              >
                {libraryName}
              </Text>
            </View>
          ) : null}
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            style={{ color: ink, fontSize: 15, fontWeight: "500" }}
          >
            {username}
          </Text>
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            style={{ color: ink, opacity: 0.85, fontSize: 14, maxWidth: inset ? undefined : "70%" }}
          >
            {host}
          </Text>
        </View>
        {inset}
      </View>
    </View>
  );
}

export const getCardProps = (
  session: RememberedSessionRecord,
  status: SignInStatus,
  color: string,
): SignInCardProps => ({
  name: getSessionDisplayName(session),
  username: session.username,
  host: getServerHost(session.serverUrl),
  color,
  status,
  libraryName: session.activeLibraryName,
  libraryMediaType: session.activeLibraryMediaType,
});
