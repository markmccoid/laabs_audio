import { getRootStack, resolveTabsLocation } from "./tabs-location";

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
    ["(home)", "home", true],
    ["library", "library", true],
    ["search", "search", true],
    ["settings", "home", false],
  ])("opens book pages from %s in %s", (tab, routeSource, isBookTab) => {
    expect(resolveTabsLocation(rootRoutes(tab, { name: "index" }))).toEqual({
      routeSource,
      isBookTab,
      visibleLibraryItemId: undefined,
    });
  });

  it("finds the book page under the player, but not an episode page", () => {
    const params = { libraryItemId: "book-1" };
    expect(
      resolveTabsLocation(rootRoutes("search", { name: "[libraryItemId]", params })),
    ).toEqual({ routeSource: "search", isBookTab: true, visibleLibraryItemId: "book-1" });
    expect(
      resolveTabsLocation(rootRoutes("search", { name: "episode-detail", params }))
        .visibleLibraryItemId,
    ).toBeUndefined();
  });

  it("falls back to Home when the tabs have not mounted yet", () => {
    expect(resolveTabsLocation([{ name: "main-player" }]).routeSource).toBe("home");
    expect(resolveTabsLocation([{ name: "(tabs)" }]).routeSource).toBe("home");
  });

  it("looks inside Expo Router's own root route", () => {
    const routes = [{ name: "(tabs)" }, { name: "download-queue" }];
    const stack = { key: "stack-1", routes };
    expect(getRootStack({ key: "root", routes: [{ name: "__root", state: stack }] })).toEqual(stack);
    expect(getRootStack(stack)).toEqual(stack);
    expect(getRootStack(undefined).routes).toEqual([]);
  });
});
