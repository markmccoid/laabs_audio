import { getSessionDisplayName, type RememberedSessionRecord } from "@/auth/auth-storage";
import type { SFSymbol } from "expo-symbols";

export type ServerProtocol = "https://" | "http://";

/** The scheme is chosen with the protocol toggle, so the host field never holds one. */
export const splitServerUrl = (value: string): { protocol: ServerProtocol; host: string } => {
  const match = value.trim().match(/^(https?):\/\/(.*)$/i);
  if (!match) return { protocol: "https://", host: value.trim() };
  return {
    protocol: match[1].toLowerCase() === "http" ? "http://" : "https://",
    host: match[2],
  };
};

export const buildServerUrl = (protocol: ServerProtocol, host: string) => {
  const trimmedHost = host.trim();
  return trimmedHost ? `${protocol}${trimmedHost}` : "";
};

export const getServerHost = (serverUrl: string) =>
  splitServerUrl(serverUrl).host.replace(/\/+$/, "");

/** One or two letters for a monogram. */
export const getSignInInitials = (session: RememberedSessionRecord) => {
  const words = getSessionDisplayName(session).split(/[\s@._-]+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[1]].map((word) => word[0]) : [words[0]?.[0]];
  return letters.filter(Boolean).join("").toUpperCase() || "?";
};

export const getLibrarySymbol = (mediaType: string | null | undefined): SFSymbol =>
  mediaType?.trim().toLowerCase() === "podcast" ? "mic.fill" : "books.vertical.fill";

export const getLibraryKind = (mediaType: string | null | undefined) =>
  mediaType?.trim().toLowerCase() === "podcast" ? "Podcasts" : "Audiobooks";
