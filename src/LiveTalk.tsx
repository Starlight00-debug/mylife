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
import {
  requestLiveReview,
  type LiveCorrection,
  type LiveLine,
} from "./live-corrections";
import {
  advanceLesson,
  lessonCategories,
  lessonGuide,
  lessonInstruction,
  lessonRepeat,
  lessonSlow,
  lessonStep,
  lessonSummary,
  startLesson,
  type Lesson,
  type LessonLanguage,
  type LessonPhrase,
} from "./live-lesson";
import {
  LIVE_LIMIT_SECONDS,
  startLiveTalk,
  type LiveLanguage,
} from "./live-talk";

const labels = {
  idle: "통화 준비",
  connecting: "연결 중",
  listening: "듣는 중",
  speaking: "말하는 중",
};

function Sentence({
  phrase,
  lang,
}: {
  phrase: LessonPhrase;
  lang: LessonLanguage;
}) {
  return (
    <>
      <strong lang={lang}>{phrase.text}</strong>
      {lang === "zh" && (
        <p className="pinyin" lang="zh-Latn">
          {phrase.reading}
        </p>
      )}
      <p className="pronunciation">{phrase.koreanReading}</p>
      <p>{phrase.meaning}</p>
    </>
  );
}

function LessonNow({ lesson }: { lesson: Lesson }) {
  const step = lessonStep(lesson);
  if (!step) return <p>오늘 문장을 모두 배웠어요.</p>;
  const lessons = lesson.steps.filter((item) => item.kind === "teach");
  return (
    <section className="card lesson-now" aria-label="지금 문장">
      {step.kind === "teach" ? (
        <>
          <p>
            {lesson.situation} · {lessons.indexOf(step) + 1} / {lessons.length}
          </p>
          <Sentence phrase={step.phrase} lang={lesson.lang} />
        </>
      ) : (
        <>
          <p>{lesson.situation} 상황극 · 배운 문장만 써요</p>
          {step.phrases.map((phrase) => (
            <div className="lang-item" key={phrase.id}>
              <Sentence phrase={phrase} lang={lesson.lang} />
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function LessonReview({ lesson }: { lesson: Lesson }) {
  return (
    <>
      <h2>배운 문장</h2>
      {lessonSummary(lesson).map(({ phrase, again }) => (
        <div className="lang-item" key={phrase.id}>
          <Sentence phrase={phrase} lang={lesson.lang} />
          {again && <p className="lesson-again">다시 연습해요</p>}
        </div>
      ))}
    </>
  );
}

const langNames: Record<LiveLanguage, string> = {
  ja: "일본어",
  zh: "중국어",
  en: "영어",
};

export default function LiveTalk({
  lang,
  back,
  onRecord,
  embedded = false,
}: {
  lang: LiveLanguage;
  back: () => void;
  onRecord: () => void;
  embedded?: boolean;
}) {
  const lessonLang: LessonLanguage | undefined =
    lang === "en" ? undefined : lang;
  const topics = lessonLang
    ? lessonCategories(lessonLang).map((item) => ({
        id: item.id,
        label: item.label,
        prompt: item.description,
      }))
    : EN_TOPICS.map((item) => ({
        id: item.id,
        label: item.titleKo,
        prompt: item.promptEn,
      }));
  const [free, setFree] = useState(!lessonLang);
  const [lesson, showLesson] = useState<Lesson>();
  const [topicId, selectTopic] = useState("");
  const [status, setStatus] = useState<keyof typeof labels>("idle");
  const [started, startAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState("");
  const [transcript, setTranscript] = useState<LiveLine[]>([]);
  const [translations, setTranslations] = useState<
    Readonly<Record<number, string>>
  >({});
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

  const wantsTranslations = lang === "ja" || lang === "zh";

  async function correct(snapshot: LiveLine[]) {
    if (request.current || !active.current) return;
    const hasInput = wantsTranslations
      ? snapshot.some((line) => line.text.trim())
      : snapshot.some((line) => line.speaker === "user" && line.text.trim());
    if (!hasInput) {
      setCorrections([]);
      setTranslations({});
      return;
    }
    if (document.visibilityState === "hidden") {
      setCorrectionError(
        wantsTranslations
          ? "앱으로 돌아왔어요. 통화 글을 바탕으로 번역과 교정을 다시 요청할 수 있어요."
          : "앱으로 돌아왔어요. 통화 글을 바탕으로 교정을 다시 요청할 수 있어요.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setCorrecting(true);
    setCorrectionError("");
    try {
      const result = await requestLiveReview(lang, snapshot, {
        signal: controller.signal,
      });
      if (active.current && !controller.signal.aborted) {
        setCorrections(result.corrections);
        setTranslations(result.translations);
      }
    } catch (error) {
      if (active.current && !controller.signal.aborted) {
        setCorrectionError(
          error instanceof GeminiError
            ? error.message
            : wantsTranslations
              ? "번역과 교정을 가져오지 못했어요."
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
    let current =
      free || !lessonLang
        ? undefined
        : startLesson(topicId || topics[0].id, lessonLang);
    showLesson(current);
    connected.current = false;
    turnEnded.current = false;
    lines.current = [];
    setSeconds(0);
    setNotice("");
    setCopyNotice("");
    setTranslations({});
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
          if (!connected.current && next !== "connecting") {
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
          if (!connected.current) showLesson(undefined);
          else if (!current) void correct(lines.current);
        },
      },
      current &&
        lessonLang && {
          instruction: lessonInstruction(lessonLang),
          opening: () => (current ? lessonGuide(current) : ""),
          advance(result) {
            if (!current) return "";
            current = advanceLesson(current, result);
            showLesson(current);
            return lessonGuide(current);
          },
          finished: () => !current || !lessonStep(current),
        },
    );
  }

  async function copy() {
    const conversation = transcript
      .map((line, index) => {
        const original = `${line.speaker === "user" ? "나" : "AI"}: ${line.text}`;
        const translated = free ? translations[index] : undefined;
        return translated ? `${original}\n${translated}` : original;
      })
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

  const inLesson =
    !!lesson &&
    !!lessonStep(lesson) &&
    (status === "listening" || status === "speaking");
  const talk = transcript.map((line, index) => (
    <div key={index} className="talk-line">
      <p style={{ overflowWrap: "anywhere" }}>
        <strong>{line.speaker === "user" ? "내 말" : "AI 말"}</strong>{" "}
        <span lang={lesson ? undefined : lang}>{line.text}</span>
      </p>
      {free && translations[index] && (
        <p className="talk-translation">{translations[index]}</p>
      )}
    </div>
  ));

  return (
    <section aria-labelledby="live-title">
      {!embedded && (
        <button className="answer quiet" type="button" onClick={back}>
          언어 화면으로
        </button>
      )}
      {embedded ? (
        <h2 id="live-title">{langNames[lang]} 실시간 회화</h2>
      ) : (
        <h1 id="live-title">{langNames[lang]} 실시간 회화</h1>
      )}
      {lessonLang && (
        <div className="segmented">
          {["수업", "자유 회화"].map((label, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={free === !!index}
              className={free === !!index ? "active" : ""}
              disabled={status !== "idle" || correcting}
              onClick={() => {
                if (free === !!index) return;
                setFree(!!index);
                selectTopic("");
                showLesson(undefined);
                lines.current = [];
                setTranscript([]);
                setTranslations({});
                setCorrections(undefined);
                setCorrectionError("");
                setCopyNotice("");
                setNotice("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <p>
        {free
          ? "통화 음성과 교정에 필요한 통화 글을 Gemini로 보내요. 화면을 나가면 이 통화의 글과 교정은 사라집니다."
          : "선생님이 한국어로 한 문장씩 알려 줘요. 듣고 따라 말하면 됩니다. 수업 음성은 Gemini로 보내고, 화면을 나가면 수업 내용은 사라져요."}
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
        {free ? "대화 주제" : "배울 상황"}
        <select
          value={topicId || (free ? "" : topics[0].id)}
          onChange={(e) => selectTopic(e.target.value)}
          disabled={status !== "idle" || correcting}
        >
          {free && <option value="">자유 대화</option>}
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
          {free ? "통화 시작" : "수업 시작"}
        </button>
      ) : (
        <button
          className="answer"
          type="button"
          onClick={() => call.current?.stop()}
        >
          {free ? "통화 끝내기" : "수업 끝내기"}
        </button>
      )}
      {notice && <p role="alert">{notice}</p>}
      {lesson && status !== "idle" && (
        <>
          <LessonNow lesson={lesson} />
          <div className="segmented modes">
            <button
              type="button"
              disabled={!inLesson}
              onClick={() => call.current?.say(lessonRepeat(lesson.lang))}
            >
              다시 듣기
            </button>
            <button
              type="button"
              disabled={!inLesson}
              onClick={() => call.current?.say(lessonSlow(lesson.lang))}
            >
              천천히 듣기
            </button>
            <button
              type="button"
              disabled={!inLesson}
              onClick={() => call.current?.next()}
            >
              {lessonStep(lesson)?.kind === "play"
                ? "상황극 마치기"
                : "다음 문장"}
            </button>
          </div>
        </>
      )}
      {lesson && status === "idle" && <LessonReview lesson={lesson} />}
      {!free ? (
        transcript.length > 0 && (
          <details>
            <summary>수업 글</summary>
            {talk}
          </details>
        )
      ) : (
        <>
          <h2>통화 글</h2>
          {talk}
        </>
      )}
      {correcting && (
        <p role="status">
          {wantsTranslations
            ? "번역과 교정을 만들고 있어요…"
            : "고칠 표현을 확인하고 있어요…"}
        </p>
      )}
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
                {item.reading && (
                  <p
                    className={lang === "zh" ? "pinyin" : undefined}
                    lang={lang === "zh" ? "zh-Latn" : "ja"}
                  >
                    {item.reading}
                  </p>
                )}
                <p>{item.reason}</p>
              </li>
            ))}
          </ol>
        </>
      )}
      {!lesson && transcript.length > 0 && status === "idle" && (
        <button type="button" onClick={() => void copy()}>
          통화 글과 교정 복사
        </button>
      )}
      {copyNotice && <p role="status">{copyNotice}</p>}
    </section>
  );
}
