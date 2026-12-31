import { useEffect, useRef, useState } from "react";
import {
  GeminiError,
  grantAiConsent,
  useAiConsent,
  useGeminiApiKey,
} from "./ai";
import { today, useRows } from "./data";
import { GeminiFailureText } from "./GeminiRetryNotice";
import GeminiSettings from "./GeminiSettings";
import {
  getLevelTestForm,
  type LevelTestFormNumber,
} from "./lang-data/level-tests";
import {
  addDaysToIsoDate,
  buildLevelTestScoreRow,
  computeLevelTestTotal,
  computeReadingDeliveryResults,
  LEVEL_TEST_FORM_LABELS,
  LEVEL_TEST_INTERVAL_DAYS,
  LEVEL_TEST_MAX_RECORD_SEC,
  LEVEL_TEST_PRIMARY_MODEL,
  MAX_RERECORDS_PER_ITEM,
  requestReadingTranscriptions,
  requestSpeakingEvaluation,
  resolveLevelTestModel,
  type LevelTestResultSummary,
  type ReadingTranscriptionResult,
  type SpeakingEvaluationResult,
} from "./level-test";
import {
  isLevelTestScore,
  saveTalkScoreOnce,
  type TalkLang,
  type TalkScore,
} from "./talk-score";
import { Card } from "./ui";
import {
  createVoiceRecorder,
  idleVoice,
  type VoiceRecorder,
  type VoiceState,
  type VoiceTake,
} from "./voice-recorder";

const LANG_TITLES: Record<TalkLang, string> = {
  ja: "일본어",
  zh: "중국어",
  en: "영어",
};

const SPEAKING_SUBSCORE_LABELS = [
  ["sentence", "문장 만들기"],
  ["vocabulary", "어휘"],
  ["grammar", "문법 정확성"],
  ["flow", "질문에 맞게 답하기"],
] as const;

