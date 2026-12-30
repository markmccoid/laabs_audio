import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  clearAssistantOpenInFlight,
  peekAssistantOpenInFlight,
} from "./assistant-open-destination";
import { useAssistantOpenNavigation } from "./use-assistant-open-navigation";

let mockPending: { id: string; libraryItemId: string } | null = null;
let mockSegments = ["(tabs)", "(home)"];
let mockParams: { libraryItemId?: string } = {};
let mockReady = true;
const mockNavigate = jest.fn();
// Routes over the tabs, bottom first. Closing them empties this unless something holds them open.
let mockCovers: string[] = [];
let mockHoldCovers = false;
const mockDispatch = jest.fn((action: { type: string; target?: string }) => {
  if (action.type === "POP_TO_TOP" && action.target === "root-stack" && !mockHoldCovers)
    mockCovers = [];
});
const mockTabsState = () => ({
  index: 0,
  routes: [
    {
      name: mockSegments[1] ?? "(home)",
      state: {
        index: 0,
        routes: [{ name: mockSegments[2] ?? "index", params: mockParams }],
      },
    },
  ],
});
const mockNavigationRef = {
  dispatch: (action: { type: string; target?: string }) => mockDispatch(action),
  getRootState: () => ({
    key: "root",
    routes: [
      {
        name: "__root",
        state: {
          key: "root-stack",
          routes: [
            { name: "(tabs)", state: mockTabsState() },
            ...mockCovers.map((name) => ({ name })),
          ],
        },
      },
    ],
  }),
};
let mockPlayingBookId: string | null = null;
let mockUrlListener: ((event: { url: string }) => void) | null = null;
let mockWriteOnSubscribe = false;
const mockListeners = new Map<string, () => void>();
const mockAcknowledge = jest.fn((id: string) => {
  if (mockPending?.id !== id) return false;
  mockPending = null;
  return true;
});

