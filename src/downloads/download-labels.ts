import type { DownloadBlockReason } from "./download-queue-runner";

export const DOWNLOAD_BLOCK_LABELS: Record<DownloadBlockReason, string> = {
  "starting-up": "Waiting to start",
  "signed-out": "Waiting for you to sign in",
  "other-user": "Waiting for you to sign in",
  offline: "Waiting for a connection",
  "waiting-for-wifi": "Waiting for Wi-Fi",
};
