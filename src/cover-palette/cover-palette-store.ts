// Swatch cache + extraction queue. Swatches are theme-independent, so one entry
// serves light and dark; useCoverPalette shapes them per theme.

import { authStore } from "@/auth/auth-store";
import { resolveCoverImageCandidates } from "@/components/images/cover-image";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { CoverPaletteModule } from "@/native/cover-palette/CoverPaletteModule";
import { settingsStore } from "@/store/settings-store";
import { Image } from "expo-image";
import { createMMKV } from "react-native-mmkv";
import { extractSwatches, parseSwatches, serializeSwatches, type Swatch } from "./palette";

export type CoverPaletteInput = {
  libraryItemId?: string | null;
  coverUri?: string | null;
  localCoverUri?: string | null;
};

type ResolvedRequest = { key: string; sources: string[] };

// Bump when extraction changes so stale swatches are recomputed.
const CACHE_VERSION = "v1";
const SAMPLE_SIZE = 32;
const MAX_CONCURRENT = 2;

const storage = createMMKV({ id: "cover-palette" });

/** undefined = not known yet; null = extraction failed (see forgetFailedCoverPalette). */
const memory = new Map<string, Swatch[] | null>();
const listeners = new Set<() => void>();
const pending = new Set<string>();
const queue: { key: string; sources: string[] }[] = [];
let running = 0;

const notify = () => listeners.forEach((listener) => listener());

export const subscribeCoverPalettes = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Synchronous read (memory, then MMKV). Stable references for useSyncExternalStore. */
export const getCachedSwatches = (key: string | null): Swatch[] | null | undefined => {
  if (!key) return undefined;
  if (memory.has(key)) return memory.get(key);
  const stored = parseSwatches(storage.getString(key));
  if (stored) memory.set(key, stored);
  return stored ?? undefined;
};

/** Sources follow what CoverImage would show: local file first, then remote. */
export const resolveCoverPaletteRequest = (
  input: CoverPaletteInput,
  auth: { accessToken: string | null; serverUrl: string | null; preferTokened: boolean },
): ResolvedRequest | null => {
  const candidates = resolveCoverImageCandidates({
    accessToken: auth.accessToken,
    serverUrl: auth.serverUrl,
    libraryItemId: input.libraryItemId ?? undefined,
    coverUri: input.coverUri,
    localCoverUri: input.localCoverUri,
    variant: "thumb",
  });
  const identity = candidates.localUri ?? candidates.tokenlessRemoteUri;
  if (!identity) return null;

  const remote = auth.preferTokened
    ? [candidates.tokenedRemoteUri, candidates.tokenlessRemoteUri]
    : [candidates.tokenlessRemoteUri, candidates.tokenedRemoteUri];
  const sources = [candidates.localUri, ...remote].filter(
    (uri, index, all): uri is string => Boolean(uri) && all.indexOf(uri) === index,
  );

  // Server books key on their id alone (shelves show the thumbnail URL, detail the
  // full one; both are the same cover). Imported covers can be replaced by the user,
  // so their key includes the local file.
  const id = input.libraryItemId;
  const key = !id
    ? identity
    : isImportedAudiobookId(id)
      ? `${id}|${candidates.localUri ?? ""}`
      : id;
  return { key: `${CACHE_VERSION}|${key}`, sources };
};

const isRemote = (uri: string) => /^https?:/i.test(uri);

/** expo-image's disk copy of a remote cover, so offline/no-refetch extraction works. */
const cachedFileFor = async (uri: string) => {
  try {
    return (await Image.getCachePathAsync(uri)) ?? null;
  } catch {
    return null;
  }
};

const extract = async (sources: string[]): Promise<Swatch[] | null> => {
  const module = CoverPaletteModule;
  if (!module) return null;

  const ordered: string[] = [];
  for (const uri of sources) {
    if (isRemote(uri)) {
      const file = await cachedFileFor(uri);
      if (file) ordered.push(file);
    }
  }
  ordered.push(...sources);

  for (const uri of ordered) {
    try {
      const pixels = await module.samplePixels(uri, SAMPLE_SIZE);
      const swatches = extractSwatches(pixels);
      if (swatches.length > 0) return swatches;
    } catch {
      // Try the next source (e.g. tokenless URL rejected, cached file evicted).
    }
  }
  return null;
};

const pump = () => {
  while (running < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    running += 1;
    void extract(job.sources)
      .then((swatches) => {
        memory.set(job.key, swatches);
        if (swatches) storage.set(job.key, serializeSwatches(swatches));
      })
      .catch(() => {
        memory.set(job.key, null);
      })
      .finally(() => {
        running -= 1;
        pending.delete(job.key);
        notify();
        pump();
      });
  }
};

export const requestCoverPalette = (request: ResolvedRequest | null, priority = false) => {
  if (!request || !CoverPaletteModule) return;
  if (getCachedSwatches(request.key) !== undefined || pending.has(request.key)) return;
  pending.add(request.key);
  if (priority) queue.unshift(request);
  else queue.push(request);
  pump();
};

/** Clears a failed extraction so mounted covers ask for their colors again. */
export const forgetFailedCoverPalette = (key: string) => {
  if (memory.get(key) !== null) return;
  memory.delete(key);
  notify();
};

const currentAuth = () => {
  const { accessToken, serverUrl } = authStore.getState();
  return {
    accessToken,
    serverUrl,
    preferTokened: settingsStore.getState().useTokenWithCoverImages,
  };
};

/** Names a cover's cached colors, so another screen can show them without the cover itself. */
export const getCoverPaletteKey = (input: CoverPaletteInput) =>
  resolveCoverPaletteRequest(input, currentAuth())?.key;

/**
 * Starts extraction ahead of navigation (e.g. on press-in of a cover) so the
 * colors are usually ready before the zoom transition finishes.
 */
export const prefetchCoverPalette = (input: CoverPaletteInput) => {
  requestCoverPalette(resolveCoverPaletteRequest(input, currentAuth()), true);
};
