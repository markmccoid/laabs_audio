import { authStorage } from "./auth-storage";
import { authStore, type AuthState } from "./auth-store";
import { scheduleAssistantSurfaceContent } from "./session-boundary";

/**
 * Undo a Session Entry Switch that authenticated but could not finish: make `previous` (the auth
 * state captured before the switch) active again. Does nothing unless `failedSessionKey` is the
 * sign-in that is active now.
 */
export const restorePreviousSession = async (previous: AuthState, failedSessionKey: string) => {
  if (!previous.activeSessionKey || previous.activeSessionKey === failedSessionKey) return;
  if (authStore.getState().activeSessionKey !== failedSessionKey) return;

  const secrets =
    previous.accessToken && previous.refreshToken
      ? null
      : await authStorage.getSessionSecrets(previous.activeSessionKey);
  const accessToken = previous.accessToken ?? secrets?.accessToken;
  const refreshToken = previous.refreshToken ?? secrets?.refreshToken;
  if (!accessToken || !refreshToken) return;

  authStore.getState().actions.commitActiveSession(previous.activeSessionKey, {
    accessToken,
    refreshToken,
    hasPassword: previous.hasStoredCredentials,
  });
  authStore.getState().actions.setServerConnectionStatus(previous.serverConnectionStatus);
  if (previous.storedUserId) {
    scheduleAssistantSurfaceContent(previous.storedUserId, previous.activeLibraryId);
  }
};
