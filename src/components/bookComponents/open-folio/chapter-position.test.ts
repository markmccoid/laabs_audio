import { resolveChapterPosition } from "./chapter-position";

const chapters = [
  { start: 0, end: 100, title: "Prologue" },
  { start: 100, end: 300, title: "Chapter 1" },
  { start: 300, end: 400, title: "  " },
];
const at = (progressSeconds: number, isInProgress = true) =>
  resolveChapterPosition({ chapters, progressSeconds, isInProgress });

describe("resolveChapterPosition", () => {
  it("places the listener inside the current chapter", () => {
    expect(at(25)).toEqual({
      eyebrow: "Chapter 1 of 3",
      title: "Prologue",
      current: { fraction: 0.25, remainingSeconds: 75 },
    });
  });

  it("does not print a second chapter number over a numbered title", () => {
    expect(at(100)).toMatchObject({ eyebrow: "Part 2 of 3", title: "Chapter 1" });
  });

  it("names an untitled chapter by its position", () => {
    expect(at(350)).toMatchObject({ eyebrow: "Chapter 3 of 3", title: "Chapter 3" });
  });

  it("does not count a book's only chapter", () => {
    expect(
      resolveChapterPosition({
        chapters: chapters.slice(0, 1),
        progressSeconds: 5,
        isInProgress: true,
      }).eyebrow,
    ).toBe("Now listening");
  });

  it("offers the chapter list when the book is not in progress or past the last chapter", () => {
    const browse = { eyebrow: "3 chapters", title: "Browse chapters", current: null };
    expect(at(0, false)).toEqual(browse);
    expect(at(400)).toEqual(browse);
  });

  it("handles books with one chapter or none", () => {
    expect(
      resolveChapterPosition({
        chapters: chapters.slice(0, 1),
        progressSeconds: 0,
        isInProgress: false,
      }).eyebrow,
    ).toBe("1 chapter");
    expect(
      resolveChapterPosition({ chapters: [], progressSeconds: 50, isInProgress: true }),
    ).toMatchObject({ eyebrow: "Contents", current: null });
  });
});
