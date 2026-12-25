import { persistQueryClientRestore } from "@tanstack/react-query-persist-client";
import { dehydrate, QueryClient } from "@tanstack/react-query";
import { mmkvQueryPersister } from "../store/mmkv-query-persister";
import { queryClient } from "./query-client";
import { queryKeys } from "./query-keys";
import { savedQueriesPersister } from "./saved-queries-persister";

jest.mock("react-native-mmkv", () => ({
  createMMKV: () => {
    const values = new Map<string, string>();
    return {
      getString: (key: string) => values.get(key),
      set: (key: string, value: string) => values.set(key, value),
      remove: (key: string) => values.delete(key),
    };
  },
}));

const queryKey = queryKeys.userServerState("listener");
const SAVED_AT = 1_000;
const progress = (libraryItemId: string, currentTime: number, lastUpdate: number) => ({
  libraryItemId,
  currentTime,
  lastUpdate,
});
const save = (data: object) => {
  const phone = new QueryClient();
  phone.setQueryData(queryKey, data, { updatedAt: SAVED_AT });
  void mmkvQueryPersister.persistClient({
    timestamp: SAVED_AT,
    buster: "",
    clientState: dehydrate(phone),
  });
  phone.clear();
};
const openPhoneUi = () =>
  persistQueryClientRestore({ queryClient, persister: savedQueriesPersister, maxAge: Infinity });
const loaded = () => queryClient.getQueryData<any>(queryKey);

describe("savedQueriesPersister", () => {
  beforeEach(() => {
    queryClient.clear();
    void mmkvQueryPersister.removeClient();
    save({
      userId: "listener",
      progressByLibraryItemId: { a: progress("a", 10, 1), b: progress("b", 20, 1) },
      bookmarksByLibraryItemId: { a: [{ time: 5, title: "Saved" }] },
      favoriteByLibraryItemId: { b: true },
    });
  });
  afterEach(() => queryClient.clear());

  it("restores as usual when nothing was changed before the phone UI opened", async () => {
    await openPhoneUi();
    expect(loaded().progressByLibraryItemId.b.currentTime).toBe(20);
  });

  it("keeps every saved book, and the newer position from the car", async () => {
    queryClient.setQueryData(queryKey, {
      userId: "listener",
      progressByLibraryItemId: { a: progress("a", 50, 2) },
      bookmarksByLibraryItemId: { a: [{ time: 40, title: "From the car" }] },
      favoriteByLibraryItemId: {},
    });
    await openPhoneUi();
    expect(loaded().progressByLibraryItemId.a.currentTime).toBe(50);
    expect(loaded().progressByLibraryItemId.b.currentTime).toBe(20);
    expect(loaded().bookmarksByLibraryItemId.a.map(({ time }: any) => time)).toEqual([40, 5]);
    expect(loaded().favoriteByLibraryItemId).toEqual({ b: true });
    // Still counts as old, so the phone UI refreshes it.
    expect(queryClient.getQueryState(queryKey)?.dataUpdatedAt).toBe(SAVED_AT);
  });

  it("reads the older saved shape", async () => {
    save({ userId: "listener", progressByBookId: { b: progress("b", 20, 1) } });
    queryClient.setQueryData(queryKey, {
      userId: "listener",
      progressByLibraryItemId: { a: progress("a", 50, 2) },
      bookmarksByLibraryItemId: {},
      favoriteByLibraryItemId: {},
    });
    await openPhoneUi();
    expect(Object.keys(loaded().progressByLibraryItemId).sort()).toEqual(["a", "b"]);
  });
});
