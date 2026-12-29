import { computeBookPercent, planBookFiles } from "./book-download-plan";

const file = (filename: string, size?: number) => ({ ino: filename, metadata: { filename, size } });

describe("planBookFiles", () => {
  it("keeps names that are already unique, so earlier downloads are recognised", () => {
    expect(planBookFiles([file("01.mp3", 5), file("02.mp3")])).toMatchObject([
      { localFileName: "01.mp3", sizeBytes: 5 },
      { localFileName: "02.mp3", sizeBytes: null },
    ]);
  });

  it("gives same-named files from different disc folders their own file", () => {
    const names = planBookFiles([file("01.mp3"), file("02.mp3"), file("01.MP3")]).map(
      (planned) => planned.localFileName,
    );
    expect(names).toEqual(["001-01.mp3", "02.mp3", "003-01.MP3"]);
  });

  it("never collides with a name the server already uses", () => {
    const names = planBookFiles([file("01.mp3"), file("01.mp3"), file("001-01.mp3")]).map(
      (planned) => planned.localFileName,
    );
    expect(new Set(names).size).toBe(3);
  });

  it("cleans characters a file name cannot hold and names nameless files", () => {
    expect(
      planBookFiles([file("a/b: c #1.mp3"), { ino: "x" }]).map((planned) => planned.localFileName),
    ).toEqual(["a_b_ c _1.mp3", "track-2"]);
  });
});

describe("computeBookPercent", () => {
  it("weights by bytes when every size is known", () => {
    expect(
      computeBookPercent([
        { receivedBytes: 90, totalBytes: 90, completed: true },
        { receivedBytes: 0, totalBytes: 10, completed: false },
      ]),
    ).toBe(90);
  });

  it("falls back to counting files", () => {
    expect(
      computeBookPercent([
        { receivedBytes: 0, totalBytes: null, completed: true },
        { receivedBytes: 0, totalBytes: 10, completed: false },
      ]),
    ).toBe(50);
  });

  it("only reaches 100 when every file is done", () => {
    expect(computeBookPercent([{ receivedBytes: 10, totalBytes: 10, completed: false }])).toBe(99);
    expect(computeBookPercent([{ receivedBytes: 10, totalBytes: 10, completed: true }])).toBe(100);
  });
});
