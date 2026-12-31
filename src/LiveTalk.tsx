import { GeminiFailureText } from "./GeminiRetryNotice";
import { useEffect, useRef, useState } from "react";
import {
  GeminiError,
  grantAiConsent,
  useAiConsent,
  useGeminiApiKey,
} from "./ai";
import GeminiSettings from "./GeminiSettings";
import { EN_TOPICS } from "./lang-data/en-topics";
import { JA_PHRASE_CATEGORIES } from "./lang-data/ja-phrases";
import {
  requestLiveCorrections,
  type LiveCorrection,
  type LiveLine,
} from "./live-corrections";
import { LIVE_LIMIT_SECONDS, startLiveTalk } from "./live-talk";

const labels = {
  idle: "통화 준비",
  connecting: "연결 중",
  listening: "듣는 중",
  speaking: "말하는 중",
};

export default function LiveTalk({
  lang,
  back,
  onRecord,
}: {
  lang: "ja" | "en";
  back: () => void;
  onRecord: () => void;
}) {
  const topics =
    lang === "ja"
      ? JA_PHRASE_CATEGORIES.map((item) => ({
          id: item.id,
          label: item.label,
          prompt: item.description,
        }))
      : EN_TOPICS.map((item) => ({
          id: item.id,
          label: item.titleKo,
          prompt: item.promptEn,
        }));
  const [topicId, selectTopic] = useState("");
  const [status, setStatus] = useState<keyof typeof labels>("idle");
  const [started, startAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState("");
  const [transcript, setTranscript] = useState<LiveLine[]>([]);
  const [corrections, setCorrections] = useState<LiveCorrection[]>();
  const [correcting, setCorrecting] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [settings, showSettings] = useState(false);
  const call = useRef<ReturnType<typeof startLiveTalk> | null>(null);
  const request = useRef<AbortController | null>(null);
  const lines = useRef<LiveLine[]>([]);
  const turnEnded = useRef(false);
  const active = useRef(true);
  const connected = useRef(false);
  const consent = useAiConsent("language");
  const key = useGeminiApiKey();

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
      request.current?.abort();
      stop();
      lines.current = [];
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

  async function correct(snapshot: LiveLine[]) {
    if (request.current || !active.current) return;
    if (!snapshot.some((line) => line.speaker === "user" && line.text.trim())) {
      setCorrections([]);
      return;
    }
    if (document.visibilityState === "hidden") {
      setCorrectionError(
        "앱으로 돌아왔어요. 통화 글을 바탕으로 교정을 다시 요청할 수 있어요.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setCorrecting(true);
    setCorrectionError("");
    try {
      const result = await requestLiveCorrections(lang, snapshot, {
        signal: controller.signal,
      });
      if (active.current && !controller.signal.aborted) setCorrections(result);
    } catch (error) {
      if (active.current && !controller.signal.aborted) {
        setCorrectionError(
          error instanceof GeminiError
            ? error.message
            : "교정을 가져오지 못했어요.",
        );
      }
    } finally {
      request.current = null;
      if (active.current) setCorrecting(false);
    }
  }

  function begin() {
    if (call.current || request.current || !consent || !key) return;
    connected.current = false;
    turnEnded.current = false;
    lines.current = [];
    setSeconds(0);
    setNotice("");
    setCopyNotice("");
    setCorrections(undefined);
    setCorrectionError("");
    setStatus("connecting");
    setTranscript([]);
    const topic = topics.find((item) => item.id === topicId);
    onRecord();
    call.current = startLiveTalk(
      lang,
      topic?.prompt ? `${topic.label}: ${topic.prompt}` : "",
      {
        status(next) {
          if (!connected.current && next === "listening") {
            connected.current = true;
            startAt(Date.now());
          }
          setStatus(next);
        },
        transcript(speaker, text) {
          if (!text) return;
          const previous = lines.current.at(-1);
          if (previous?.speaker === speaker && !turnEnded.current) {
            lines.current = [
              ...lines.current.slice(0, -1),
              { speaker, text: previous.text + text },
            ];
          } else {
            lines.current = [...lines.current, { speaker, text }];
          }
          turnEnded.current = false;
          setTranscript(lines.current);
        },
        turnEnd() {
          turnEnded.current = true;
        },
        end(message) {
          call.current = null;
          if (!active.current) return;
          setStatus("idle");
          startAt(null);
          setNotice(message ?? "");
          if (connected.current) void correct(lines.current);
        },
      },
    );
  }

  async function copy() {
    const conversation = transcript
      .map((line) => `${line.speaker === "user" ? "나" : "AI"}: ${line.text}`)
      .join("\n");
    const feedback = corrections
      ?.map((item) =>
        [item.said, item.better, item.reading, item.reason]
          .filter(Boolean)
          .join(" · "),
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(
        [conversation, feedback].filter(Boolean).join("\n\n"),
      );
      setCopyNotice("복사했어요.");
    } catch {
      setCopyNotice("복사하지 못했어요. 통화 글을 길게 눌러 복사할 수 있어요.");
    }
  }

  return (
    <section aria-labelledby="live-title">
      <button className="answer quiet" type="button" onClick={back}>
        언어 화면으로
      </button>
      <h1 id="live-title">{lang === "ja" ? "일본어" : "영어"} 실시간 회화</h1>
      <p>
        통화 음성과 교정에 필요한 통화 글을 Gemini로 보내요. 화면을 나가면 이
        통화의 글과 교정은 사라집니다.
      </p>
      {!key && (
        <>
          <button
            className="quiet"
            type="button"
            onClick={() => showSettings(!settings)}
          >
            Gemini 키 설정
          </button>
          {settings && <GeminiSettings />}
        </>
      )}
      {!consent && (
        <button
          type="button"
          onClick={() =>
            void grantAiConsent("language").catch(() =>
              setNotice("동의를 저장하지 못했어요."),
            )
          }
        >
          언어 연습 전송에 동의
        </button>
      )}
      <label>
        대화 주제
        <select
          value={topicId}
          onChange={(e) => selectTopic(e.target.value)}
          disabled={status !== "idle" || correcting}
        >
          <option value="">자유 대화</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.label}
            </option>
          ))}
        </select>
      </label>
      <p role="status">{labels[status]}</p>
      <p aria-label="경과 시간">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </p>
      {status !== "idle" && seconds >= LIVE_LIMIT_SECONDS - 60 && (
        <p role="status">통화 시간이 1분 이내로 남았어요.</p>
      )}
      {status === "idle" ? (
        <button
          className="answer"
          type="button"
          disabled={!consent || !key || correcting}
          onClick={begin}
        >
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
      {notice && <p role="alert">{notice}</p>}
      <h2>통화 글</h2>
      {transcript.map((line, index) => (
        <p key={index} style={{ overflowWrap: "anywhere" }}>
          <strong>{line.speaker === "user" ? "내 말" : "AI 말"}</strong>{" "}
          <span lang={lang}>{line.text}</span>
        </p>
      ))}
      {correcting && <p role="status">고칠 표현을 확인하고 있어요…</p>}
      {correctionError && (
        <>
          <p role="alert">
            <GeminiFailureText message={correctionError} />
          </p>
          <button type="button" onClick={() => void correct(lines.current)}>
            교정 다시 시도
          </button>
        </>
      )}
      {corrections && (
        <>
          <h2>고칠 표현</h2>
          {!corrections.length && <p>뚜렷하게 고칠 표현은 없었어요.</p>}
          <ol>
            {corrections.map((item, index) => (
              <li key={index}>
                <p>
                  내가 한 말 · <span lang={lang}>{item.said}</span>
                </p>
                <p>
                  <strong lang={lang}>{item.better}</strong>
                </p>
                {item.reading && <p lang="ja">{item.reading}</p>}
                <p>{item.reason}</p>
              </li>
            ))}
          </ol>
        </>
      )}
      {transcript.length > 0 && status === "idle" && (
        <button type="button" onClick={() => void copy()}>
          통화 글과 교정 복사
        </button>
      )}
      {copyNotice && <p role="status">{copyNotice}</p>}
    </section>
  );
}
