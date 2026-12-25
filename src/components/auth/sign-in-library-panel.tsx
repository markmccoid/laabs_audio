import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { useThemeColors } from "@/theme/use-app-theme";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from "react-native";
import { getLibraryKind, getLibrarySymbol } from "./sign-in-display";
import { useSessionLibraries } from "./use-session-libraries";
import type { SignIns } from "./use-sign-ins";

type SignInLibraryPanelProps = { session: RememberedSessionRecord; signIns: SignIns };

/** The Libraries of the card on top, as a grouped list. Tapping one opens it. */
export function SignInLibraryPanel({ session, signIns }: SignInLibraryPanelProps) {
  const themeColors = useThemeColors();
  // At accessibility text sizes "Last used" goes under the name instead of squeezing it.
  const isLargeText = useWindowDimensions().fontScale >= 1.5;
  const status = signIns.getStatus(session);
  const isActive = status === "active";
  const { libraries, status: loadStatus, currentLibraryId, refetch } = useSessionLibraries(
    session,
    { signInNeeded: status === "signInNeeded" },
  );
  const pendingLibraryId =
    signIns.pending?.sessionKey === session.key ? signIns.pending.libraryId : null;

  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ color: themeColors.textMuted, fontSize: 15, fontWeight: "600", paddingLeft: 16 }}
      >
        {loadStatus === "signInNeeded"
          ? "Libraries"
          : isActive
            ? "Open a library"
            : "Switch and open a library"}
      </Text>
      <View
        style={{
          backgroundColor: themeColors.surface,
          borderRadius: 20,
          borderCurve: "continuous",
          overflow: "hidden",
        }}
      >
        {loadStatus !== "ready" || libraries.length === 0 ? (
          <View
            style={{
              minHeight: 52,
              paddingHorizontal: 16,
              paddingVertical: 14,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            {loadStatus === "loading" ? <ActivityIndicator color={themeColors.textMuted} /> : null}
            <Text style={{ flex: 1, color: themeColors.textMuted, fontSize: 16 }}>
              {loadStatus === "loading"
                ? "Loading libraries…"
                : loadStatus === "offline"
                  ? "You're offline"
                  : loadStatus === "unreachable"
                    ? "Can't reach this server"
                    : loadStatus === "signInNeeded"
                      ? "Sign in to see this user's libraries."
                      : "This user has no libraries."}
            </Text>
            {loadStatus === "unreachable" ? (
              <Pressable accessibilityRole="button" onPress={refetch} hitSlop={12}>
                <Text style={{ color: themeColors.accent, fontSize: 16, fontWeight: "600" }}>
                  Retry
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          libraries.map((library, index) => {
            const isCurrent = library.id === currentLibraryId;
            return (
              <Pressable
                key={library.id}
                accessibilityRole="button"
                accessibilityLabel={`${library.name}, ${getLibraryKind(library.mediaType)}`}
                accessibilityState={{
                  selected: isActive && isCurrent,
                  disabled: signIns.pending !== null,
                }}
                disabled={signIns.pending !== null}
                onPress={() => void signIns.openLibrary(session, library)}
                style={({ pressed }) => ({
                  minHeight: 52,
                  paddingLeft: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 14,
                  backgroundColor: pressed ? themeColors.border : "transparent",
                })}
              >
                <SymbolView
                  name={getLibrarySymbol(library.mediaType)}
                  tintColor={isActive && isCurrent ? themeColors.accent : themeColors.textMuted}
                  size={21}
                />
                <View
                  style={{
                    flex: 1,
                    minHeight: 52,
                    paddingVertical: 10,
                    paddingRight: 16,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    borderTopWidth: index === 0 ? 0 : 0.5,
                    borderTopColor: themeColors.border,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      style={{
                        color: themeColors.text,
                        fontSize: 17,
                        fontWeight: isActive && isCurrent ? "600" : "400",
                      }}
                    >
                      {library.name}
                    </Text>
                    {isLargeText && isCurrent && !isActive ? (
                      <Text style={{ color: themeColors.textMuted, fontSize: 15 }}>Last used</Text>
                    ) : null}
                  </View>
                  {pendingLibraryId === library.id ? (
                    <ActivityIndicator color={themeColors.accent} />
                  ) : isCurrent && isActive ? (
                    <SymbolView
                      name="checkmark"
                      tintColor={themeColors.accent}
                      size={18}
                      weight="semibold"
                    />
                  ) : isCurrent && !isLargeText ? (
                    <Text style={{ color: themeColors.textMuted, fontSize: 15 }}>Last used</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })
        )}
      </View>
    </View>
  );
}
