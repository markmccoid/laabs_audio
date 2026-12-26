import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { useThemeColors } from "@/theme/use-app-theme";
import type { Library } from "@/types/absTypes";
import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from "react-native";
import { getLibraryKind, getLibrarySymbol } from "./sign-in-display";
import { useSessionLibraries } from "./use-session-libraries";
import type { SignIns } from "./use-sign-ins";

type SignInLibraryPanelProps = { session: RememberedSessionRecord; signIns: SignIns };

type LibraryRowColors = {
  /** The Library in use. */
  selected: string;
  icon: string;
  muted: string;
  divider: string;
  action: string;
};

/** A row per Library, or one that says why there are none. */
export function LibraryRows({
  session,
  signIns,
  colors,
  onPick,
}: SignInLibraryPanelProps & {
  colors: LibraryRowColors;
  onPick: (library: Library) => void;
}) {
  const themeColors = useThemeColors();
  // At accessibility text sizes "Last used" goes under the name instead of squeezing it.
  const isLargeText = useWindowDimensions().fontScale >= 1.5;
  const status = signIns.getStatus(session);
  const isActive = status === "active";
  const {
    libraries,
    status: loadStatus,
    currentLibraryId,
    refetch,
  } = useSessionLibraries(session, { signInNeeded: status === "signInNeeded" });
  const pendingLibraryId =
    signIns.pending?.sessionKey === session.key ? signIns.pending.libraryId : null;

  if (loadStatus !== "ready" || libraries.length === 0) {
    return (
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
        {loadStatus === "loading" ? <ActivityIndicator color={colors.muted} /> : null}
        <Text style={{ flex: 1, color: colors.muted, fontSize: 16 }}>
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
            <Text style={{ color: colors.action, fontSize: 16, fontWeight: "600" }}>Retry</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return libraries.map((library, index) => {
    const isCurrent = library.id === currentLibraryId;
    return (
      <Pressable
        key={library.id}
        accessibilityRole="button"
        accessibilityLabel={`${library.name}, ${getLibraryKind(library.mediaType)}${
          isCurrent && !isActive ? ", last used" : ""
        }`}
        accessibilityHint={
          isActive ? "Opens this library" : "Switches to this sign-in and opens this library"
        }
        accessibilityState={{
          selected: isActive && isCurrent,
          disabled: signIns.pending !== null,
        }}
        disabled={signIns.pending !== null}
        onPress={() => onPick(library)}
        style={({ pressed }) => ({
          minHeight: 52,
          paddingLeft: 16,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          backgroundColor: pressed ? colors.divider : "transparent",
        })}
      >
        <SymbolView
          name={getLibrarySymbol(library.mediaType)}
          tintColor={isActive && isCurrent ? colors.selected : colors.icon}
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
            borderTopColor: colors.divider,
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
              <Text style={{ color: colors.muted, fontSize: 15 }}>Last used</Text>
            ) : null}
          </View>
          {pendingLibraryId === library.id ? (
            <ActivityIndicator color={colors.selected} />
          ) : isCurrent && isActive ? (
            <SymbolView name="checkmark" tintColor={colors.selected} size={18} weight="semibold" />
          ) : isCurrent && !isLargeText ? (
            <Text style={{ color: colors.muted, fontSize: 15 }}>Last used</Text>
          ) : null}
        </View>
      </Pressable>
    );
  });
}

/** The Libraries of the active sign-in as a grouped list, for picking the first one. */
export function SignInLibraryPanel({ session, signIns }: SignInLibraryPanelProps) {
  const themeColors = useThemeColors();

  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ color: themeColors.textMuted, fontSize: 15, fontWeight: "600", paddingLeft: 16 }}
      >
        Open a library
      </Text>
      <View
        style={{
          backgroundColor: themeColors.surface,
          borderRadius: 20,
          borderCurve: "continuous",
          overflow: "hidden",
        }}
      >
        <LibraryRows
          session={session}
          signIns={signIns}
          onPick={(library) => void signIns.openLibrary(session, library)}
          colors={{
            selected: themeColors.accent,
            icon: themeColors.textMuted,
            muted: themeColors.textMuted,
            divider: themeColors.border,
            action: themeColors.accent,
          }}
        />
      </View>
    </View>
  );
}
