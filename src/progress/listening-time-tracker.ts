/**
 * Listening time not yet reported to Audiobookshelf, in real (wall-clock) time.
 *
 * ABS treats `timeListened` on `/api/session/:id/sync` and `/close` as a delta: the server
 * adds it to the session's running total (`timeListening += timeListened`) and builds the
 * user's listening stats from that. Its own web client counts wall-clock seconds while
 * playing, independent of playback rate. So this tracker:
 *   - converts book-position advance into real time by dividing by the playback rate
 *     (at 2x, 10 minutes of book is 5 minutes of listening), and
 *   - only ever reports time that has not been reported yet: a snapshot is subtracted
 *     once the server has accepted it, so a failed sync carries its time forward.
 */

/** Book-position jumps larger than this between status ticks are seeks, not listening. */
export const MAX_LISTEN_POSITION_DELTA_MS = 5000;

export type ListeningTimeSnapshot = {
  /** Whole seconds to send as `timeListened`. */
  seconds: number;
  /** The tracker generation the snapshot was taken in; a reset invalidates it. */
  generation: number;
};

const normalizeRate = (rate: number | null | undefined) =>
  typeof rate === "number" && Number.isFinite(rate) && rate > 0 ? rate : 1;

export class ListeningTimeTracker {
  private unsentMs = 0;
  private generation = 0;

  /** Record that the book position advanced by `positionDeltaMs` while playing at `rate`. */
  recordPositionAdvance(positionDeltaMs: number, rate: number | null | undefined) {
    if (!(positionDeltaMs > 0) || positionDeltaMs > MAX_LISTEN_POSITION_DELTA_MS) return;
    this.unsentMs += positionDeltaMs / normalizeRate(rate);
  }

  /** Discard all unsent time (new playback session, or the session ended). */
  reset() {
    this.unsentMs = 0;
    this.generation += 1;
  }

  /** Capture the unsent time to send; pair with `markDelivered` once the server accepts it. */
  snapshot(): ListeningTimeSnapshot {
    return {
      seconds: Math.max(0, Math.floor(this.unsentMs / 1000)),
      generation: this.generation,
    };
  }

  /**
   * Remove the snapshot's time from the unsent total. Time recorded after the snapshot is
   * kept, as is the sub-second remainder. A snapshot from before a reset is ignored.
   */
  markDelivered(snapshot: ListeningTimeSnapshot) {
    if (snapshot.generation !== this.generation) return;
    this.unsentMs = Math.max(0, this.unsentMs - snapshot.seconds * 1000);
  }

  get unsentSeconds() {
    return Math.max(0, Math.floor(this.unsentMs / 1000));
  }
}
