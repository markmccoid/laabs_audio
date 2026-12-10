import { directPlayMimeTypes } from "./playback-api";

jest.mock("./abs-client", () => ({ absClient: { post: jest.fn() } }));

describe("directPlayMimeTypes", () => {
  it("keeps the formats every platform direct-plays", () => {
    for (const os of ["ios", "android", "web"]) {
      expect(directPlayMimeTypes(os)).toEqual(
        expect.arrayContaining(["audio/flac", "audio/mpeg", "audio/mp4"]),
      );
    }
  });

  it("adds Ogg/WebM only where ExoPlayer plays them", () => {
    expect(directPlayMimeTypes("android")).toEqual(expect.arrayContaining(["audio/ogg", "audio/webm"]));
    expect(directPlayMimeTypes("ios")).not.toContain("audio/ogg");
  });

  it("never offers raw ADTS AAC, which neither player seeks reliably", () => {
    expect(directPlayMimeTypes("ios")).not.toContain("audio/aac");
    expect(directPlayMimeTypes("android")).not.toContain("audio/aac");
  });
});
