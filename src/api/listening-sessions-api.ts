import { absClient } from "./abs-client";

/** The parts of an Audiobookshelf playback session that listening stats use. */
export type ServerListeningSession = {
  id: string;
  libraryId?: string | null;
  /** Missing on sessions saved by old servers. */
  libraryItemId?: string | null;
  episodeId?: string | null;
  mediaType?: string | null;
  mediaMetadata?: {
    authors?: { name?: string | null }[] | null;
    narrators?: string[] | null;
    genres?: string[] | null;
  } | null;
  displayTitle?: string | null;
  displayAuthor?: string | null;
  duration?: number | null;
  playMethod?: number | null;
  deviceInfo?: {
    clientName?: string | null;
    deviceName?: string | null;
    model?: string | null;
    browserName?: string | null;
    osName?: string | null;
  } | null;
  timeListening?: number | null;
  startTime?: number | null;
  currentTime?: number | null;
  startedAt: number;
  updatedAt: number;
};

export type ServerListeningSessionsPage = {
  total: number;
  numPages: number;
  page: number;
  itemsPerPage: number;
  sessions: ServerListeningSession[];
};

export type LocalSessionUpload = {
  id: string;
  libraryItemId: string;
  episodeId: string | null;
  mediaType: "book" | "podcast";
  displayTitle: string;
  displayAuthor: string;
  duration: number;
  playMethod: number;
  mediaPlayer: string;
  date: string;
  dayOfWeek: string;
  timeListening: number;
  startTime: number;
  currentTime: number;
  startedAt: number;
  updatedAt: number;
};

export type LocalSessionUploadResult = {
  id: string;
  success: boolean;
  statusCode?: number;
  error?: string;
};

const pageQuery = (page: number, itemsPerPage: number) =>
  `page=${page}&itemsPerPage=${itemsPerPage}`;

export const listeningSessionsApi = {
  /** The user's sessions for every item, latest `updatedAt` first. Pages start at 0. */
  getAll(page: number, itemsPerPage: number, signal?: AbortSignal) {
    return absClient.get<ServerListeningSessionsPage>(
      `/api/me/listening-sessions?${pageQuery(page, itemsPerPage)}`,
      { signal },
    );
  },

  getForItem(libraryItemId: string, page: number, itemsPerPage: number, signal?: AbortSignal) {
    return absClient.get<ServerListeningSessionsPage>(
      `/api/me/item/listening-sessions/${libraryItemId}?${pageQuery(page, itemsPerPage)}`,
      { signal },
    );
  },

  uploadLocal(sessions: LocalSessionUpload[], deviceInfo: Record<string, unknown>) {
    return absClient.post<{ results?: LocalSessionUploadResult[] }>("/api/session/local-all", {
      sessions,
      deviceInfo,
    });
  },
};
