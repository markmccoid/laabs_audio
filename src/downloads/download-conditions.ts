import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { useAuthStore, type AuthState } from "../auth/auth-store";
import { canUseAudiobookshelfServer } from "../auth/server-connection";
import { useSettingsStore } from "../store/settings-store";
import type { DownloadBlockReason } from "./download-queue-runner";

/** Whether the device is on mobile data. Null until the first network report. */
export const networkKindStore = createStore<{ isCellular: boolean | null }>()(() => ({
  isCellular: null,
}));

type DownloadConditions = {
  auth: Pick<
    AuthState,
    | "status"
    | "storedUserId"
    | "activeLibraryUserKey"
    | "loginRequired"
    | "isOnline"
    | "serverConnectionStatus"
  >;
  isCellular: boolean | null;
  wifiOnly: boolean;
};

/**
 * The signed-in (or remembered) user whose downloads are shown and run. The
 * session's own user comes first because downloads use that session's token.
 */
export const resolveDownloadUserId = (
  auth: Pick<AuthState, "storedUserId" | "activeLibraryUserKey">,
) => auth.storedUserId?.trim() || auth.activeLibraryUserKey?.trim() || null;

export const resolveDownloadBlockReason = (
  item: { ownerUserId: string },
  { auth, isCellular, wifiOnly }: DownloadConditions,
): DownloadBlockReason | null => {
  if (auth.status === "hydrating") return "starting-up";
  if (resolveDownloadUserId(auth) !== item.ownerUserId) return "other-user";
  if (auth.status !== "authenticated" || auth.loginRequired) return "signed-out";
  if (!canUseAudiobookshelfServer(auth)) return "offline";
  if (wifiOnly && isCellular) return "waiting-for-wifi";
  return null;
};

export const useDownloadUserId = () => useAuthStore(resolveDownloadUserId);

/** Why the current user's queue is on hold, if it is. */
export const useDownloadBlockReason = () => {
  const isCellular = useStore(networkKindStore, (state) => state.isCellular);
  const wifiOnly = useSettingsStore((state) => state.downloadOnWifiOnly);
  return useAuthStore((auth) =>
    resolveDownloadBlockReason(
      { ownerUserId: resolveDownloadUserId(auth) ?? "" },
      { auth, isCellular, wifiOnly },
    ),
  );
};
