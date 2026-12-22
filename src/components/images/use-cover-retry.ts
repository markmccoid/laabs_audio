import { authStore } from "@/auth/auth-store";
import { playbackStore } from "@/player/playback-store";
import { useEffect, useRef } from "react";

/** Few on purpose: a book without a cover fails every time. */
export const COVER_RETRY_DELAYS_MS = [5_000, 20_000, 60_000];
/** Lets the audio settle before a cover shares its connection. */
export const COVER_RETRY_AFTER_AUDIO_STARTS_MS = 2_000;
export const COVER_RETRY_AFTER_ONLINE_MS = 1_000;
const PREPARING_RECHECK_MS = 5_000;

/**
 * Retries a remote cover (or its colors) after a failed download. A slow connection busy with
 * starting audio can time a cover out, so retries wait for playback preparation to finish, and
 * audio starting or the network returning triggers another try even after the timed ones ran out.
 *
 * `key` identifies the cover; null means there is nothing worth retrying.
 */
export const useCoverRetry = (key: string | null, failed: boolean, retry: () => void) => {
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  }, [retry]);
  const attemptsRef = useRef<{ key: string | null; count: number }>({ key: null, count: 0 });

  useEffect(() => {
    if (!key || !failed) return;
    if (attemptsRef.current.key !== key) attemptsRef.current = { key, count: 0 };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delayMs: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // The online subscription below schedules the next try.
        if (authStore.getState().isOnline === false) return;
        if (playbackStore.getState().isPreparingPlayback) {
          schedule(PREPARING_RECHECK_MS);
          return;
        }
        attemptsRef.current.count += 1;
        retryRef.current();
      }, delayMs);
    };

    const delayMs = COVER_RETRY_DELAYS_MS[attemptsRef.current.count];
    if (delayMs !== undefined) schedule(delayMs);
    const stopPlayback = playbackStore.subscribe((state, previous) => {
      if (state.playbackState === "playing" && previous.playbackState !== "playing") {
        schedule(COVER_RETRY_AFTER_AUDIO_STARTS_MS);
      }
    });
    const stopNetwork = authStore.subscribe((state, previous) => {
      if (state.isOnline && previous.isOnline === false) {
        attemptsRef.current.count = 0;
        schedule(COVER_RETRY_AFTER_ONLINE_MS);
      }
    });
    return () => {
      clearTimeout(timer);
      stopPlayback();
      stopNetwork();
    };
  }, [failed, key]);
};
