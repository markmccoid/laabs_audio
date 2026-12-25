import type { RememberedSessionRecord } from "./auth-storage";
import { getSessionDisplayName } from "./auth-storage";
import { authStore } from "./auth-store";
import { useExplicitLogout } from "./use-explicit-logout";
import { useCallback } from "react";
import { Alert } from "react-native";

/**
 * Asks before signing out of the active sign-in. The user stays on the Sign-Ins screens so
 * another sign-in can be picked; `onSignedOut` runs once the sign-out finishes.
 */
export const useConfirmSignOut = () => {
  const explicitLogout = useExplicitLogout();

  return useCallback(
    (session: RememberedSessionRecord, onSignedOut?: () => void) => {
      // Signing out ends every sign-in of the same Audiobookshelf user, such as a home address
      // and a remote address for one server.
      const alsoSignedOut = authStore
        .getState()
        .rememberedSessions.filter(
          (other) => other.userId === session.userId && other.key !== session.key,
        )
        .map(getSessionDisplayName);
      Alert.alert(
        `Sign Out of “${getSessionDisplayName(session)}”?`,
        `${
          alsoSignedOut.length > 0
            ? `This also signs out ${alsoSignedOut.join(", ")}, which is the same user. `
            : ""
        }Downloaded audio stays on this device. You'll need the password to sign back in.`,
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
