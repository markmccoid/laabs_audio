import type { DownloadProgress } from "./download-progress-store";
import { describeDownload } from "./download-status";

const running = { status: "downloading", failure: null } as const;
const progress: DownloadProgress = {
  phase: "downloading",
  percent: 50,
  receivedBytes: 50 * 1024 * 1024,
  totalBytes: 100 * 1024 * 1024,
  completedFiles: 1,
  totalFiles: 2,
};

describe("describeDownload", () => {
  it("gives the reason a book failed", () => {
    expect(
      describeDownload(
        { status: "failed", failure: { kind: "server", message: "Gone." } },
        undefined,
        "offline",
      ),
    ).toBe("Gone.");
  });

  it("says what a book is waiting for", () => {
    const queued = { status: "queued", failure: null } as const;
    expect(describeDownload(queued, undefined, null)).toBe("Waiting for its turn");
    expect(describeDownload(queued, undefined, "waiting-for-wifi")).toBe("Waiting for Wi-Fi");
    expect(describeDownload(running, progress, "offline")).toBe("Waiting for a connection");
  });

  it("counts files when the size is unknown", () => {
    expect(describeDownload(running, { ...progress, totalBytes: null }, null)).toBe(
      "1 of 2 files",
    );
    expect(describeDownload(running, progress, null)).toMatch(/50.* of .*100/);
  });
});