jest.mock("@/native/assistant", () => ({
  AssistantBridgeModule: {
    peekPendingOpen: () => mockPending?.libraryItemId ?? null,
    takePendingOpen: jest.fn(),
    peekPendingOpenRequest: () => mockPending,
    acknowledgePendingOpen: (id: string) => mockAcknowledge(id),
    addListener: (name: string, listener: () => void) => {
      mockListeners.set(name, listener);
      if (mockWriteOnSubscribe) {
        mockWriteOnSubscribe = false;
        mockPending = { id: "startup-race", libraryItemId: "book-1" };
      }
      return { remove: () => mockListeners.delete(name) };
    },
  },
}));
jest.mock("expo-router", () => ({
  router: {
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
  useNavigationContainerRef: () => mockNavigationRef,
  useSegments: () => (mockCovers.length > 0 ? [mockCovers.at(-1)] : mockSegments),
  useGlobalSearchParams: () => mockParams,
  useRootNavigationState: () => (mockReady ? { key: "root" } : undefined),
}));
jest.mock("@/player/playback-store", () => ({
  playbackStore: { getState: () => ({ libraryItemId: mockPlayingBookId }) },
}));
jest.mock("expo-linking", () => ({
  addEventListener: (
    _name: string,
    listener: (event: { url: string }) => void,
  ) => {
    mockUrlListener = listener;
    return {
      remove: () => {
        mockUrlListener = null;
      },
    };
  },
  parse: () => ({}),
}));
const mockAppState = {
  addEventListener: (_name: string, listener: (state: string) => void) => {
    mockListeners.set("active", () => listener("active"));
    return { remove: () => mockListeners.delete("active") };
  },
};
// jest-expo's setup reads Platform from the real module. A Proxy keeps react-native's lazy
// getters lazy; spreading would evaluate ones that have no native module under Jest.
jest.mock("react-native", () => {
  const actual = jest.requireActual("react-native");
  return new Proxy(actual, {
    get: (target, property) => (property === "AppState" ? mockAppState : target[property]),
  });
});

function Harness({ canNavigate = true }: { canNavigate?: boolean }) {
  useAssistantOpenNavigation({ canNavigate });
  return null;
}

describe("Assistant Open delivery", () => {
  let renderer: ReactTestRenderer;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockListeners.clear();
    mockPending = null;
    mockWriteOnSubscribe = false;
    mockSegments = ["(tabs)", "(home)"];
    mockParams = {};
    mockReady = true;
    mockPlayingBookId = null;
    mockCovers = [];
    mockHoldCovers = false;
    clearAssistantOpenInFlight();
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
    clearAssistantOpenInFlight();
  });
  const mount = (canNavigate = true) => {
    act(() => {
      renderer = create(React.createElement(Harness, { canNavigate }));
    });
  };
  const receive = (id: string, libraryItemId: string) => {
    act(() => {
      mockPending = { id, libraryItemId };
      mockListeners.get("onAssistantOpen")?.();
    });
  };
  const showBook = (libraryItemId: string) => {
    mockSegments = ["(tabs)", "(home)", "[libraryItemId]"];
    mockParams = { libraryItemId };
    act(() => renderer.update(React.createElement(Harness)));
  };

  it("delivers a destination arriving long after foreground without another activation", () => {
    mount();
    act(() => jest.advanceTimersByTime(5000));
    receive("request-1", "book-1");
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ params: { libraryItemId: "book-1" } }),
    );
    expect(mockPending?.id).toBe("request-1");
    expect(mockAcknowledge).not.toHaveBeenCalled();
    showBook("book-1");
    expect(mockAcknowledge).toHaveBeenCalledWith("request-1");
    expect(mockPending).toBeNull();
    expect(peekAssistantOpenInFlight()).toBeNull();
  });

  it("does not duplicate navigation when both native Open and its book URL arrive", () => {
    mount();
    receive("first", "book-1");
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-1" }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockPending?.id).toBe("first");
    showBook("book-1");
    expect(mockPending).toBeNull();
  });

  it("opens ordinary book URLs and clears their startup hold when the route appears", () => {
    mount();
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-1" }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(peekAssistantOpenInFlight()).toBe("book-1");
    showBook("book-1");
    expect(peekAssistantOpenInFlight()).toBeNull();
  });

  it("leaves the main player up for a widget tap on the playing book", () => {
    mockCovers = ["main-player", "player-rate"];
    mockPlayingBookId = "book-1";
    mount();
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-1?from=widget" }));
    act(() => jest.runAllTimers());
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it.each([
    ["a shared link to the playing book", "laabsaudio:///book-1", "book-1"],
    ["a link to another book", "laabsaudio:///book-2", "book-2"],
    ["a widget tap on another book", "laabsaudio:///book-2?from=widget", "book-2"],
  ])("closes the main player before opening %s", (_case, url, libraryItemId) => {
    mockCovers = ["main-player"];
    mockPlayingBookId = "book-1";
    mount();
    act(() => mockUrlListener?.({ url }));
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    act(() => jest.runAllTimers());
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ params: { libraryItemId } }),
    );
  });

  it("closes a sheet over a book page, opening a page only for a different book", () => {
    mockSegments = ["(tabs)", "library", "[libraryItemId]"];
    mockParams = { libraryItemId: "book-1" };
    mockCovers = ["book-downloads"];
    mount();
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-1" }));
    act(() => jest.runAllTimers());
    expect(mockCovers).toEqual([]);
    expect(mockNavigate).not.toHaveBeenCalled();

    mockCovers = ["book-downloads"];
    act(() => renderer.update(React.createElement(Harness)));
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-2" }));
    act(() => jest.runAllTimers());
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: "/(tabs)/library/[libraryItemId]" }),
    );
  });

  it("closes a sheet before opening a book from Siri", () => {
    mockCovers = ["book-bookmarks"];
    mount();
    receive("first", "book-1");
    expect(mockNavigate).not.toHaveBeenCalled();
    act(() => jest.runAllTimers());
    expect(mockCovers).toEqual([]);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it("does not open a page inside a sheet that stays up to ask about unsaved changes", () => {
    mockCovers = ["book-addbookmark"];
    mockHoldCovers = true;
    mount();
    act(() => mockUrlListener?.({ url: "laabsaudio:///book-2" }));
    act(() => jest.runAllTimers());
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("recovers a write made while installing the native listener", () => {
    mockWriteOnSubscribe = true;
    mount();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockPending?.id).toBe("startup-race");
  });

  it("does not push again for duplicate notifications before route confirmation", () => {
    mount();
    receive("first", "book-1");
    act(() => mockListeners.get("onAssistantOpen")?.());
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockPending?.id).toBe("first");
  });

  it("delivers a second request after the previous book was acknowledged", () => {
    mount();
    receive("first", "book-1");
    showBook("book-1");
    receive("second", "book-2");
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockPending?.id).toBe("second");
    showBook("book-2");
    expect(mockPending).toBeNull();
  });

  it("does not replay completed requests when returning from the background", () => {
    mount();
    receive("first", "book-1");
    showBook("book-1");
    mockSegments = ["(tabs)", "(home)"];
    mockParams = {};
    act(() => renderer.update(React.createElement(Harness)));
    act(() => mockListeners.get("active")?.());
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it("keeps a cold-launch request until the navigator and authentication gate are ready", () => {
    mockPending = { id: "cold", libraryItemId: "book-1" };
    mockReady = false;
    mount(false);
    expect(mockNavigate).not.toHaveBeenCalled();
    mockReady = true;
    act(() =>
      renderer.update(React.createElement(Harness, { canNavigate: false })),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    act(() => renderer.update(React.createElement(Harness)));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockPending?.id).toBe("cold");
  });

  it("does not acknowledge a newer request when an older book route becomes visible", () => {
    mount();
    receive("first", "book-1");
    receive("second", "book-2");
    showBook("book-1");
    expect(mockAcknowledge).not.toHaveBeenCalled();
    expect(mockPending?.id).toBe("second");
    showBook("book-2");
    expect(mockAcknowledge).toHaveBeenCalledWith("second");
  });

  it("retries an unconfirmed navigation on foreground, without consuming it early", () => {
    mount();
    receive("first", "book-1");
    act(() => mockListeners.get("active")?.());
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockPending?.id).toBe("first");
    expect(mockAcknowledge).not.toHaveBeenCalled();
  });

  it("acknowledges a new request for the already visible book without pushing twice", () => {
    mount();
    receive("first", "book-1");
    showBook("book-1");
    receive("second", "book-1");
    expect(mockAcknowledge).toHaveBeenLastCalledWith("second");
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });
});
