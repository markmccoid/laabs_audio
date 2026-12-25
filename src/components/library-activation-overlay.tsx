import {
  LIBRARY_FADE_OUT_MS,
  useLibraryActivationActions,
  useLibraryActivationStore,
} from "@/auth/library-activation-store";
import { useAuthStore } from "@/auth/auth-store";
import { useActivateLibrarySelection } from "@/hooks/use-activate-library-selection";
import { useThemeColors } from "@/theme/use-app-theme";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Pressable, Text, View } from "react-native";

export const LibraryActivationOverlay = () => {
  const themeColors = useThemeColors();
  const previousActiveLibraryId = useAuthStore((state) => state.activeLibraryId);
  const previousActiveLibraryReady = useAuthStore((state) => state.activeLibraryReady);
  const status = useLibraryActivationStore((state) => state.status);
  const library = useLibraryActivationStore((state) => state.library);
  const errorMessage = useLibraryActivationStore((state) => state.errorMessage);
  const progress = useLibraryActivationStore((state) => state.progress);
  const { clear } = useLibraryActivationActions();
  const activateSelection = useActivateLibrarySelection();

  const [opacity] = useState(() => new Animated.Value(0));
  const isVisible = status !== "idle" && library !== null;

  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: isVisible ? 1 : 0,
      duration: isVisible ? LIBRARY_FADE_OUT_MS : 240,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [isVisible, opacity]);

  const handleRetry = () => {
    if (library) void activateSelection(library, { stayOnHome: true });
  };

  const handleCancel = () => {
    clear();
    if (!previousActiveLibraryId || !previousActiveLibraryReady) {
      // Sign-Ins lists the Libraries, so another one can be picked there.
      router.push("/login");
    }
  };

  const isFailed = status === "failed";

  return (
    <Animated.View
      pointerEvents={isVisible ? "auto" : "none"}
      accessibilityElementsHidden={!isVisible}
      importantForAccessibility={isVisible ? "auto" : "no-hide-descendants"}
      style={{
        opacity,
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 24,
        backgroundColor: themeColors.bg,
        zIndex: 9999,
        elevation: 9999,
      }}
    >
      {library ? (
        <View
          style={{
            width: "100%",
            maxWidth: 360,
            borderWidth: 1,
            borderColor: themeColors.border,
            borderRadius: 16,
            borderCurve: "continuous",
            paddingHorizontal: 20,
            paddingVertical: 22,
            backgroundColor: themeColors.surface,
            alignItems: "center",
          }}
        >
          {isFailed ? null : <ActivityIndicator size="large" color={themeColors.accent} />}
          <Text
            style={{
              marginTop: isFailed ? 0 : 16,
              color: themeColors.text,
              fontSize: 19,
              fontWeight: "700",
              textAlign: "center",
            }}
          >
            {isFailed ? "Library failed to load" : "Loading library"}
          </Text>
          <Text
            style={{
              marginTop: 8,
              color: themeColors.textMuted,
              fontSize: 14,
              lineHeight: 20,
              textAlign: "center",
            }}
          >
            {isFailed
              ? (errorMessage ?? "Could not load this library.")
              : `Preparing ${library.name} for browsing.`}
          </Text>

          {!isFailed && progress && progress.totalExpected > 0 ? (
            <View style={{ width: "100%", marginTop: 24, alignItems: "center" }}>
              <Text
                style={{
                  color: themeColors.textMuted,
                  fontSize: 13,
                  fontWeight: "500",
                  marginBottom: 8,
                }}
              >
                Loading books {progress.totalSeen} of {progress.totalExpected}
              </Text>
              <View
                style={{
                  width: "100%",
                  height: 6,
                  backgroundColor: themeColors.border,
                  borderRadius: 3,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: "100%",
                    width: `${Math.min(100, Math.max(0, (progress.totalSeen / progress.totalExpected) * 100))}%`,
                    backgroundColor: themeColors.accent,
                  }}
                />
              </View>
            </View>
          ) : null}

          {isFailed ? (
            <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
              <Pressable
                onPress={handleCancel}
                style={{
                  borderWidth: 1,
                  borderColor: themeColors.border,
                  borderRadius: 12,
                  borderCurve: "continuous",
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  backgroundColor: themeColors.surface,
                }}
              >
                <Text style={{ color: themeColors.text, fontSize: 15, fontWeight: "600" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleRetry}
                style={{
                  borderRadius: 12,
                  borderCurve: "continuous",
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  backgroundColor: themeColors.accent,
                }}
              >
                <Text
                  style={{ color: themeColors.accentForeground, fontSize: 15, fontWeight: "700" }}
                >
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
};
