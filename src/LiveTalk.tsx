import { base, setSetting, today, useSetting } from "./data";
import { GeminiFailureText } from "./GeminiRetryNotice";
import { useEffect, useRef, useState } from "react";
import {
  GeminiError,
  grantAiConsent,
  useAiConsent,
  useGeminiApiKey,
} from "./ai";
import GeminiSettings from "./GeminiSettings";
import { EN_EASY_TOPICS, EN_TOPICS } from "./lang-data/en-topics";
import {
  requestLiveReview,
  translateLiveLines,
  type IndexedLiveLine,
  type LiveCorrection,
  type LiveLine,
  type LiveTurnHelp,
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
import {
  classifyExampleTurns,
  computeTalkMetrics,
  EN_TALK_DIFFICULTY_SETTING_KEY,
  saveTalkScoreOnce,
  scoreIneligibleReason,
  TALK_RUBRIC_VERSION,
  type EnTalkDifficulty,
  type TalkEvaluation,
  type TalkMetrics,
  type TalkScore,
} from "./talk-score";
import { TalkScoreCard } from "./TalkScoreChart";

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
  const savedEnDiff =
    useSetting(EN_TALK_DIFFICULTY_SETTING_KEY, "high") === "low"
      ? "low"
      : "high";
  const [pickedEnDiff, setPickedEnDiff] = useState<EnTalkDifficulty>();
  const enDifficulty: EnTalkDifficulty =
    lang === "en" ? (pickedEnDiff ?? savedEnDiff) : "high";
  const topics = lessonLang
    ? lessonCategories(lessonLang).map((item) => ({
        id: item.id,
        label: item.label,
        prompt: item.description,
      }))
    : enDifficulty === "low"
      ? EN_EASY_TOPICS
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
    Readonly<Record<number, LiveTurnHelp>>
  >({});
  const [translating, setTranslating] = useState<
    Readonly<Record<number, boolean>>
  >({});
  const [liveTranslateNotice, setLiveTranslateNotice] = useState("");
  const [corrections, setCorrections] = useState<LiveCorrection[]>();
  const [correcting, setCorrecting] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [callMetrics, setCallMetrics] = useState<TalkMetrics | null>(null);
  const [callDifficulty, setCallDifficulty] =
    useState<EnTalkDifficulty>("high");
  const [evaluation, setEvaluation] = useState<TalkEvaluation | null>(null);
  const [scoreModel, setScoreModel] = useState("");
  const [scoreError, setScoreError] = useState("");
  const [scoreSaveError, setScoreSaveError] = useState("");
  const [savingScore, setSavingScore] = useState(false);
  const [copyNotice, setCopyNotice] = useState("");
  const [settings, showSettings] = useState(false);
  const call = useRef<ReturnType<typeof startLiveTalk> | null>(null);
  const request = useRef<AbortController | null>(null);
  const lines = useRef<LiveLine[]>([]);
  const translationsRef = useRef<Readonly<Record<number, LiveTurnHelp>>>({});
  const shownExamplesRef = useRef<Record<number, readonly string[]>>({});
  const aiEndedAtRef = useRef<number | null>(null);
  const responseDelaysRef = useRef<number[]>([]);
  const callKeyRef = useRef("");
  const callStartedAtRef = useRef<number | null>(null);
  const callDurationRef = useRef(0);
  const exampleIndicesRef = useRef<Set<number>>(new Set());
  const metricsRef = useRef<TalkMetrics | null>(null);
  const callDifficultyRef = useRef<EnTalkDifficulty>(enDifficulty);
  const scoreSavedCallRef = useRef("");
  const pendingScoreRowRef = useRef<TalkScore | null>(null);
  const liveTransRequested = useRef(new Set<number>());
  const liveTransQueue = useRef(new Set<number>());
  const liveTransTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const liveTransAborts = useRef(new Set<AbortController>());
  const liveTransPaused = useRef(false);
  const callIdRef = useRef(0);
  const talkLogRef = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const turnEnded = useRef(false);
  const active = useRef(true);
  const connected = useRef(false);
  const consent = useAiConsent("language");
  const key = useGeminiApiKey();

  function stopLiveTranslations() {
    clearTimeout(liveTransTimer.current);
    liveTransTimer.current = undefined;
    liveTransQueue.current.clear();
    for (const controller of liveTransAborts.current) controller.abort();
    liveTransAborts.current.clear();
    setTranslating({});
  }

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
      callIdRef.current++;
      request.current?.abort();
      stopLiveTranslations();
      stop();
      lines.current = [];
      translationsRef.current = {};
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
  useEffect(() => {
    if (!free || !stickToBottom.current) return;
    const el = talkLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [free, transcript, translations, translating]);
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

  const wantsTranslations =
    lang === "ja" || lang === "zh" || (lang === "en" && enDifficulty === "low");

  function flushLiveTranslations(sessionId: number) {
    liveTransTimer.current = undefined;
    const activeWantsTranslations =
      lang === "ja" ||
      lang === "zh" ||
      (lang === "en" && callDifficultyRef.current === "low");
    if (
      !free ||
      !activeWantsTranslations ||
      liveTransPaused.current ||
      !active.current ||
      callIdRef.current !== sessionId ||
      !call.current
    ) {
      liveTransQueue.current.clear();
      return;
    }
    const batch: IndexedLiveLine[] = [];
    for (const index of [...liveTransQueue.current].sort((a, b) => a - b)) {
      const line = lines.current[index];
      if (
        !line ||
        !line.text.trim() ||
        liveTransRequested.current.has(index) ||
        translationsRef.current[index]?.ko
      )
        continue;
      liveTransRequested.current.add(index);
      batch.push({ index, speaker: line.speaker, text: line.text });
    }
    liveTransQueue.current.clear();
    if (!batch.length) return;

    setTranslating((prev) => {
      const next = { ...prev };
      for (const item of batch) next[item.index] = true;
      return next;
    });
    const controller = new AbortController();
    liveTransAborts.current.add(controller);
    void (async () => {
      try {
        const result = await translateLiveLines(lang, batch, {
          signal: controller.signal,
        });
        if (
          !active.current ||
          callIdRef.current !== sessionId ||
          controller.signal.aborted
        )
          return;
        if (Object.keys(result).length) {
          translationsRef.current = { ...translationsRef.current, ...result };
          for (const [k, help] of Object.entries(result)) {
            if (help.replies?.length) {
              shownExamplesRef.current[Number(k)] = help.replies.map(
                (reply) => reply.text,
              );
            }
          }
          setTranslations(translationsRef.current);
        }
      } catch (error) {
        if (
          !active.current ||
          callIdRef.current !== sessionId ||
          controller.signal.aborted
        )
          return;
        if (
          error instanceof GeminiError &&
          (error.code === "quota" || error.status === 429)
        ) {
          if (!liveTransPaused.current) {
            liveTransPaused.current = true;
            stopLiveTranslations();
            setLiveTranslateNotice(
              "번역 한도에 도달해 통화 중 번역과 답 예시를 멈췄어요. 통화는 계속됩니다.",
            );
          }
        }
      } finally {
        liveTransAborts.current.delete(controller);
        if (active.current && callIdRef.current === sessionId) {
          setTranslating((prev) => {
            const next = { ...prev };
            for (const item of batch) delete next[item.index];
            return next;
          });
        }
      }
    })();
  }

  function scheduleLiveTranslate(index: number, sessionId: number) {
    const activeWantsTranslations =
      lang === "ja" ||
      lang === "zh" ||
      (lang === "en" && callDifficultyRef.current === "low");
    if (
      !free ||
      !activeWantsTranslations ||
      liveTransPaused.current ||
      index < 0 ||
      liveTransRequested.current.has(index) ||
      translationsRef.current[index]?.ko ||
      !lines.current[index]?.text.trim()
    )
      return;
    liveTransQueue.current.add(index);
    if (liveTransTimer.current === undefined) {
      liveTransTimer.current = setTimeout(
        () => flushLiveTranslations(sessionId),
        120,
      );
    }
  }

  async function persistTalkScore(row: TalkScore) {
    if (savingScore || scoreSavedCallRef.current === row.callId) return;
    pendingScoreRowRef.current = row;
    setSavingScore(true);
    setScoreSaveError("");
    try {
      await saveTalkScoreOnce(row);
      scoreSavedCallRef.current = row.callId;
      pendingScoreRowRef.current = null;
    } catch {
      scoreSavedCallRef.current = "";
      if (active.current)
        setScoreSaveError("점수를 저장하지 못했어요. 다시 저장해 주세요.");
    } finally {
      if (active.current) setSavingScore(false);
    }
  }

  async function correct(snapshot: LiveLine[]) {
    if (request.current || !active.current) return;
    const already = new Set(
      Object.entries(translationsRef.current)
        .filter(([, help]) => Boolean(help.ko))
        .map(([k]) => Number(k)),
    );
    const callDifficulty = callDifficultyRef.current;
    const callWantsTranslations =
      lang === "ja" ||
      lang === "zh" ||
      (lang === "en" && callDifficulty === "low");
    const hasMissing =
      callWantsTranslations &&
      snapshot.some((line, index) => line.text.trim() && !already.has(index));
    const hasUser = snapshot.some(
      (line) => line.speaker === "user" && line.text.trim(),
    );
    const metrics = metricsRef.current;
    const eligible = Boolean(metrics && !scoreIneligibleReason(metrics));
    const needEvaluation =
      eligible && scoreSavedCallRef.current !== callKeyRef.current;
    if (!hasUser && !hasMissing && !needEvaluation) {
      setCorrections([]);
      return;
    }
    if (document.visibilityState === "hidden") {
      setCorrectionError(
        hasMissing
          ? "앱으로 돌아왔어요. 통화 글을 바탕으로 번역과 교정을 다시 요청할 수 있어요."
          : "앱으로 돌아왔어요. 통화 글을 바탕으로 교정을 다시 요청할 수 있어요.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setCorrecting(true);
    setCorrectionError("");
    setScoreError("");
    try {
      const result = await requestLiveReview(
        lang,
        snapshot,
        { signal: controller.signal },
        {
          alreadyTranslated: already,
          includeEvaluation: needEvaluation,
          exampleTurnIndices: exampleIndicesRef.current,
          ...(lang === "en" ? { difficulty: callDifficulty } : {}),
        },
      );
      if (active.current && !controller.signal.aborted) {
        setCorrections(result.corrections);
        if (Object.keys(result.translations).length) {
          const merged: Record<number, LiveTurnHelp> = {
            ...translationsRef.current,
          };
          for (const [key, ko] of Object.entries(result.translations)) {
            const idx = Number(key);
            merged[idx] = { ...merged[idx], ko };
          }
          translationsRef.current = merged;
          setTranslations(merged);
        }
        if (needEvaluation) {
          if (result.evaluation && metrics) {
            setEvaluation(result.evaluation);
            setScoreModel(result.model);
            const currentCallKey = callKeyRef.current;
            if (currentCallKey && scoreSavedCallRef.current !== currentCallKey) {
              await persistTalkScore({
                ...base(),
                callId: currentCallKey,
                lang,
                date: today(),
                durationSec: callDurationRef.current,
                metrics,
                scores: result.evaluation.scores,
                total: result.evaluation.total,
                exampleRatio: metrics.exampleRatio,
                strength: result.evaluation.strength,
                nextFocus: result.evaluation.nextFocus,
                model: result.model,
                rubricVersion: TALK_RUBRIC_VERSION,
                ...(lang === "en" ? { difficulty: callDifficulty } : {}),
              });
            }
          } else {
            setScoreError("점수를 읽지 못했어요. 다시 채점할 수 있어요.");
          }
        }
      }
    } catch (error) {
      if (active.current && !controller.signal.aborted) {
        if (
          needEvaluation &&
          !scoreSavedCallRef.current &&
          corrections !== undefined
        ) {
          setScoreError(
            error instanceof GeminiError
              ? error.message
              : "점수를 가져오지 못했어요. 다시 시도해 주세요.",
          );
        } else {
          setCorrectionError(
            error instanceof GeminiError
              ? error.message
              : hasMissing
                ? "번역과 교정을 가져오지 못했어요."
                : "교정을 가져오지 못했어요.",
          );
        }
      }
    } finally {
      request.current = null;
      if (active.current) setCorrecting(false);
    }
  }

  function begin() {
    if (call.current || request.current || !consent || !key) return;
    const sessionId = ++callIdRef.current;
    callDifficultyRef.current = enDifficulty;
    setCallDifficulty(enDifficulty);
    callKeyRef.current = crypto.randomUUID();
    callStartedAtRef.current = null;
    callDurationRef.current = 0;
    shownExamplesRef.current = {};
    aiEndedAtRef.current = null;
    responseDelaysRef.current = [];
    exampleIndicesRef.current = new Set();
    metricsRef.current = null;
    scoreSavedCallRef.current = "";
    pendingScoreRowRef.current = null;
    let current =
      free || !lessonLang
        ? undefined
        : startLesson(topicId || topics[0].id, lessonLang);
    showLesson(current);
    connected.current = false;
    turnEnded.current = false;
    lines.current = [];
    translationsRef.current = {};
    liveTransRequested.current.clear();
    liveTransPaused.current = false;
    stopLiveTranslations();
    stickToBottom.current = true;
    setSeconds(0);
    setNotice("");
    setLiveTranslateNotice("");
    setCopyNotice("");
    setTranslations({});
    setCorrections(undefined);
    setCorrectionError("");
    setCallMetrics(null);
    setEvaluation(null);
    setScoreModel("");
    setScoreError("");
    setScoreSaveError("");
    setSavingScore(false);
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
            const now = Date.now();
            callStartedAtRef.current = now;
            startAt(now);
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
            if (speaker === "user" && aiEndedAtRef.current !== null) {
              const deltaSec = (Date.now() - aiEndedAtRef.current) / 1000;
              if (deltaSec >= 0 && deltaSec <= 120) {
                responseDelaysRef.current.push(deltaSec);
              }
              aiEndedAtRef.current = null;
            }
            if (previous && !turnEnded.current && !current) {
              scheduleLiveTranslate(lines.current.length - 1, sessionId);
            }
            lines.current = [...lines.current, { speaker, text }];
          }
          turnEnded.current = false;
          setTranscript(lines.current);
        },
        turnEnd() {
          turnEnded.current = true;
          if (!current && lines.current.at(-1)?.speaker === "ai") {
            aiEndedAtRef.current = Date.now();
          }
          if (!current && lines.current.length > 0) {
            scheduleLiveTranslate(lines.current.length - 1, sessionId);
          }
        },
        end(message) {
          call.current = null;
          stopLiveTranslations();
          if (!active.current) return;
          setStatus("idle");
          callDurationRef.current =
            callStartedAtRef.current !== null
              ? Math.max(
                  0,
                  Math.min(
                    LIVE_LIMIT_SECONDS,
                    Math.round((Date.now() - callStartedAtRef.current) / 1000),
                  ),
                )
              : 0;
          startAt(null);
          setNotice(message ?? "");
          if (!connected.current) showLesson(undefined);
          else if (!current) {
            const exampleIndices = classifyExampleTurns(
              lines.current,
              shownExamplesRef.current,
            );
            exampleIndicesRef.current = exampleIndices;
            const metrics = computeTalkMetrics({
              lang,
              transcript: lines.current,
              exampleTurnIndices: exampleIndices,
              responseDelaysSec: responseDelaysRef.current,
            });
            metricsRef.current = metrics;
            setCallMetrics(metrics);
            void correct(lines.current);
          }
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
      enDifficulty,
    );
  }

  async function copy() {
    const conversation = transcript
      .map((line, index) => {
        const original = `${line.speaker === "user" ? "나" : "AI"}: ${line.text}`;
        const translated = free ? translations[index]?.ko : undefined;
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
  const latestAiIndex = transcript.reduce(
    (last, line, index) => (line.speaker === "ai" ? index : last),
    -1,
  );
  const talk = transcript.map((line, index) => {
    const help = free ? translations[index] : undefined;
    const isAi = line.speaker === "ai";
    const isLatestAi = index === latestAiIndex;
    return (
      <div key={index} className="talk-line">
        <p className="talk-text" style={{ overflowWrap: "anywhere" }}>
          <strong>{isAi ? "AI 말" : "내 말"}</strong>{" "}
          <span lang={lesson ? undefined : lang}>{line.text}</span>
        </p>
        {isAi && help?.reading && (
          <p
            className="talk-reading"
            lang={lang === "zh" ? "zh-Latn" : "ja"}
          >
            {help.reading}
          </p>
        )}
        {isAi && help?.koreanReading && (
          <p className="talk-korean-reading">{help.koreanReading}</p>
        )}
        {help?.ko ? (
          <p className="talk-translation">{help.ko}</p>
        ) : free && translating[index] ? (
          <p className="talk-translation talk-translating">번역 중…</p>
        ) : null}
        {isAi && help?.replies && help.replies.length > 0 && (
          <details
            key={`${index}-${isLatestAi ? "open" : "closed"}`}
            className="talk-replies"
            open={isLatestAi}
          >
            <summary>이렇게 답해 보세요</summary>
            <ul>
              {help.replies.map((reply, rIndex) => (
                <li key={rIndex}>
                  <strong lang={lang}>{reply.text}</strong>
                  {reply.koreanReading && (
                    <p className="talk-reply-pron">{reply.koreanReading}</p>
                  )}
                  {reply.meaning && (
                    <p className="talk-reply-meaning">{reply.meaning}</p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    );
  });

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
      {lang === "en" && (
        <>
          <div className="segmented" role="group" aria-label="영어 회화 난이도">
            {(
              [
                ["high", "상"],
                ["low", "하"],
              ] as const
            ).map(([level, label]) => (
              <button
                key={level}
                type="button"
                aria-pressed={enDifficulty === level}
                className={enDifficulty === level ? "active" : ""}
                disabled={status !== "idle" || correcting}
                onClick={() => {
                  if (enDifficulty === level) return;
                  setPickedEnDiff(level);
                  selectTopic("");
                  void setSetting(EN_TALK_DIFFICULTY_SETTING_KEY, level).catch(
                    () => setNotice("난이도 설정을 저장하지 못했어요."),
                  );
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="muted">
            {enDifficulty === "low"
              ? "하 (중학생 수준): 쉬운 단어로 천천히 한 문장씩 묻고, 한국어 번역과 따라 말할 답 예시를 보여 줘요."
              : "상: 기존 영어 자유 회화 그대로 대화해요."}
          </p>
        </>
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
                translationsRef.current = {};
                liveTransRequested.current.clear();
                liveTransPaused.current = false;
                stopLiveTranslations();
                setTranscript([]);
                setTranslations({});
                setLiveTranslateNotice("");
                setCorrections(undefined);
                setCorrectionError("");
                setCallMetrics(null);
                setEvaluation(null);
                setScoreModel("");
                setScoreError("");
                setScoreSaveError("");
                setSavingScore(false);
                pendingScoreRowRef.current = null;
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
      {liveTranslateNotice && <p role="status">{liveTranslateNotice}</p>}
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
          <div
            className="talk-log"
            ref={talkLogRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottom.current =
                el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
            }}
          >
            {talk}
          </div>
        </>
      )}
      {free && status === "idle" && callMetrics && (
        <TalkScoreCard
          lang={lang}
          difficulty={lang === "en" ? callDifficulty : undefined}
          metrics={callMetrics}
          evaluation={evaluation}
          model={scoreModel}
          ineligibleReason={scoreIneligibleReason(callMetrics)}
          scoreError={scoreError}
          saveError={scoreSaveError}
          savingScore={savingScore}
          retrying={correcting}
          onRetryScore={() => void correct(lines.current)}
          onRetrySave={() => {
            if (pendingScoreRowRef.current)
              void persistTalkScore(pendingScoreRowRef.current);
          }}
        />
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
