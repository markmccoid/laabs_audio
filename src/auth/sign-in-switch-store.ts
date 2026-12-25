import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

type SignInSwitchState = {
  /** The sign-in a Sign-Ins screen is entering, and the Library picked for it, if any. */
  pending: { sessionKey: string; libraryId: string | null } | null;
  actions: {
    start: (sessionKey: string, libraryId: string | null) => void;
    clear: () => void;
  };
};

/**
 * A switch started on a Sign-Ins screen. Shared so the list and detail screens show the same
 * progress, and so LibrarySelectionGate leaves the Active Library alone until it finishes.
 */
export const signInSwitchStore = createStore<SignInSwitchState>()((set) => ({
  pending: null,
  actions: {
    start: (sessionKey, libraryId) => set({ pending: { sessionKey, libraryId } }),
    clear: () => set({ pending: null }),
  },
}));

export const useSignInSwitchStore = <T,>(selector: (state: SignInSwitchState) => T) =>
  useStore(signInSwitchStore, selector);
