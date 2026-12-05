import { useBookmarkSidecarStore } from "@/bookmark-sidecar/bookmark-sidecar-store";
import { BOOK_RATING_MAX } from "@/bookmark-sidecar/journal-sync";
import type { SidecarItemInfo } from "@/bookmark-sidecar/sidecar-format";
import { useBookRating } from "@/bookmark-sidecar/use-book-rating";
import { useAuthStore } from "@/auth/auth-store";
import { useThemeColors } from "@/theme/use-app-theme";
import * as Haptics from "expo-haptics";
import { Pressable, Text, View } from "react-native";

type Props = {
  libraryItemId: string | undefined;
  item?: SidecarItemInfo;
};

const RATING_VALUES = Array.from({ length: BOOK_RATING_MAX }, (_, index) => index + 1);

/**
 * The user's 1–10 rating for a book, stored in its Journal Sidecar on the
 * LAABS Companion. Tapping the current value clears it. Shown only when a
 * Companion that serves journals is reachable.
 */
const BookRating = ({ libraryItemId, item }: Props) => {
  const themeColors = useThemeColors();
  const { value, support, setRating } = useBookRating(libraryItemId, item);
  const sessionKey = useAuthStore((state) => state.activeSessionKey);
  const companionAvailable = useBookmarkSidecarStore((state) =>
    sessionKey ? state.companionBySession[sessionKey]?.status === "available" : false,
  );

  if (!libraryItemId || !companionAvailable || support === "unsupported") return null;

  return (
    <View style={{ gap: 6, marginBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
        <Text style={{ color: themeColors.textMuted, fontSize: 12, fontWeight: "600" }}>
          Your Rating
        </Text>
        <Text
          style={{
            color: themeColors.text,
            fontSize: 12,
            fontWeight: "700",
            fontVariant: ["tabular-nums"],
          }}
        >
          {value === null ? "Not rated" : `${value}/${BOOK_RATING_MAX}`}
        </Text>
      </View>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {RATING_VALUES.map((ratingValue) => {
          const isFilled = value !== null && ratingValue <= value;
          const isSelected = ratingValue === value;
          return (
            <Pressable
              key={ratingValue}
              accessibilityRole="button"
              accessibilityLabel={
                isSelected ? `Clear rating of ${ratingValue}` : `Rate ${ratingValue} out of 10`
              }
              accessibilityState={{ selected: isSelected }}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => {
                void Haptics.selectionAsync();
                setRating(isSelected ? null : ratingValue);
              }}
              style={({ pressed }) => ({
                flex: 1,
                aspectRatio: 1,
                maxWidth: 34,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: isFilled ? themeColors.accent : themeColors.border,
                backgroundColor: isFilled ? themeColors.accent : themeColors.surface,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                style={{
                  color: isFilled ? themeColors.accentForeground : themeColors.textMuted,
                  fontSize: 12,
                  fontWeight: isSelected ? "800" : "600",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {ratingValue}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

export default BookRating;
