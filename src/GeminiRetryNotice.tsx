import { useSyncExternalStore } from "react";
import { isGeminiRetrying, subscribeToGeminiRetry } from "./ai";

export function GeminiRetryNotice() {
  const retrying = useSyncExternalStore(
    subscribeToGeminiRetry,
    isGeminiRetrying,
  );
  return retrying ? <p role="status">Gemini 요청을 다시 시도하는 중…</p> : null;
}
