import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { LibrarySelectionGate } from "../library-selection-gate";
import { router } from "expo-router";
import { signInSwitchStore } from "../../auth/sign-in-switch-store";
import { homeSessionSwitchStore } from "../Home/home-session-switch-store";

const mockClearActiveLibrary = jest.fn();
const mockRefetch = jest.fn();
let mockSegments = ["(tabs)", "(home)"];
const mockSelectLibrary = jest.fn();
const mockActivateLibrarySelection = jest.fn();

const mockAuthState = {
  status: "authenticated",
  loginRequired: false,
  storedUserId: "user-1",
  activeLibraryId: "library-1",
  activeLibraryName: "Books",
  activeLibraryMediaType: "book",
  activeLibraryReady: true,
};

const mockLibrarySelection = {
  libraries: [] as { id: string; name: string; mediaType: string }[],
  isLoading: false,
  isFetching: false,
  isFetched: true,
  isError: true,
  refetch: mockRefetch,
  selectLibrary: mockSelectLibrary,
};

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useSegments: () => mockSegments,
}));

jest.mock("../../auth/auth-store", () => ({
  useAuthStore: (selector: (state: typeof mockAuthState) => unknown) => selector(mockAuthState),
  useAuthActions: () => ({ clearActiveLibrary: mockClearActiveLibrary }),
}));

jest.mock("../../auth/use-explicit-logout", () => ({
  useExplicitLogout: () => jest.fn(),
}));

jest.mock("../../auth/library-activation-store", () => ({
  useLibraryActivationStore: (selector: (state: { status: "idle" }) => unknown) =>
    selector({ status: "idle" }),
}));

jest.mock("../../hooks/use-activate-library-selection", () => ({
  useActivateLibrarySelection: () => mockActivateLibrarySelection,
}));

jest.mock("../../hooks/use-library-selection", () => ({
  useLibrarySelection: () => mockLibrarySelection,
}));

describe("LibrarySelectionGate", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState.activeLibraryId = "library-1";
    mockAuthState.activeLibraryName = "Books";
    mockAuthState.activeLibraryMediaType = "book";
    mockAuthState.activeLibraryReady = true;
    mockLibrarySelection.libraries = [];
    mockLibrarySelection.isError = true;
    mockSegments = ["(tabs)", "(home)"];
    homeSessionSwitchStore.getState().actions.clear();
    signInSwitchStore.getState().actions.clear();
  });

  it("leaves activation to a Sign-Ins screen that is switching", async () => {
    mockLibrarySelection.isError = false;
    mockLibrarySelection.libraries = [{ id: "library-1", name: "Shows", mediaType: "podcast" }];
    mockAuthState.activeLibraryMediaType = "podcast";
    mockAuthState.activeLibraryReady = false;
    signInSwitchStore.getState().actions.start("session", "library-2");
    let renderer: ReactTestRenderer | null = null;

    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });
    expect(mockActivateLibrarySelection).not.toHaveBeenCalled();

    await act(async () => signInSwitchStore.getState().actions.clear());
    expect(mockActivateLibrarySelection).toHaveBeenCalledTimes(1);
    await act(async () => renderer?.unmount());
  });

  const showWithoutLibrary = () => {
    mockAuthState.activeLibraryId = "";
    mockAuthState.activeLibraryReady = false;
    mockLibrarySelection.isError = false;
    mockLibrarySelection.libraries = [
      { id: "library-1", name: "Books", mediaType: "book" },
      { id: "library-2", name: "Shows", mediaType: "podcast" },
    ];
  };

  it("opens Sign-Ins once to pick between several Libraries", async () => {
    showWithoutLibrary();
    let renderer: ReactTestRenderer | null = null;
    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });
    mockSegments = ["(tabs)", "settings"];
    await act(async () => renderer?.update(React.createElement(LibrarySelectionGate)));

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith("/login");
    await act(async () => renderer?.unmount());
  });

  it("does not send a user back to Sign-Ins after they leave without picking", async () => {
    showWithoutLibrary();
    mockSegments = ["login"];
    let renderer: ReactTestRenderer | null = null;
    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });
    mockSegments = ["(tabs)", "settings"];
    await act(async () => renderer?.update(React.createElement(LibrarySelectionGate)));

    expect(router.push).not.toHaveBeenCalled();
    await act(async () => renderer?.unmount());
  });

  it("keeps the remembered Active Library when ABS is unreachable", async () => {
    let renderer: ReactTestRenderer | null = null;

    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });

    expect(mockClearActiveLibrary).not.toHaveBeenCalled();

    await act(async () => {
      renderer?.unmount();
    });
  });

  it("activates a remembered same-ID podcast before treating it as ready", async () => {
    mockAuthState.activeLibraryName = "Podcasts";
    mockAuthState.activeLibraryMediaType = "podcast";
    mockAuthState.activeLibraryReady = false;
    mockLibrarySelection.isError = false;
    mockLibrarySelection.libraries = [
      { id: "library-1", name: "Podcasts", mediaType: "podcast" },
    ];

    let renderer: ReactTestRenderer | null = null;
    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });

    expect(mockActivateLibrarySelection).toHaveBeenCalledWith(
      mockLibrarySelection.libraries[0],
      { mode: "setup" },
    );
    expect(mockSelectLibrary).not.toHaveBeenCalled();

    await act(async () => {
      renderer?.unmount();
    });
  });

  it("leaves activation to the Home switcher while its sign-in is pending", async () => {
    homeSessionSwitchStore.getState().actions.start("new-session", "podcast");
    mockAuthState.activeLibraryMediaType = "podcast";
    mockAuthState.activeLibraryReady = false;
    mockLibrarySelection.isError = false;
    mockLibrarySelection.libraries = [
      { id: "library-1", name: "Podcasts", mediaType: "podcast" },
    ];

    let renderer: ReactTestRenderer | null = null;
    await act(async () => {
      renderer = create(React.createElement(LibrarySelectionGate));
    });

    expect(mockActivateLibrarySelection).not.toHaveBeenCalled();
    await act(async () => { renderer?.unmount(); });
    homeSessionSwitchStore.getState().actions.clear();
  });
});
