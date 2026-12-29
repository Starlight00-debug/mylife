import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "./ui";
function useElapsed(key: string) {
  const read = () => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "null") as {
        ms: number;
        since: number | null;
      } | null;
    } catch {
      return null;
    }
  };
  const [state, setState] = useState(() => read() ?? { ms: 0, since: null }),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    sessionStorage.setItem(key, JSON.stringify(state));
  }, [state, key]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const ms = state.ms + (state.since ? Math.max(0, now - state.since) : 0);
  const start = useCallback(() => {
    setNow(Date.now());
    setState((s) => (s.since ? s : { ...s, since: Date.now() }));
  }, []);
  return {
    seconds: Math.floor(ms / 1000),
    running: state.since !== null,
    start,
    pause: () =>
      setState((s) => ({
        ms: s.ms + (s.since ? Date.now() - s.since : 0),
        since: null,
      })),
    reset: () => setState({ ms: 0, since: null }),
  };
}
function formatTime(sec: number) {
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}
export function PracticeTimer({
  storageKey,
  onFinish,
  startSignal = 0,
}: {
  storageKey: string;
  onFinish: (minutes: number) => void;
  startSignal?: number;
}) {
  const timer = useElapsed(storageKey),
    lock = useRef<WakeLockSentinel | null>(null);
  const { start } = timer;
  useEffect(() => {
    if (startSignal) start();
  }, [startSignal, start]);
  useEffect(() => {
    let disposed = false;
    const request = async () => {
      if (
        timer.running &&
        (!lock.current || lock.current.released) &&
        document.visibilityState === "visible" &&
        "wakeLock" in navigator
      ) {
        try {
          const held = await navigator.wakeLock.request("screen");
          if (disposed) await held.release();
          else lock.current = held;
        } catch {
          /* Unsupported or denied: timer still works. */
        }
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", request);
      void lock.current?.release();
      lock.current = null;
    };
  }, [timer.running]);
  return (
    <Card>
      <div className="section-head">
        <h3>연습 타이머</h3>
        <span className="pill">
          {timer.running ? "집중하는 중" : "나의 속도로"}
        </span>
      </div>
      <div className="practice-timer-row">
        <div className="timer" aria-live="off">
          {formatTime(timer.seconds)}
        </div>
        <button
          type="button"
          onClick={timer.running ? timer.pause : timer.start}
        >
          {timer.running ? "일시정지" : "시작"}
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            onFinish(Math.max(1, Math.round(timer.seconds / 60)));
            timer.reset();
          }}
        >
          끝내고 기록하기
        </button>
      </div>
    </Card>
  );
}
export function RestTimer({ seconds }: { seconds: number }) {
  const [end, setEnd] = useState<number | null>(null),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, []);
  const left = end ? Math.max(0, Math.ceil((end - now) / 1000)) : seconds;
  return (
    <div className="row">
      <span className="pill">
        휴식 {formatTime(left)}
        {end && left === 0 ? " · 완료" : ""}
      </span>
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setNow(Date.now());
          setEnd(Date.now() + seconds * 1000);
        }}
      >
        휴식 시작
      </button>
      {end && (
        <button
          type="button"
          className="text-button"
          onClick={() => setEnd(null)}
        >
          초기화
        </button>
      )}
    </div>
  );
}
