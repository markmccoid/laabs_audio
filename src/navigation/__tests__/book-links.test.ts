import { getBookDetailHref, getBookDetailRouteSource } from "../book-links";

jest.mock("expo-linking", () => ({ createURL: (path: string) => path, parse: () => ({}) }));

describe("book page route source", () => {
  it.each([
    [["(tabs)", "(home)", "[libraryItemId]"], "home"],
    [["(tabs)", "search", "[libraryItemId]"], "search"],
    [["(tabs)", "library", "[libraryItemId]"], "library"],
    [["up-next", "[libraryItemId]"], "up-next"],
  ])("reads %j as %s", (segments, source) => {
    expect(getBookDetailRouteSource(segments)).toBe(source);
  });

  it("keeps a book opened from Up Next inside the sheet", () => {
    expect(getBookDetailHref("a", { routeSource: "up-next" })).toMatchObject({
      pathname: "/up-next/[libraryItemId]",
      params: { libraryItemId: "a" },
    });
  });
});
