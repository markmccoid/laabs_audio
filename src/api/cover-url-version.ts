export const versionCoverUrl = (
  uri: string,
  version: string | number | null | undefined,
) => {
  if (version === null || version === undefined) return uri;

  const encodedVersion = encodeURIComponent(String(version));
  const versionedExistingUri = uri.replace(/([?&])v=[^&]*/, `$1v=${encodedVersion}`);
  if (versionedExistingUri !== uri) return versionedExistingUri;

  return `${uri}${uri.includes("?") ? "&" : "?"}v=${encodedVersion}`;
};

/** Read the `v=` cache-busting version written by `versionCoverUrl`, if present. */
export const parseCoverVersion = (uri: string): string | null => {
  const query = uri.split("#", 1)[0].split("?")[1];
  if (!query) return null;
  for (const part of query.split("&")) {
    const [key, value] = part.split("=");
    if (key === "v" && value) {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
};
