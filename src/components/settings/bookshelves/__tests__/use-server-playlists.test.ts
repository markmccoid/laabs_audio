import { queryKeys } from "@/query/query-keys";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createElement } from "react";
import { Alert } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useServerPlaylists } from "../use-server-playlists";

jest.mock("@/auth/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({ activeLibraryId: "lib", activeLibraryUserKey: "user" }),
}));

const queryKey = queryKeys.libraryPlaylists("user", "lib");
const playlist = (id: string, name: string) => ({ id, name });

describe("useServerPlaylists", () => {
  let client: QueryClient;
  let renderer: ReactTestRenderer;
  let server: ReturnType<typeof useServerPlaylists>;
  const loadPlaylists = jest.fn();

  const Harness = () => {
    // Home's own query, which is what gets loaded again.
    useQuery({ queryKey, queryFn: loadPlaylists, staleTime: Infinity });
    server = useServerPlaylists();
    return null;
  };

  beforeEach(async () => {
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    client.setQueryData(queryKey, []);
    await act(async () => {
      renderer = create(createElement(QueryClientProvider, { client }, createElement(Harness)));
    });
  });

  afterEach(() => {
    act(() => renderer.unmount());
    client.clear();
    jest.restoreAllMocks();
    loadPlaylists.mockReset();
  });

  const canCreate = async (name: string) => {
    let result: boolean | undefined;
    await act(async () => {
      result = await server.canCreatePlaylistNamed(name);
    });
    return result;
  };

  it("finds a same-named playlist that was made on the server since the last load", async () => {
    loadPlaylists.mockResolvedValue([playlist("1", "Next Up")]);
    expect(await canCreate("next up")).toBe(false);
    expect(Alert.alert).toHaveBeenCalledWith(
      "Playlist already exists",
      expect.stringContaining("“Next Up”"),
    );
  });

  it("allows a name no playlist has", async () => {
    loadPlaylists.mockResolvedValue([playlist("1", "Next Up")]);
    expect(await canCreate("Bedtime")).toBe(true);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it("doesn't allow a playlist it can't check", async () => {
    loadPlaylists.mockRejectedValue(new Error("offline"));
    expect(await canCreate("Bedtime")).toBe(false);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });
});
