import { useEffect } from "react";
import { useAuthStore } from "./auth-store";
import { startSessionRuntime } from "./session-runtime";

export const useAuthBootstrap = () => {
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    startSessionRuntime();
  }, []);

  return { status };
};
