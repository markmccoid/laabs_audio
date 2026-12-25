import { router } from "expo-router";

/**
 * Show Home from anywhere. `router.replace` would leave the open tabs where they are and put a
 * second copy of all of them on top, one more each time; two tab bars can also hang the
 * app when an accessibility client reads the screen. `dismissTo` goes back to the tabs that are already there.
 */
export const goHome = () => router.dismissTo("/(tabs)/(home)");
