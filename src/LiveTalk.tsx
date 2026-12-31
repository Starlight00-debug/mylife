import { useEffect, useRef, useState } from "react";
import { LIVE_LIMIT_SECONDS, startLiveTalk } from "./live-talk";

const labels = {
  idle: "통화 준비",
  connecting: "연결 중",
  listening: "듣는 중",
  speaking: "말하는 중",
};

export default function LiveTalk({
  initial,
  back,
}: {
  initial: "ja" | "en";
  back: () => void;
}) {
  const [lang, setLang] = useState(initial);
  const [status, setStatus] = useState<keyof typeof labels>("idle");
  const [started, startAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [transcript, setTranscript] = useState({ user: "", ai: "" });
  const call = useRef<ReturnType<typeof startLiveTalk> | null>(null);
  const active = useRef(true);
  const connected = useRef(false);
  useEffect(() => {
    active.current = true;
    const stop = () => call.current?.stop();
    const onHidden = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", stop);
    return () => {
      active.current = false;
      stop();
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
  useEffect(() => {
    if (started === null) return;
    const timer = setInterval(
      () =>
        setSeconds(
          Math.min(
            LIVE_LIMIT_SECONDS,
            Math.floor((Date.now() - started) / 1000),
          ),
        ),
      250,
    );
    return () => clearInterval(timer);
  }, [started]);

  function begin() {
    if (call.current) return;
    connected.current = false;
    setSeconds(0);
    setError("");
    setStatus("connecting");
    setTranscript({ user: "", ai: "" });
    call.current = startLiveTalk(lang, {
      status(next) {
        if (!connected.current && next === "listening") {
          connected.current = true;
          startAt(Date.now());
        }
        setStatus(next);
      },
      transcript(speaker, text) {
        setTranscript((prev) => ({
          ...prev,
          [speaker]: (prev[speaker] + text).slice(-8000),
        }));
      },
      turnEnd() {
        setTranscript(({ user, ai }) => ({
          user: user ? user.trimEnd() + "\n" : "",
          ai: ai ? ai.trimEnd() + "\n" : "",
        }));
      },
      end(notice) {
        call.current = null;
        if (!active.current) return;
        setStatus("idle");
        startAt(null);
        setError(notice ?? "");
      },
    });
  }

  return (
    <section aria-labelledby="live-title">
      <button className="answer quiet" type="button" onClick={back}>
        언어 화면으로
      </button>
      <h1 id="live-title">실시간 회화 시험</h1>
      <p>
        시작하면 마이크 음성을 Gemini로 보내요. 대화는 이 화면을 나가면
        사라집니다. 최대 15분입니다.
      </p>
      <div className="segmented">
        <button
          type="button"
          disabled={status !== "idle"}
          aria-pressed={lang === "ja"}
          onClick={() => setLang("ja")}
        >
          일본어
        </button>
        <button
          type="button"
          disabled={status !== "idle"}
          aria-pressed={lang === "en"}
          onClick={() => setLang("en")}
        >
          영어
        </button>
      </div>
      <p role="status">{labels[status]}</p>
      <p aria-label="경과 시간">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </p>
      {status === "idle" ? (
        <button className="answer" type="button" onClick={begin}>
          통화 시작
        </button>
      ) : (
        <button
          className="answer"
          type="button"
          onClick={() => call.current?.stop()}
        >
          통화 끝내기
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <h2>내 말</h2>
      <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {transcript.user || "아직 말하지 않았어요."}
      </p>
      <h2>AI 말</h2>
      <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {transcript.ai || "아직 답변이 없어요."}
      </p>
    </section>
  );
}
