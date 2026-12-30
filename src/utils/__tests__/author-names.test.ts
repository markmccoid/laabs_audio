import { splitAuthorNames } from "../author-names";

describe("splitAuthorNames", () => {
  it.each([
    ["Gary Lachman", ["Gary Lachman"]],
    ["Terry Pratchett, Neil Gaiman", ["Terry Pratchett", "Neil Gaiman"]],
    ["Martin Luther King, Jr., Clayborne Carson", ["Martin Luther King, Jr.", "Clayborne Carson"]],
    ["Mark Hyman, M.D.", ["Mark Hyman, M.D."]],
    ["A, A", ["A"]],
    ["  ", []],
    [null, []],
  ])("splits %p", (author, expected) => {
    expect(splitAuthorNames(author)).toEqual(expected);
  });
});