export default function LevelTest({
  lang,
  formNumber,
  onRecord,
  back,
  onGuardChange,
}: {
  lang: TalkLang;
  formNumber: LevelTestFormNumber;
  onRecord: () => void;
  back: () => void;
  onGuardChange?: (guard: (() => boolean) | null) => void;
}) {
  const form = getLevelTestForm(lang, formNumber);
  const totalItems = form.reading.length + form.speaking.length; // 5 + 4 = 9
  const allScores = useRows("talkScores");
  const prevTests = [...allScores]
    .filter((r) => isLevelTestScore(r) && r.lang === lang)
    .sort((a, b) =>
      a.date === b.date
        ? a.createdAt.localeCompare(b.createdAt)
        : a.date.localeCompare(b.date),
    );

  const consent = useAiConsent("language");
  const key = useGeminiApiKey();

  const [step, setStep] = useState(0); // 0..4 reading, 5..8 speaking, 9 submit/result
  const [voice, setVoice] = useState<VoiceState>(idleVoice);
  const [takes, setTakes] = useState<Record<string, VoiceTake>>({});
  const [reRecords, setReRecords] = useState<Record<string, number>>({});
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [consentError, setConsentError] = useState("");

  const [scoring, setScoring] = useState(false);
  const [scoringStage, setScoringStage] = useState("");
  const [scoreError, setScoreError] = useState("");
  const [result, setResult] = useState<LevelTestResultSummary | null>(null);
  const [savedScoreId, setSavedScoreId] = useState("");
  const [saveError, setSaveError] = useState("");
  const [savingScore, setSavingScore] = useState(false);

  const sessionCallIdRef = useRef(`level-test-${crypto.randomUUID()}`);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const activeItemIdRef = useRef("");
  const wasReRecordRef = useRef(false);
  const previewUrlsRef = useRef<Record<string, string>>({});
  const abortRef = useRef<AbortController | null>(null);
  const readingCacheRef = useRef<ReadingTranscriptionResult | null>(null);
  const speakingCacheRef = useRef<SpeakingEvaluationResult | null>(null);
  const pendingRowRef = useRef<TalkScore | null>(null);

  const isReadingStep = step < form.reading.length;
  const isSpeakingStep = step >= form.reading.length && step < totalItems;
  const isSummaryStep = step >= totalItems;
  const currentReading = isReadingStep ? form.reading[step] : undefined;
  const currentSpeaking = isSpeakingStep
    ? form.speaking[step - form.reading.length]
    : undefined;
  const currentItemId = currentReading?.id ?? currentSpeaking?.id ?? "";

  const recordedCount = Object.keys(takes).length;
  const hasUnsavedRecordings =
    !savedScoreId &&
    (recordedCount > 0 ||
      voice.phase === "recording" ||
      voice.phase === "preparing");

  const hasUnsavedRef = useRef(false);
  useEffect(() => {
    hasUnsavedRef.current = hasUnsavedRecordings;
  }, [hasUnsavedRecordings]);

  function revokeAllPreviews() {
    for (const url of Object.values(previewUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    previewUrlsRef.current = {};
    setPreviewUrls({});
  }

  function discardAllRecordings() {
    abortRef.current?.abort();
    recorderRef.current?.stop("discard");
    recorderRef.current = null;
    setVoice(idleVoice);
    setTakes({});
    revokeAllPreviews();
  }

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recorderRef.current?.stop("discard");
      recorderRef.current = null;
      for (const url of Object.values(previewUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      previewUrlsRef.current = {};
    };
  }, []);

  useEffect(() => {
    if (!hasUnsavedRecordings) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedRecordings]);

  useEffect(() => {
    if (!onGuardChange) return;
    onGuardChange(() => {
      if (!hasUnsavedRef.current) return true;
      return window.confirm(
        "화면을 나가면 녹음한 내용이 모두 버려져요. 정말 나갈까요?",
      );
    });
    return () => onGuardChange(null);
  }, [onGuardChange]);

  function startRecordingFor(itemId: string, isReRecord: boolean) {
    if (voice.phase !== "idle" || scoring) return;
    if (isReRecord && (reRecords[itemId] ?? 0) >= MAX_RERECORDS_PER_ITEM) return;
    onRecord();
    activeItemIdRef.current = itemId;
    wasReRecordRef.current = isReRecord;
    // Invalidate cached scoring results if the user changes a recording.
    readingCacheRef.current = null;
    speakingCacheRef.current = null;
    pendingRowRef.current = null;
    setScoreError("");

    const rec = createVoiceRecorder(
      LEVEL_TEST_MAX_RECORD_SEC,
      (nextState) => {
        setVoice(nextState);
      },
      (take) => {
        const targetId = activeItemIdRef.current;
        const usedReRecord = wasReRecordRef.current;
        recorderRef.current = null;
        setVoice(idleVoice);
        setTakes((prev) => ({ ...prev, [targetId]: take }));
        setSkipped((prev) => ({ ...prev, [targetId]: false }));
        if (usedReRecord) {
          setReRecords((prev) => ({
            ...prev,
            [targetId]: (prev[targetId] ?? 0) + 1,
          }));
        }
        const prevUrl = previewUrlsRef.current[targetId];
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        const nextUrl = URL.createObjectURL(take.blob);
        previewUrlsRef.current = {
          ...previewUrlsRef.current,
          [targetId]: nextUrl,
        };
        setPreviewUrls({ ...previewUrlsRef.current });
      },
    );
    recorderRef.current = rec;
    rec.start();
  }

  function stopRecording() {
    recorderRef.current?.stop("keep");
  }

  function skipItem(itemId: string) {
    if (voice.phase !== "idle" || scoring) return;
    readingCacheRef.current = null;
    speakingCacheRef.current = null;
    pendingRowRef.current = null;
    setScoreError("");
    setSkipped((prev) => ({ ...prev, [itemId]: true }));
    setTakes((prev) => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    const prevUrl = previewUrlsRef.current[itemId];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      const nextUrls = { ...previewUrlsRef.current };
      delete nextUrls[itemId];
      previewUrlsRef.current = nextUrls;
      setPreviewUrls(nextUrls);
    }
    setStep((s) => Math.min(totalItems, s + 1));
  }

  async function persistScore(row: TalkScore) {
    setSavingScore(true);
    setSaveError("");
    try {
      const saved = await saveTalkScoreOnce(row);
      setSavedScoreId(saved.row.id);
      pendingRowRef.current = null;
      // Recordings are never stored; discard them once scored and saved.
      setTakes({});
      revokeAllPreviews();
    } catch {
      setSaveError("점수를 저장하지 못했어요. 다시 저장해 주세요.");
    } finally {
      setSavingScore(false);
    }
  }

  async function submitForScoring() {
    if (scoring) return;
    const readingRecordings = form.reading
      .map((item, idx) => ({
        index: idx + 1,
        take: takes[item.id],
      }))
      .filter((entry): entry is { index: number; take: VoiceTake } =>
        Boolean(entry.take),
      );
    const speakingRecordings = form.speaking
      .map((item, idx) => ({
        index: idx + 1,
        take: takes[item.id],
      }))
      .filter((entry): entry is { index: number; take: VoiceTake } =>
        Boolean(entry.take),
      );

    if (!readingRecordings.length && !speakingRecordings.length) {
      setScoreError("최소 한 문항은 녹음해야 채점할 수 있어요.");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setScoring(true);
    setScoreError("");
    setSaveError("");

    try {
      // Request 1: Reading transcription (never sends ground-truth sentences)
      let readingRes = readingCacheRef.current;
      if (!readingRes) {
        setScoringStage("1/2 · 읽기 녹음을 받아쓰고 있어요...");
        readingRes = await requestReadingTranscriptions(
          lang,
          readingRecordings,
          { signal: controller.signal },
        );
        readingCacheRef.current = readingRes;
      }

      // Request 2: Speaking evaluation
      let speakingRes = speakingCacheRef.current;
      if (!speakingRes) {
        setScoringStage("2/2 · 말하기 답변을 채점하고 있어요...");
        speakingRes = await requestSpeakingEvaluation(
          lang,
          form.speaking,
          speakingRecordings,
          { signal: controller.signal },
        );
        speakingCacheRef.current = speakingRes;
      }

      const recordedReadingSet = new Set(readingRecordings.map((r) => r.index));
      const { readingScore, results: readingItems } =
        computeReadingDeliveryResults(
          lang,
          form.reading,
          readingRes.transcripts,
          recordedReadingSet,
        );
      const { model, differentModel } = resolveLevelTestModel(
        readingRes.model,
        speakingRes.model,
      );
      const total = computeLevelTestTotal(
        readingScore,
        speakingRes.speakingScore,
      );
      const totalDuration = [...readingRecordings, ...speakingRecordings].reduce(
        (sum, r) => sum + r.take.durationSec,
        0,
      );

      const summary: LevelTestResultSummary = {
        form: form.form,
        readingScore,
        speakingScore: speakingRes.speakingScore,
        total,
        scores: speakingRes.scores,
        pronunciationTips: speakingRes.pronunciationTips,
        strength: speakingRes.strength,
        nextFocus: speakingRes.nextFocus,
        readingItems,
        model,
        differentModel,
      };
      setResult(summary);

      const row = buildLevelTestScoreRow({
        callId: sessionCallIdRef.current,
        lang,
        date: today(),
        durationSec: totalDuration,
        form: form.form,
        recordedReadingCount: readingRecordings.length,
        recordedSpeakingCount: speakingRecordings.length,
        readingScore,
        speakingScore: speakingRes.speakingScore,
        scores: speakingRes.scores,
        strength: speakingRes.strength,
        nextFocus: speakingRes.nextFocus,
        model,
      });
      pendingRowRef.current = row;
      await persistScore(row);
    } catch (error) {
      if (error instanceof GeminiError && error.code === "cancelled") return;
      setScoreError(
        error instanceof Error
          ? error.message
          : "채점하지 못했어요. 녹음은 그대로 남아 있으니 다시 채점해 주세요.",
      );
    } finally {
      setScoring(false);
      setScoringStage("");
    }
  }

  function handleBackClick() {
    if (hasUnsavedRecordings) {
      setConfirmExit(true);
      return;
    }
    discardAllRecordings();
    back();
  }

  function confirmDiscardAndLeave() {
    setConfirmExit(false);
    discardAllRecordings();
    back();
  }

  async function acceptConsent() {
    setConsentError("");
    try {
      await grantAiConsent("language");
    } catch {
      setConsentError("동의를 저장하지 못했어요. 다시 시도해 주세요.");
    }
  }

  const prevBeforeThis = prevTests.filter((r) => r.id !== savedScoreId).at(-1);
  const scoreDiff =
    result && prevBeforeThis ? result.total - prevBeforeThis.total : null;
  const nextRecommendedDate = addDaysToIsoDate(
    today(),
    LEVEL_TEST_INTERVAL_DAYS,
  );

  const recordedReadingCount = form.reading.filter((i) => takes[i.id]).length;
  const recordedSpeakingCount = form.speaking.filter((i) => takes[i.id]).length;
  const skippedSpeakingCount = form.speaking.filter(
    (i) => !takes[i.id] && skipped[i.id],
  ).length;

  return (
    <div className="level-test">
      <div className="level-test-head">
        <button
          type="button"
          className="text-button"
          onClick={handleBackClick}
        >
          ← 언어로 돌아가기
        </button>
        <span className="muted">
          {LANG_TITLES[lang]} · {LEVEL_TEST_FORM_LABELS[form.form]}
        </span>
      </div>

      <h1>
        {LANG_TITLES[lang]} 레벨 테스트<span className="accent">.</span>
      </h1>

      {confirmExit && (
        <Card className="level-test-exit-guard">
          <p role="alert">
            화면을 나가면 녹음한 내용이 모두 버려져요. 정말 나갈까요?
          </p>
          <div className="split">
            <button
              type="button"
              className="quiet"
              onClick={() => setConfirmExit(false)}
            >
              계속 진행
            </button>
            <button type="button" onClick={confirmDiscardAndLeave}>
              녹음 버리고 나가기
            </button>
          </div>
        </Card>
      )}

      {!key || settingsOpen ? (
        <Card>
          <p>레벨 테스트 채점을 위해 Gemini API 키를 먼저 입력해 주세요.</p>
          <GeminiSettings />
          {key && (
            <button
              type="button"
              className="quiet"
              onClick={() => setSettingsOpen(false)}
            >
              시험으로 돌아가기
            </button>
          )}
        </Card>
      ) : !consent ? (
        <Card>
          <h2>음성 전송 동의</h2>
          <p>
            레벨 테스트 녹음은 채점을 위해 Gemini로 전송되며, 기기나 백업에는
            저장하지 않고 화면을 나가면 바로 버려요.
          </p>
          <button type="button" onClick={() => void acceptConsent()}>
            언어 연습 전송에 동의
          </button>
          {consentError && <p role="alert">{consentError}</p>}
        </Card>
      ) : result ? (
        <Card className="level-test-result">
          <h2>
            시험 결과 · {LEVEL_TEST_FORM_LABELS[result.form]}
          </h2>
          <div className="talk-score-total">
            <strong>{result.total}점</strong>
            <span className="muted">/ 100점</span>
          </div>
          {scoreDiff !== null ? (
            <p className="level-test-diff">
              지난 시험 대비{" "}
              <strong>
                {scoreDiff > 0
                  ? `+${scoreDiff}점`
                  : scoreDiff < 0
                    ? `${scoreDiff}점`
                    : "변화 없음"}
              </strong>
            </p>
          ) : (
            <p className="muted">첫 레벨 테스트 기록이에요.</p>
          )}
          <div className="talk-metrics-grid">
            <div>
              <span className="muted">읽기 전달력</span>
              <strong>{result.readingScore}점</strong>
            </div>
            <div>
              <span className="muted">말하기 점수</span>
              <strong>{result.speakingScore}점</strong>
            </div>
          </div>
          <div className="talk-subscores">
            {SPEAKING_SUBSCORE_LABELS.map(([subKey, label]) => (
              <div key={subKey} className="talk-subscore-row">
                <span>{label}</span>
                <strong>{result.scores[subKey]} / 5</strong>
              </div>
            ))}
          </div>
          <p>
            <strong>잘한 점</strong> · {result.strength}
          </p>
          <p>
            <strong>다음에 해 볼 것</strong> · {result.nextFocus}
          </p>
          {result.pronunciationTips.length > 0 && (
            <div className="level-test-tips">
              <strong>고칠 발음 조언 (최대 2개)</strong>
              <ul>
                {result.pronunciationTips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="muted">
            채점 모델 · {result.model}
            {result.differentModel && (
              <span className="level-test-model-badge">
                {" "}
                · 기본 모델({LEVEL_TEST_PRIMARY_MODEL}) 대신 다른 모델 채점
              </span>
            )}
          </p>
          <p className="muted">
            다음 권장일 · {nextRecommendedDate} (2주 뒤)
          </p>
          <p className="talk-score-note muted">
            더 일찍 볼 수는 있지만 점수 차이가 작으면 우연일 수 있어요.
          </p>
          {saveError && (
            <>
              <p role="alert">{saveError}</p>
              <button
                type="button"
                disabled={savingScore}
                onClick={() => {
                  if (pendingRowRef.current)
                    void persistScore(pendingRowRef.current);
                }}
              >
                {savingScore ? "저장 중..." : "점수 다시 저장"}
              </button>
            </>
          )}
          <details>
            <summary>읽기 문항별 전달력 ({result.readingItems.length}문항)</summary>
            {result.readingItems.map((item) => (
              <div className="lang-item" key={item.id}>
                <p>
                  <strong>
                    {item.index}번 · {item.skipped ? "넘김 (0점)" : `${item.score}점`}
                  </strong>
                </p>
                <p lang={lang}>{item.expected}</p>
                {!item.skipped && (
                  <p className="muted">
                    들린 말: {item.heard || "(인식된 말 없음)"}
                  </p>
                )}
              </div>
            ))}
          </details>
          <button type="button" onClick={handleBackClick}>
            언어 탭으로 돌아가기
          </button>
        </Card>
      ) : isSummaryStep ? (
        <Card className="level-test-summary">
          <h2>제출 및 채점</h2>
          <p>
            읽기 녹음 <strong>{recordedReadingCount} / {form.reading.length}</strong> ·
            말하기 녹음 <strong>{recordedSpeakingCount} / {form.speaking.length}</strong>
            {skippedSpeakingCount > 0 && ` (넘김 ${skippedSpeakingCount}개)`}
          </p>
          <p className="muted">
            녹음은 기기에 저장되지 않고 채점에만 쓰이며, 화면을 나가면 바로 버려져요.
          </p>
          {scoring && (
            <p role="status">
              {scoringStage || "채점하고 있어요..."}
            </p>
          )}
          {scoreError && (
            <div role="alert">
              <GeminiFailureText message={scoreError} />
            </div>
          )}
          <div className="split">
            <button
              type="button"
              className="quiet"
              disabled={scoring}
              onClick={() => setStep(totalItems - 1)}
            >
              ← 문항으로
            </button>
            <button
              type="button"
              disabled={scoring}
              onClick={() => void submitForScoring()}
            >
              {scoring
                ? "채점 중..."
                : scoreError
                  ? "채점 다시 시도"
                  : "채점 시작"}
            </button>
          </div>
        </Card>
      ) : (
        <Card className="level-test-card">
          <p className="muted">
            {isReadingStep
              ? `읽기 ${step + 1} / ${form.reading.length} · 단계 ${currentReading!.level}`
              : `말하기 ${step - form.reading.length + 1} / ${form.speaking.length} · 단계 ${currentSpeaking!.level}`}
          </p>
          {isReadingStep && currentReading && (
            <div className="level-test-prompt">
              <p className="muted">아래 문장을 소리 내어 읽어 주세요.</p>
              <strong lang={lang}>{currentReading.text}</strong>
              {lang !== "en" && currentReading.reading && (
                <p
                  className="level-test-reading"
                  lang={lang === "zh" ? "zh-Latn" : "ja"}
                >
                  {currentReading.reading}
                </p>
              )}
              {lang !== "en" && currentReading.koreanReading && (
                <p className="pronunciation">{currentReading.koreanReading}</p>
              )}
              <p className="level-test-meaning">{currentReading.meaning}</p>
            </div>
          )}
          {isSpeakingStep && currentSpeaking && (
            <div className="level-test-prompt">
              <p className="muted">질문을 보고 {LANG_TITLES[lang]}로 대답해 주세요.</p>
              <strong lang={lang}>{currentSpeaking.text}</strong>
              {lang !== "en" && currentSpeaking.reading && (
                <p
                  className="level-test-reading"
                  lang={lang === "zh" ? "zh-Latn" : "ja"}
                >
                  {currentSpeaking.reading}
                </p>
              )}
              {lang !== "en" && currentSpeaking.koreanReading && (
                <p className="pronunciation">{currentSpeaking.koreanReading}</p>
              )}
              <p className="level-test-meaning">{currentSpeaking.meaning}</p>
            </div>
          )}

          {voice.error && <p role="alert">{voice.error}</p>}

          <div className="level-test-recorder">
            {voice.phase === "recording" || voice.phase === "preparing" ? (
              <>
                <p role="status">
                  {voice.phase === "preparing"
                    ? "마이크 준비 중..."
                    : `녹음 중 · ${voice.seconds}초 / ${LEVEL_TEST_MAX_RECORD_SEC}초`}
                </p>
                <button type="button" onClick={stopRecording}>
                  녹음 끝
                </button>
              </>
            ) : takes[currentItemId] ? (
              <>
                <p className="muted">
                  녹음 완료 ({takes[currentItemId].durationSec}초)
                </p>
                {previewUrls[currentItemId] && (
                  <audio controls src={previewUrls[currentItemId]} />
                )}
                <div className="split">
                  {(reRecords[currentItemId] ?? 0) < MAX_RERECORDS_PER_ITEM ? (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => startRecordingFor(currentItemId, true)}
                    >
                      다시 녹음 (1회 남음)
                    </button>
                  ) : (
                    <span className="muted level-test-rerecord-done">
                      다시 녹음 1회 사용 완료
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(totalItems, s + 1))}
                  >
                    {step === totalItems - 1 ? "제출 화면 →" : "다음 문항 →"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={voice.phase !== "idle"}
                  onClick={() => startRecordingFor(currentItemId, false)}
                >
                  녹음 시작
                </button>
                <button
                  type="button"
                  className="quiet answer"
                  disabled={voice.phase !== "idle"}
                  onClick={() => skipItem(currentItemId)}
                >
                  모르겠어요
                </button>
              </>
            )}
          </div>

          <div className="lang-pager">
            <button
              type="button"
              className="quiet"
              disabled={step === 0 || voice.phase !== "idle"}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              ← 이전
            </button>
            <span>
              {step + 1} / {totalItems}
            </span>
            <button
              type="button"
              className="quiet"
              disabled={voice.phase !== "idle"}
              onClick={() => setStep((s) => Math.min(totalItems, s + 1))}
            >
              {step === totalItems - 1 ? "제출 →" : "다음 →"}
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
