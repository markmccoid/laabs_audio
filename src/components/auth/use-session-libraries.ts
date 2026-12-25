import { librariesApi } from "@/api/libraries-api";
import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { useAuthStore } from "@/auth/auth-store";
import { fetchInactiveSessionLibraries, SessionSignInNeededError } from "@/auth/session-libraries";
import { useSignInSwitchStore } from "@/auth/sign-in-switch-store";
import { queryKeys } from "@/query/query-keys";
import type { Library } from "@/types/absTypes";
import { useQuery } from "@tanstack/react-query";

const EMPTY_LIBRARIES: Library[] = [];
const INACTIVE_STALE_MS = 5 * 60 * 1000;

export type SessionLibrariesStatus =
  | "loading"
  | "ready"
  | "offline"
  | "unreachable"
  | "signInNeeded";

/**
 * The Libraries of any sign-in, active or not, so one can be picked before switching to it.
 * Listing an inactive sign-in's Libraries never makes it active.
 */
export const useSessionLibraries = (
  session: RememberedSessionRecord,
  { signInNeeded = false }: { signInNeeded?: boolean } = {},
) => {
  const isActive = useAuthStore((state) => state.activeSessionKey === session.key);
  const isAuthenticated = useAuthStore((state) => state.status === "authenticated");
  const isOffline = useAuthStore((state) => state.isOnline === false);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const isSwitching = useSignInSwitchStore((state) => state.pending !== null);
  const usesActiveSession = isActive && isAuthenticated;

  const query = useQuery({
    queryKey: queryKeys.libraries(session.userId),
    queryFn: () =>
      usesActiveSession ? librariesApi.getAll() : fetchInactiveSessionLibraries(session),
    // A switch may be using this sign-in's tokens, so never start a request during one.
    enabled: !signInNeeded && !isOffline && !isSwitching && (!isActive || isAuthenticated),
    staleTime: INACTIVE_STALE_MS,
    retry: false,
    ...(usesActiveSession ? { meta: { persist: true } } : {}),
  });

  const libraries = query.data?.libraries ?? EMPTY_LIBRARIES;
  const status: SessionLibrariesStatus =
    signInNeeded || query.error instanceof SessionSignInNeededError
      ? "signInNeeded"
      : libraries.length > 0 || query.isSuccess
        ? "ready"
        : isOffline
          ? "offline"
          : query.isError && !query.isFetching
            ? "unreachable"
            : "loading";

  return {
    libraries,
    status,
    /** The Library in use when active, or the one this sign-in was last on. */
    currentLibraryId: usesActiveSession ? activeLibraryId : session.activeLibraryId,
    refetch: () => void query.refetch(),
  };
};
