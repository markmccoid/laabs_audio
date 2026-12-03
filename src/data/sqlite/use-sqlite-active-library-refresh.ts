import { useEffect } from "react";
import { useActiveLibraryExperience } from "@/auth/active-library-experience";
import { useAuthStore } from "@/auth/auth-store";
import { queryClient } from "@/query/query-client";
import {
  getStartupPresentationState,
  runAfterStartupPresentation,
} from "@/utils/startup-presentation";
import { sqliteRefreshCoordinator } from "./refresh-coordinator";
import { sqliteSearchRepository } from "./search-repository";

export const useSqliteActiveLibraryRefresh = () => {
  const status = useAuthStore((state) => state.status);
  const activeLibraryUserKey = useAuthStore((state) => state.activeLibraryUserKey);
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const experience = useActiveLibraryExperience();

  useEffect(() => {
    void sqliteSearchRepository.initialize().catch((error) => {
      console.warn("[sqlite] initialization failed", error);
    });
  }, []);

  useEffect(() => {
    if (
      status !== "authenticated" ||
      experience !== "book" ||
      !activeLibraryUserKey ||
      !activeLibraryId
    ) {
      return;
    }

    const refresh = () => {
      void sqliteRefreshCoordinator
        .refreshActiveLibrary(
          { userId: activeLibraryUserKey, libraryId: activeLibraryId },
          { queryClient },
        )
        .catch((error) => {
          console.warn("[sqlite] active library refresh failed", error);
        });
    };
    // Library/session switches after startup refresh immediately, as before. Only the cold-start
    // refresh waits, so Home reads its shelves before network work and SQLite writes begin.
    if (getStartupPresentationState().hasPresentedInitialContent) {
      refresh();
      return;
    }
    const task = runAfterStartupPresentation(refresh);
    return () => task.cancel();
  }, [activeLibraryId, activeLibraryUserKey, experience, status]);
};
