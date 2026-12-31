import { useSyncExternalStore } from "react";
import { getGeminiRequestProgress, subscribeToGeminiRetry } from "./ai";

export function GeminiRetryNotice() {
  const requests = useSyncExternalStore(
    subscribeToGeminiRetry,
    getGeminiRequestProgress,
  );
  if (!requests.length) return null;
  return (
    <aside className="gemini-progress" aria-label="Gemini 요청 진행">
      {requests.map((request) => (
        <div className="row" key={request.id}>
          <p role="status">
            Gemini 모델 {request.attempt}/{request.total} 시도 중 ·{" "}
            {request.model}
          </p>
          <button type="button" onClick={request.cancel}>
            Gemini 요청 취소
          </button>
        </div>
      ))}
    </aside>
  );
}

export function GeminiFailureText({ message }: { message: string }) {
  const [main, details] = message.split("\n", 2);
  return (
    <>
      {main}
      {details && (
        <>
          <br />
          <small>{details}</small>
        </>
      )}
    </>
  );
}
