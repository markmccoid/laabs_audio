import { getSessionDisplayName, type RememberedSessionRecord } from "./auth-storage";
import { authStore } from "./auth-store";
import { useExplicitLogout } from "./use-explicit-logout";
import { useCallback } from "react";
import { Alert } from "react-native";

/**
 * Signing out ends every sign-in of the same Audiobookshelf user, such as a home address and a
 * remote address for one server. Says which others that is, or "" when there are none.
 */
export const describeAlsoSignedOut = (session: RememberedSessionRecord) => {
  const names = authStore
    .getState()
    .rememberedSessions.filter(
      (other) => other.userId === session.userId && other.key !== session.key,
    )
    // The address tells them apart: they often have the same name.
    .map(
      (other) =>
        `${getSessionDisplayName(other)} at ${other.serverUrl.replace(/^https?:\/\//i, "")}`,
    );
  return names.length > 0
    ? `This also signs out ${names.join(", ")}, which is the same user. `
    : "";
};

/**
 * Asks before signing out of the active sign-in. The user stays on the Sign-Ins screens so
 * another sign-in can be picked; `onSignedOut` runs once the sign-out finishes.
 */
export const useConfirmSignOut = () => {
  const explicitLogout = useExplicitLogout();

  return useCallback(
    (session: RememberedSessionRecord, onSignedOut?: () => void) => {
      Alert.alert(
        `Sign Out of “${getSessionDisplayName(session)}”?`,
        `${describeAlsoSignedOut(session)}Downloaded audio stays on this device. You'll need the password to sign back in.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Sign Out",
            style: "destructive",
            onPress: () => {
              void (async () => {
                await explicitLogout({ stayInSignIns: true });
                onSignedOut?.();
              })();
            },
          },
        ],
      );
    },
    [explicitLogout],
  );
};
