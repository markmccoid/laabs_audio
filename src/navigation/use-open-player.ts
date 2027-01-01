import { router, useNavigationContainerRef } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useCallback } from "react";
import { getRootStack } from "./tabs-location";

/**
 * Opens the main player when a book page starts playback. A page inside the Up Next sheet closes
 * the sheet first, and goes back to the player if the sheet was opened from it.
 */
export const useOpenPlayer = () => {
  const navigationRef = useNavigationContainerRef();

  return useCallback(() => {
    const { key, routes } = getRootStack(navigationRef.getRootState());
    const sheetIndex = routes.findIndex((route) => route.name === "up-next");
    if (sheetIndex < 0) {
      router.push("/main-player");
      return;
    }
    navigationRef.dispatch({ ...StackActions.pop(routes.length - sheetIndex), target: key });
    if (routes[sheetIndex - 1]?.name !== "main-player") {
      setTimeout(() => router.push("/main-player"), 0);
    }
  }, [navigationRef]);
};
