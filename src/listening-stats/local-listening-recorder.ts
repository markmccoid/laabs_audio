import { mmkvStorage } from "@/store/mmkv-storage";
import { LocalListeningSessionRecorder } from "./local-listening-sessions";

/** The app's recorder. MMKV writes are synchronous, so a pause is saved before iOS suspends us. */
export const localListeningRecorder = new LocalListeningSessionRecorder({
  getItem: (key) => {
    const value = mmkvStorage.getItem(key);
    return typeof value === "string" ? value : null;
  },
  setItem: (key, value) => void mmkvStorage.setItem(key, value),
  removeItem: (key) => void mmkvStorage.removeItem(key),
});
