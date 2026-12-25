import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import { getAccentForegroundColor, normalizeAccentHex } from "@/theme/accent-color";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { Text, View } from "react-native";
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
};

/** The face of a sign-in's card. Purely visual; the wrapper handles touches. */
export function SignInCard({
  name,
  username,
  host,
  color,
  status,
  libraryName,
  libraryMediaType,
}: SignInCardProps) {
  // Judge the text color on the lighter end, where the name and status sit.
  const top = shade(color, 0.1);
  const ink = getAccentForegroundColor(top) === "#000000" ? "#000000" : "#FFFFFF";
  const isActive = status === "active";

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
          numberOfLines={1}
          maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
          style={{ flex: 1, color: ink, fontSize: 22, fontWeight: "700" }}
        >
          {name}
        </Text>
        {isActive || status === "signInNeeded" ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingLeft: 8,
              paddingRight: 11,
              paddingVertical: 5,
              borderRadius: 99,
              backgroundColor: isActive ? "#FFFFFF" : "rgba(0,0,0,0.45)",
            }}
          >
            <SymbolView
              name={isActive ? "checkmark.circle.fill" : "lock.fill"}
              tintColor={isActive ? "#15803d" : "#FFFFFF"}
              size={isActive ? 16 : 13}
            />
            <Text
              maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
              style={{
                color: isActive ? "#14532d" : "#FFFFFF",
                fontSize: 13,
                fontWeight: "700",
              }}
            >
              {isActive ? "Active" : "Signed out"}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={{ flex: 1, paddingHorizontal: 20, paddingBottom: 18, justifyContent: "flex-end" }}>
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
          style={{ color: ink, opacity: 0.85, fontSize: 14, maxWidth: "70%" }}
        >
          {host}
        </Text>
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
