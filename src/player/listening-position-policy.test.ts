import {
  hasUnsyncedListening,
  isAtListeningEnd,
  isStaleListeningPositionEvent,
  nativeResumeOverridesServer,
  resolveConfirmedLoadPosition,
  resolveNativeResumePosition,
  resolvePendingMarkUnreadPositionMs,
} from "./listening-position-policy";

describe("Listening Position ordering", () => {
  it("keeps a recovered native 45:00 rather than the requested 3:00", () => {
    expect(resolveConfirmedLoadPosition({ positionMs: 2_700_000 }, 180_000)).toBe(2_700_000);
  });
  it("accepts a confirmed intentional rewind", () => {
    expect(resolveConfirmedLoadPosition({ positionMs: 180_000 }, 2_700_000)).toBe(180_000);
    expect(isStaleListeningPositionEvent({ playbackGeneration: 4, positionRevision: 2, positionSequence: 20 }, { playbackGeneration: 4, positionRevision: 1, positionSequence: 21 })).toBe(true);
  });
  it("rejects an older player even if its position sequence is larger", () => {
    expect(isStaleListeningPositionEvent({ playbackGeneration: 5 }, { playbackGeneration: 4, positionSequence: 100 })).toBe(true);
  });
  it("resumes unsynced native evidence even behind old server progress", () => {
    expect(resolveNativeResumePosition({ fallbackPositionMs: 2_700_000, nativeResume: { positionMs: 180_000, positionRevision: 4, sequence: 9, syncedThroughSequence: 8 } })).toBe(180_000);
  });
  it("lets explicit pending unread supersede an old native checkpoint", () => {
    expect(resolveNativeResumePosition({ fallbackPositionMs: 2_700_000, nativeResume: { positionMs: 2_700_000, positionRevision: 4, sequence: 9, syncedThroughSequence: 8 }, pendingExplicitPositionMs: 0 })).toBe(0);
  });
  it("allows later server advancement after local progress is synced", () => {
    expect(resolveNativeResumePosition({ fallbackPositionMs: 2_800_000, nativeResume: { positionMs: 2_700_000, positionRevision: 4, sequence: 9, syncedThroughSequence: 9 } })).toBe(2_800_000);
  });
});

describe("isAtListeningEnd", () => {
  it("treats the final tolerance window and beyond as the end", () => {
    expect(isAtListeningEnd({ positionMs: 97_000, durationMs: 100_000 })).toBe(true);
    expect(isAtListeningEnd({ positionMs: 100_000, durationMs: 100_000 })).toBe(true);
    expect(isAtListeningEnd({ positionMs: 96_999, durationMs: 100_000 })).toBe(false);
  });
  it("never reports the end for an unknown duration", () => {
    expect(isAtListeningEnd({ positionMs: 0, durationMs: 0 })).toBe(false);
  });
});

describe("hasUnsyncedListening", () => {
  const record = { positionMs: 0, positionRevision: 0, sequence: 2, syncedThroughSequence: 0 };

  it("ignores a book an older build loaded but never played", () => {
    expect(hasUnsyncedListening(record)).toBe(false);
    expect(resolveNativeResumePosition({ fallbackPositionMs: 142_000, nativeResume: record })).toBe(142_000);
  });

  it("keeps offline listening and deliberate moves back to the start", () => {
    expect(hasUnsyncedListening({ ...record, positionMs: 30_000 })).toBe(true);
    expect(hasUnsyncedListening({ ...record, positionRevision: 1 })).toBe(true);
  });

  it("is false once the latest save is synced", () => {
    expect(hasUnsyncedListening({ ...record, positionMs: 30_000, syncedThroughSequence: 2 })).toBe(false);
  });
});

describe("nativeResumeOverridesServer", () => {
  const synced = { positionMs: 60_000, positionRevision: 2, sequence: 4, syncedThroughSequence: 4 };
  const unsynced = { positionMs: 60_000, positionRevision: 2, sequence: 5, syncedThroughSequence: 4 };

  it("matches when resolveNativeResumePosition ignores the fallback", () => {
    for (const fallbackPositionMs of [0, 30_000, 900_000]) {
      expect(nativeResumeOverridesServer(unsynced)).toBe(true);
      expect(resolveNativeResumePosition({
        fallbackPositionMs, nativeResume: unsynced,
      })).toBe(unsynced.positionMs);
      expect(nativeResumeOverridesServer(synced, 0)).toBe(true);
      expect(resolveNativeResumePosition({
        fallbackPositionMs, nativeResume: synced, pendingExplicitPositionMs: 0,
      })).toBe(0);
    }
  });

  it("still waits for the server when native evidence is synced or missing", () => {
    expect(nativeResumeOverridesServer(synced)).toBe(false);
    expect(nativeResumeOverridesServer(null)).toBe(false);
    expect(nativeResumeOverridesServer(null, 0)).toBe(false);
  });

  it("resolves pending mark_unread only when newer than the native checkpoint", () => {
    expect(resolvePendingMarkUnreadPositionMs({ committedAt: 100 }, { intentKind: "mark_unread", updatedAt: 200 })).toBe(0);
    expect(resolvePendingMarkUnreadPositionMs({ committedAt: 200 }, { intentKind: "mark_unread", updatedAt: 200 })).toBeNull();
    expect(resolvePendingMarkUnreadPositionMs({ committedAt: 100 }, { intentKind: "position_sample", updatedAt: 200 })).toBeNull();
    expect(resolvePendingMarkUnreadPositionMs(null, { intentKind: "mark_unread", updatedAt: 200 })).toBeNull();
  });
});
