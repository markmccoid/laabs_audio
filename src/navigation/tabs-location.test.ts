import { resolveTabsLocation } from "./tabs-location";

const rootRoutes = (tab: string, page: { name: string; params?: object }) => [
  {
    name: "(tabs)",
    state: {
      index: 1,
      routes: [{ name: "settings" }, { name: tab, state: { index: 0, routes: [page] } }],
    },
  },
  { name: "main-player" },
];

describe("resolveTabsLocation", () => {
  it.each([
    ["(home)", "home"],
    ["library", "library"],
    ["search", "search"],
    ["settings", "home"],
  ])("opens book pages from %s in %s", (tab, routeSource) => {
    expect(resolveTabsLocation(rootRoutes(tab, { name: "index" }))).toEqual({
      routeSource,
      visibleLibraryItemId: undefined,
    });
  });

  it("finds the book page under the player, but not an episode page", () => {
    const params = { libraryItemId: "book-1" };
    expect(
      resolveTabsLocation(rootRoutes("search", { name: "[libraryItemId]", params })),
    ).toEqual({ routeSource: "search", visibleLibraryItemId: "book-1" });
    expect(
      resolveTabsLocation(rootRoutes("search", { name: "episode-detail", params }))
        .visibleLibraryItemId,
    ).toBeUndefined();
  });

  it("falls back to Home when the tabs have not mounted yet", () => {
    expect(resolveTabsLocation([{ name: "main-player" }]).routeSource).toBe("home");
    expect(resolveTabsLocation([{ name: "(tabs)" }]).routeSource).toBe("home");
  });
});
