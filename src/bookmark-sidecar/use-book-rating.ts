import { useAuthStore } from "@/auth/auth-store";
import { useEffect, useRef } from "react";
import { useJournalSidecarStore } from "./journal-sidecar-store";
import { bookRatingStars } from "./book-rating-scale";
import { setBookRating, syncBookJournal } from "./journal-sync";
import type { SidecarItemInfo } from "./sidecar-format";

/**
 * A book's 1–5 star rating from its Journal Sidecar. Pulls when the book changes;
 * `setRating(null)` clears it. `support` is "unsupported" when the LAABS
 * Companion predates journals.
 */
export const useBookRating = (libraryItemId: string | null | undefined, item?: SidecarItemInfo) => {
  const userKey = useAuthStore((state) => state.storedUserId?.trim() || null);
  const sessionKey = useAuthStore((state) => state.activeSessionKey);
  const rating = useJournalSidecarStore((state) =>
    userKey && libraryItemId ? (state.entriesByUser[userKey]?.[libraryItemId]?.rating ?? null) : null,
  );
  const support = useJournalSidecarStore((state) =>
    sessionKey ? (state.supportBySession[sessionKey] ?? "unknown") : "unknown",
  );
  const itemRef = useRef(item);
  itemRef.current = item;

  useEffect(() => {
    if (libraryItemId) void syncBookJournal(libraryItemId, itemRef.current);
  }, [libraryItemId, userKey]);

  return {
    value: bookRatingStars(rating),
    support,
    setRating: (value: number | null) => {
      if (libraryItemId) setBookRating(libraryItemId, value, itemRef.current);
    },
  };
};
