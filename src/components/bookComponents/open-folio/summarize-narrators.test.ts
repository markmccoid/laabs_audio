import { formatCredits, summarizeNarrators } from "./summarize-narrators";

describe("summarizeNarrators", () => {
  it("names one or two narrators", () => {
    expect(summarizeNarrators(" Stephen Fry ")).toBe("Stephen Fry");
    expect(summarizeNarrators("A, B")).toBe("A, B");
  });

  it("counts the rest of a longer list", () => {
    expect(summarizeNarrators("A, B, C, D, E")).toBe("A and 4 more");
  });
});

describe("formatCredits", () => {
  it("keeps short credits on one line", () => {
    expect(formatCredits("Hugh Laurie, B, C", "26h 40m")).toBe(
      "Read by Hugh Laurie and 2 more  ·  26h 40m",
    );
  });

  it("gives the duration its own line when the names are long", () => {
    expect(formatCredits("Bartholomew Featherstone, Alexandria Montgomery", "9h")).toBe(
      "Read by Bartholomew Featherstone, Alexandria Montgomery\n9h",
    );
  });

  it("leaves out what is missing", () => {
    expect(formatCredits(null, "9h")).toBe("9h");
    expect(formatCredits(" ", null)).toBe("");
  });
});
