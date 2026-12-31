import { GeminiFailureText } from "./GeminiRetryNotice";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  base,
  db,
  deleteRecording,
  getRecording,
  isQuotaExceededError,
  localDate,
  markRecordingAnalyzed,
  QUOTA_EXCEEDED_USER_MESSAGE,
  RecordingQuotaError,
  remove,
  save,
  saveRecording,
  today,
  useRows,
  useUnanalyzedRecordings,
  type AiChatMessage,
  type AiFeedback,
  type Piece,
  type Practice,
  type Recording,
} from "./data";
import {
  GeminiError,
  getGeminiApiKey,
  grantAiConsent,
  hasAiConsent,
  useAiConsent,
  useGeminiApiKey,
  useGeminiModel,
} from "./ai";
import {
  askPianoFollowUp,
  confidenceLabel,
  requestPianoFeedback,
} from "./gemini";
import {
  enterRecordingAudioSession,
  formatClock,
  getRecorderOptions,
  getRecordingConstraints,
  maxDurationFor,
  permissionErrorMessage,
  seekTargetForTimestamp,
  stopStreamTracks,
  WARNING_BEFORE_END_SEC,
  type FacingMode,
  type MediaKind,
} from "./piano-media";
import { Card, Delete, Empty, Field } from "./ui";

type ViewMode =
  | "closed"
  | "prepare"
  | "preparing"
  | "recording"
  | "stopping"
  | "review"
  | "pending"
  | "detail"
  | "history";

type StopAction =
  "finish" | "discard" | "restart" | "interrupt" | "interrupt-hide";

interface DraftRecording {
  id: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
  mediaKind: MediaKind;
  createdAt: string;
  persisted: boolean;
}

export interface PendingFeedbackSave {
  recordingId: string;
  feedback: AiFeedback;
  persistedDraft: boolean;
}

export type PendingFeedbackSaveMap = Record<string, PendingFeedbackSave>;

export function setPendingFeedbackSaveForRecording(
  map: PendingFeedbackSaveMap,
  entry: PendingFeedbackSave,
): PendingFeedbackSaveMap {
  return { ...map, [entry.recordingId]: entry };
}

export function removePendingFeedbackSaveForRecording(
  map: PendingFeedbackSaveMap,
  recordingId: string,
): PendingFeedbackSaveMap {
  if (!(recordingId in map)) return map;
  const next = { ...map };
  delete next[recordingId];
  return next;
}

export function getPendingFeedbackSaveForRecording(
  map: PendingFeedbackSaveMap,
  recordingId: string | null | undefined,
): PendingFeedbackSave | null {
  if (!recordingId) return null;
  return map[recordingId] ?? null;
}

export function replaceMemoryDraftPreservingPending(params: {
  currentMemoryDraft: Recording | null;
  nextMemoryDraft: Recording;
  pendingSaves: PendingFeedbackSaveMap;
}): {
  memoryDraft: Recording;
  pendingSaves: PendingFeedbackSaveMap;
  replacedPrevious: boolean;
  preservedPreviousPending: boolean;
} {
  const previousId = params.currentMemoryDraft?.id ?? null;
  const preservedPreviousPending = Boolean(
    previousId && params.pendingSaves[previousId],
  );
  return {
    memoryDraft: params.nextMemoryDraft,
    pendingSaves: params.pendingSaves,
    replacedPrevious: Boolean(previousId),
    preservedPreviousPending,
  };
}

export function listOrphanPendingFeedbackSaves(params: {
  pendingSaves: PendingFeedbackSaveMap;
  memoryDraftId: string | null;
  unanalyzedRecordingIds: Iterable<string>;
}): PendingFeedbackSave[] {
  const visibleRecordingIds = new Set(params.unanalyzedRecordingIds);
  if (params.memoryDraftId) visibleRecordingIds.add(params.memoryDraftId);
  return Object.values(params.pendingSaves)
    .filter((entry) => !visibleRecordingIds.has(entry.recordingId))
    .sort((a, b) => b.feedback.createdAt.localeCompare(a.feedback.createdAt));
}

export async function commitFeedbackSave(params: {
  feedback: AiFeedback;
  draft: { id: string; persisted: boolean };
  saveFeedback?: (row: AiFeedback) => Promise<void>;
  markAnalyzed?: (id: string) => Promise<void>;
  releaseMemoryDraft?: (id: string) => void;
}): Promise<{ quotaWarning: string }> {
  const saveFeedback =
    params.saveFeedback ?? ((row: AiFeedback) => save("aiFeedbacks", row));
  const markAnalyzed = params.markAnalyzed ?? markRecordingAnalyzed;
  await saveFeedback(params.feedback);
  if (params.draft.persisted) {
    await markAnalyzed(params.draft.id).catch(() => {});
    return { quotaWarning: "" };
  }
  params.releaseMemoryDraft?.(params.draft.id);
  return {
    quotaWarning:
      "지적 내용을 저장했습니다. 저장 공간이 부족해 녹음 파일은 남기지 않았습니다.",
  };
}

interface PianoAiFeedbackProps {
  pieces: Piece[];
  practices: Practice[];
  visible?: boolean;
  onStopMetronome: () => void;
  onRecordingBusyChange?: (busy: boolean) => void;
  onOpenSettings?: () => void;
  onCreatePracticeForFeedback: (feedback: AiFeedback) => void;
}

const SHORT_RECORDING_DISCARD_NOTICE = "1초 미만 녹음은 저장하지 않았습니다.";
const MEMORY_TEMP_BADGE = "앱을 닫으면 사라져요";
const MEMORY_TEMP_REPLACED_NOTICE =
  "이전에 임시 보관하던 녹음은 사라지고 새 녹음으로 바뀌었습니다. 이 녹음은 앱을 닫으면 사라져요";
const MEMORY_TEMP_REPLACED_WITH_PENDING_NOTICE =
  "이전에 임시 보관하던 녹음은 사라지고 새 녹음으로 바뀌었지만, 아직 저장하지 못한 이전 지적 결과 글은 지난 피드백에 남아 있습니다. 이 녹음은 앱을 닫으면 사라져요";

function localDateFromIso(iso: string): string {
  return Number.isFinite(Date.parse(iso)) ? localDate(new Date(iso)) : today();
}

const PIANO_INPUTS_KEY = "mylife.piano-feedback-inputs";
function savedPianoInputs() {
  try {
    const record = JSON.parse(localStorage.getItem(PIANO_INPUTS_KEY) ?? "null");
    return {
      pieceId: typeof record?.pieceId === "string" ? record.pieceId : "",
      section:
        typeof record?.section === "string" ? record.section.slice(0, 160) : "",
    };
  } catch {
    return { pieceId: "", section: "" };
  }
}

function rememberPianoInputs(
  update: Partial<ReturnType<typeof savedPianoInputs>>,
) {
  try {
    localStorage.setItem(
      PIANO_INPUTS_KEY,
      JSON.stringify({ ...savedPianoInputs(), ...update }),
    );
  } catch {
    /* The fields remain usable without browser storage. */
  }
}

function positiveBpm(value: string | number | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function PianoAiFeedback({
  pieces,
  practices,
  visible = true,
  onStopMetronome,
  onRecordingBusyChange,
  onOpenSettings,
  onCreatePracticeForFeedback,
}: PianoAiFeedbackProps) {
  const feedbacks = useRows("aiFeedbacks");
  const unanalyzedRecordings = useUnanalyzedRecordings();
  const apiKey = useGeminiApiKey();
  const model = useGeminiModel();
  const consentGiven = useAiConsent("piano");

  const [mode, setMode] = useState<ViewMode>("closed");
  const [selectedPieceId, setSelectedPieceId] = useState(
    () => savedPianoInputs().pieceId,
  );
  const [section, setSection] = useState(() => savedPianoInputs().section);
  const [playedBpm, setPlayedBpm] = useState("");
  const [focus, setFocus] = useState("");
  const [mediaKind, setMediaKind] = useState<MediaKind>("audio");
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");

  const [elapsedSec, setElapsedSec] = useState(0);
  const [level, setLevel] = useState(0);
  const [statusNotice, setStatusNotice] = useState("");
  const [errorNotice, setErrorNotice] = useState("");
  const [errorCode, setErrorCode] = useState<string>("");

  const [draftRecording, setDraftRecording] = useState<DraftRecording | null>(
    null,
  );
  const [memoryDraft, setMemoryDraft] = useState<Recording | null>(null);
  const [pendingFeedbackSaves, setPendingFeedbackSaves] =
    useState<PendingFeedbackSaveMap>({});
  const [activePendingRecordingId, setActivePendingRecordingId] = useState<
    string | null
  >(null);
  const [showConsent, setShowConsent] = useState(false);
  const [showChatConsent, setShowChatConsent] = useState(false);
  const feedbackBusy = useRef(false);
  const chatBusy = useRef(false);
  const [sending, setSending] = useState(false);

  const [activeFeedbackId, setActiveFeedbackId] = useState<string | null>(null);
  const [loadedMedia, setLoadedMedia] = useState<{
    recordingId: string;
    recording: Recording | null;
    url: string;
  } | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [chatErrorCode, setChatErrorCode] = useState("");

  // Live recording & state-machine refs
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const startedAtIsoRef = useRef("");
  const stoppedAtRef = useRef(0);
  const stopActionRef = useRef<StopAction>("finish");
  const stopNoticeRef = useRef("");
  const meterCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const restoreAudioSessionRef = useRef<(() => void) | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const detailPlayerRef = useRef<HTMLMediaElement | null>(null);

  const preparingRef = useRef(false);
  const recordingActiveRef = useRef(false);
  const stoppingRef = useRef(false);
  const requestSeqRef = useRef(0);
  const visibleRef = useRef(visible);
  const modeRef = useRef<ViewMode>(mode);
  const unmountedRef = useRef(false);
  const selectedPieceIdRef = useRef(selectedPieceId);
  const playedBpmRef = useRef(playedBpm);
  const sectionRef = useRef(section);
  const focusRef = useRef(focus);
  const draftRecordingRef = useRef<DraftRecording | null>(draftRecording);
  const memoryDraftRef = useRef<Recording | null>(memoryDraft);
  const pendingFeedbackSavesRef =
    useRef<PendingFeedbackSaveMap>(pendingFeedbackSaves);

  const restartRef = useRef<(kind: MediaKind, facing: FacingMode) => void>(
    () => {},
  );

  useEffect(() => {
    visibleRef.current = visible;
    modeRef.current = mode;
    selectedPieceIdRef.current = selectedPieceId;
    playedBpmRef.current = playedBpm;
    sectionRef.current = section;
    focusRef.current = focus;
    draftRecordingRef.current = draftRecording;
    memoryDraftRef.current = memoryDraft;
    pendingFeedbackSavesRef.current = pendingFeedbackSaves;
  }, [
    visible,
    mode,
    selectedPieceId,
    playedBpm,
    section,
    focus,
    draftRecording,
    memoryDraft,
    pendingFeedbackSaves,
  ]);

  const updatePendingFeedbackSaves = useCallback(
    (updater: (prev: PendingFeedbackSaveMap) => PendingFeedbackSaveMap) => {
      setPendingFeedbackSaves((prev) => {
        const next = updater(prev);
        pendingFeedbackSavesRef.current = next;
        return next;
      });
    },
    [],
  );

  const activeFeedback =
    feedbacks.find((f) => f.id === activeFeedbackId) ?? null;

  const draftUrl = useMemo(
    () => (draftRecording ? URL.createObjectURL(draftRecording.blob) : ""),
    [draftRecording],
  );
  useEffect(() => {
    return () => {
      if (draftUrl) URL.revokeObjectURL(draftUrl);
    };
  }, [draftUrl]);

  const wantedRecordingId =
    mode === "detail" ? (activeFeedback?.recordingId ?? null) : null;
  const detailLoadingMedia =
    wantedRecordingId !== null &&
    loadedMedia?.recordingId !== wantedRecordingId;
  const detailRecording =
    wantedRecordingId !== null && loadedMedia?.recordingId === wantedRecordingId
      ? loadedMedia.recording
      : null;
  const detailMediaUrl =
    wantedRecordingId !== null && loadedMedia?.recordingId === wantedRecordingId
      ? loadedMedia.url
      : "";

  // Load recording from IndexedDB when viewing a feedback detail
  useEffect(() => {
    if (!wantedRecordingId) return;
    let active = true;
    let currentUrl = "";
    void getRecording(wantedRecordingId)
      .then((rec) => {
        if (!active) return;
        currentUrl = rec ? URL.createObjectURL(rec.blob) : "";
        setLoadedMedia({
          recordingId: wantedRecordingId,
          recording: rec ?? null,
          url: currentUrl,
        });
      })
      .catch(() => {
        if (!active) return;
        setLoadedMedia({
          recordingId: wantedRecordingId,
          recording: null,
          url: "",
        });
      });
    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [wantedRecordingId]);

  const setViewMode = useCallback((next: ViewMode) => {
    modeRef.current = next;
    setMode(next);
  }, []);

  const cleanupHardware = useCallback(() => {
    recordingActiveRef.current = false;
    if (clockTimerRef.current) {
      clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
    if (meterTimerRef.current) {
      clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (meterCtxRef.current) {
      void meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    stopStreamTracks(streamRef.current);
    streamRef.current = null;
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    if (restoreAudioSessionRef.current) {
      restoreAudioSessionRef.current();
      restoreAudioSessionRef.current = null;
    }
    setLevel(0);
  }, []);

  const deleteCurrentDraft = useCallback(() => {
    const existing = draftRecordingRef.current;
    if (existing?.persisted) {
      void deleteRecording(existing.id).catch(() => {});
    }
    if (existing && memoryDraftRef.current?.id === existing.id) {
      memoryDraftRef.current = null;
      setMemoryDraft(null);
    }
    if (existing) {
      updatePendingFeedbackSaves((prev) =>
        removePendingFeedbackSaveForRecording(prev, existing.id),
      );
    }
    draftRecordingRef.current = null;
    setDraftRecording(null);
  }, [updatePendingFeedbackSaves]);

  const persistCompletedDraft = useCallback(
    async (
      blob: Blob,
      rawMime: string,
      durationSec: number,
      kind: MediaKind,
      recordedAtIso: string,
      extraNotice: string,
    ) => {
      const id = crypto.randomUUID();
      const draftMeta = {
        pieceId: selectedPieceIdRef.current || null,
        targetBpm:
          positiveBpm(
            pieces.find((piece) => piece.id === selectedPieceIdRef.current)
              ?.targetBpm,
          ) ?? null,
        section: sectionRef.current.trim(),
        playedBpm: positiveBpm(playedBpmRef.current),
        focus: focusRef.current.trim(),
        mediaKind: kind,
      };
      const record: Recording = {
        id,
        blob,
        mimeType: rawMime,
        durationSec,
        createdAt: recordedAtIso,
        draftMeta,
      };
      try {
        await saveRecording(record);
        if (unmountedRef.current) return;
        const savedDraft: DraftRecording = {
          id,
          blob,
          mimeType: rawMime,
          durationSec,
          mediaKind: kind,
          createdAt: recordedAtIso,
          persisted: true,
        };
        draftRecordingRef.current = savedDraft;
        setDraftRecording(savedDraft);
        setStatusNotice(extraNotice);
        setViewMode("review");
      } catch (err) {
        if (unmountedRef.current) return;
        const replaced = replaceMemoryDraftPreservingPending({
          currentMemoryDraft: memoryDraftRef.current,
          nextMemoryDraft: record,
          pendingSaves: pendingFeedbackSavesRef.current,
        });
        memoryDraftRef.current = replaced.memoryDraft;
        setMemoryDraft(replaced.memoryDraft);
        const quotaMsg = replaced.preservedPreviousPending
          ? MEMORY_TEMP_REPLACED_WITH_PENDING_NOTICE
          : replaced.replacedPrevious
            ? MEMORY_TEMP_REPLACED_NOTICE
            : err instanceof RecordingQuotaError
              ? QUOTA_EXCEEDED_USER_MESSAGE
              : `${QUOTA_EXCEEDED_USER_MESSAGE} (저장 공간 오류)`;
        const memDraft: DraftRecording = {
          id,
          blob,
          mimeType: rawMime,
          durationSec,
          mediaKind: kind,
          createdAt: recordedAtIso,
          persisted: false,
        };
        draftRecordingRef.current = memDraft;
        setDraftRecording(memDraft);
        setStatusNotice(extraNotice ? `${extraNotice} ${quotaMsg}` : quotaMsg);
        setViewMode("review");
      }
    },
    [pieces, setViewMode],
  );

  // M1 + M2: Always cancel pending preparation, release hardware, and move cleanly to target mode
  const cancelPendingPreparation = useCallback(
    (nextMode: "prepare" | "closed" = "prepare") => {
      const wasPreparing = preparingRef.current;
      requestSeqRef.current++;
      preparingRef.current = false;
      if (wasPreparing) {
        cleanupHardware();
        onRecordingBusyChange?.(false);
      }
      if (
        !unmountedRef.current &&
        (wasPreparing || modeRef.current === "preparing")
      ) {
        modeRef.current = nextMode;
        void Promise.resolve().then(() => {
          if (!unmountedRef.current) setMode(nextMode);
        });
      }
    },
    [cleanupHardware, onRecordingBusyChange],
  );

  const stopRecordingWithAction = useCallback(
    (action: StopAction, interruptionNotice = "") => {
      // M2 + R2: Never corrupt an already-stopping recorder; only downgrade a pending restart on hide/discard
      if (stoppingRef.current) {
        if (
          stopActionRef.current === "restart" &&
          (action === "discard" ||
            action === "interrupt" ||
            action === "interrupt-hide")
        ) {
          stopActionRef.current = "discard";
        }
        return;
      }

      const recorder = recorderRef.current;
      if (recorder) {
        stoppingRef.current = true;
        recordingActiveRef.current = false;
        stoppedAtRef.current = Date.now();
        stopActionRef.current = action;
        stopNoticeRef.current = interruptionNotice;
        setViewMode("stopping");

        if (clockTimerRef.current) {
          clearInterval(clockTimerRef.current);
          clockTimerRef.current = null;
        }
        if (meterTimerRef.current) {
          clearInterval(meterTimerRef.current);
          meterTimerRef.current = null;
        }
        if (meterCtxRef.current) {
          void meterCtxRef.current.close().catch(() => {});
          meterCtxRef.current = null;
        }
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = null;
        }
        if (wakeLockRef.current) {
          void wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        if (restoreAudioSessionRef.current) {
          restoreAudioSessionRef.current();
          restoreAudioSessionRef.current = null;
        }
        setLevel(0);

        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            /* Recorder already finalizing; onstop will still deliver chunks. */
          }
        }
        stopStreamTracks(streamRef.current);
        streamRef.current = null;
        return;
      }

      // Only reset chunks when no started recorder exists
      if (preparingRef.current || modeRef.current === "preparing") {
        cancelPendingPreparation("prepare");
        return;
      }
      chunksRef.current = [];
      stoppingRef.current = false;
      cleanupHardware();
      onRecordingBusyChange?.(false);
      if (action === "discard") setViewMode("prepare");
    },
    [
      cancelPendingPreparation,
      cleanupHardware,
      onRecordingBusyChange,
      setViewMode,
    ],
  );

  // Start recording with explicit preparing state & visibility/seq race guards (M1, M2, R3)
  const startRecording = useCallback(
    async (kind: MediaKind, facing: FacingMode, isRestart = false) => {
      if (
        (!isRestart && (preparingRef.current || recordingActiveRef.current)) ||
        stoppingRef.current ||
        !visibleRef.current ||
        document.visibilityState === "hidden"
      ) {
        if (isRestart && !unmountedRef.current) {
          onRecordingBusyChange?.(false);
          setViewMode("prepare");
        }
        return;
      }

      const seq = ++requestSeqRef.current;
      preparingRef.current = true;
      onRecordingBusyChange?.(true);
      setViewMode("preparing");

      setErrorNotice("");
      setErrorCode("");
      setStatusNotice("");
      setShowConsent(false);
      draftRecordingRef.current = null;
      setDraftRecording(null);

      // Clean up any stray hardware before opening a new stream (R3)
      cleanupHardware();

      // Stop metronome before recording
      onStopMetronome();

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        preparingRef.current = false;
        onRecordingBusyChange?.(false);
        setErrorNotice("이 브라우저에서는 녹음 기능을 지원하지 않습니다.");
        setViewMode("prepare");
        return;
      }

      // R3: Create/resume level-meter AudioContext inside user gesture before awaiting getUserMedia
      try {
        const AudioCtx =
          globalThis.AudioContext ??
          (
            globalThis as typeof globalThis & {
              webkitAudioContext?: typeof AudioContext;
            }
          ).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          meterCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            void ctx.resume().catch(() => {});
          }
        }
      } catch {
        /* Level meter optional. */
      }

      // Switch iOS audioSession away from "playback" during recording
      restoreAudioSessionRef.current = enterRecordingAudioSession();

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          getRecordingConstraints(kind, facing),
        );
      } catch (err) {
        if (seq === requestSeqRef.current) {
          preparingRef.current = false;
          cleanupHardware();
          onRecordingBusyChange?.(false);
          setErrorNotice(permissionErrorMessage(err, kind));
          setViewMode("prepare");
        }
        return;
      }

      const isAborted = () =>
        seq !== requestSeqRef.current ||
        unmountedRef.current ||
        !visibleRef.current ||
        document.visibilityState === "hidden" ||
        modeRef.current === "closed";

      // M1 + R3: Discard late stream if app hid, tab moved, closed, or superseded while awaiting
      if (isAborted()) {
        stopStreamTracks(stream);
        if (seq === requestSeqRef.current) {
          preparingRef.current = false;
          cleanupHardware();
          onRecordingBusyChange?.(false);
          if (!unmountedRef.current && modeRef.current !== "closed") {
            setViewMode("prepare");
          }
        }
        return;
      }

      if (streamRef.current) stopStreamTracks(streamRef.current);
      streamRef.current = stream;

      // Request Wake Lock if supported
      if ("wakeLock" in navigator && navigator.wakeLock?.request) {
        try {
          const sentinel = await navigator.wakeLock.request("screen");
          if (isAborted()) {
            void sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        } catch {
          /* Wake lock optional. */
        }
      }

      // Re-verify after Wake Lock await (M1 + R3)
      if (isAborted()) {
        stopStreamTracks(stream);
        if (seq === requestSeqRef.current) {
          preparingRef.current = false;
          cleanupHardware();
          onRecordingBusyChange?.(false);
          if (!unmountedRef.current && modeRef.current !== "closed") {
            setViewMode("prepare");
          }
        }
        return;
      }

      preparingRef.current = false;
      recordingActiveRef.current = true;
      stoppingRef.current = false;
      chunksRef.current = [];
      stopActionRef.current = "finish";
      stopNoticeRef.current = "";

      // Wire real-time input level meter via AnalyserNode
      try {
        const ctx = meterCtxRef.current;
        if (ctx && ctx.state !== "closed") {
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.fftSize);
          meterTimerRef.current = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            setLevel(Math.min(100, Math.round(rms * 260)));
          }, 80);
        }
      } catch {
        /* Level meter optional when AudioContext unavailable. */
      }

      // Create MediaRecorder
      let recorder: MediaRecorder;
      const options = getRecorderOptions(kind);
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          cleanupHardware();
          onRecordingBusyChange?.(false);
          setErrorNotice("녹음기를 시작하지 못했습니다. 다시 시도해 주세요.");
          setViewMode("prepare");
          return;
        }
      }
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const action = stopActionRef.current;
        const notice = stopNoticeRef.current;
        const effectiveEndMs = stoppedAtRef.current || Date.now();
        stoppedAtRef.current = 0;
        const rawElapsedSec = Math.max(
          0,
          (effectiveEndMs - startedAtRef.current) / 1000,
        );
        const recordedAtIso =
          startedAtIsoRef.current ||
          new Date(startedAtRef.current).toISOString();
        const rawMime =
          recorder.mimeType ||
          options.mimeType ||
          (kind === "video" ? "video/webm" : "audio/webm");
        const collected = chunksRef.current.slice();
        chunksRef.current = [];
        recorderRef.current = null;
        stoppingRef.current = false;
        cleanupHardware();

        if (unmountedRef.current) return;

        if (action === "discard") {
          onRecordingBusyChange?.(false);
          setViewMode("prepare");
          return;
        }
        if (action === "restart") {
          if (
            !visibleRef.current ||
            document.visibilityState === "hidden" ||
            modeRef.current === "closed"
          ) {
            onRecordingBusyChange?.(false);
            if (modeRef.current !== "closed") setViewMode("prepare");
            return;
          }
          restartRef.current(kind, facing);
          return;
        }

        onRecordingBusyChange?.(false);

        // Design Decision 1 + stop-time measurement: discard recordings shorter than 1 second
        if (rawElapsedSec < 1) {
          setStatusNotice(SHORT_RECORDING_DISCARD_NOTICE);
          setViewMode("prepare");
          return;
        }

        if (!collected.length) {
          setErrorNotice("녹음된 데이터가 비어 있습니다. 다시 시도해 주세요.");
          setViewMode("prepare");
          return;
        }

        const blob = new Blob(collected, { type: rawMime });
        const durationSec = Math.round(rawElapsedSec * 10) / 10;
        void persistCompletedDraft(
          blob,
          rawMime,
          durationSec,
          kind,
          recordedAtIso,
          notice,
        );
      };

      // Handle unexpected track interruption (phone call, camera/mic disconnect)
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (recordingActiveRef.current && !stoppingRef.current) {
            stopRecordingWithAction(
              "interrupt",
              "입력이 중단되어 그때까지 녹음된 내용을 보존했습니다.",
            );
          }
        });
      }

      const startMs = Date.now();
      startedAtRef.current = startMs;
      startedAtIsoRef.current = new Date(startMs).toISOString();
      stoppedAtRef.current = 0;
      setElapsedSec(0);
      setViewMode("recording");

      const maxSec = maxDurationFor(kind);
      clockTimerRef.current = setInterval(() => {
        const sec = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setElapsedSec(sec);
        if (sec >= maxSec) {
          stopRecordingWithAction(
            "finish",
            `최대 녹음 시간(${Math.floor(maxSec / 60)}분)에 도달해 자동으로 완료했습니다.`,
          );
        }
      }, 250);

      try {
        recorder.start(500);
      } catch {
        try {
          recorder.start();
        } catch {
          recorderRef.current = null;
          cleanupHardware();
          onRecordingBusyChange?.(false);
          setErrorNotice("녹음기를 시작하지 못했습니다. 다시 시도해 주세요.");
          setViewMode("prepare");
        }
      }
    },
    [
      cleanupHardware,
      onRecordingBusyChange,
      onStopMetronome,
      persistCompletedDraft,
      setViewMode,
      stopRecordingWithAction,
    ],
  );

  useEffect(() => {
    restartRef.current = (kind, facing) => {
      void startRecording(kind, facing, true);
    };
  }, [startRecording]);

  // R1 + D1 + M2: Immediately stop/cancel when navigating away from Piano or opening Settings
  useEffect(() => {
    if (visible) return;
    if (preparingRef.current || modeRef.current === "preparing") {
      cancelPendingPreparation("prepare");
      return;
    }
    if (stoppingRef.current) {
      if (stopActionRef.current === "restart")
        stopActionRef.current = "discard";
      return;
    }
    if (recordingActiveRef.current) {
      stopRecordingWithAction(
        "interrupt-hide",
        "다른 화면으로 이동해 녹음을 마치고 보존했습니다.",
      );
    }
  }, [visible, cancelPendingPreparation, stopRecordingWithAction]);

  // Attach live stream to video preview element in video recording mode
  useEffect(() => {
    if (
      mode === "recording" &&
      mediaKind === "video" &&
      videoPreviewRef.current &&
      streamRef.current
    ) {
      videoPreviewRef.current.srcObject = streamRef.current;
    }
  }, [mode, mediaKind]);

  // M1 + R2: Handle app switch / phone call across preparing, recording, AND stopping
  useEffect(() => {
    if (mode !== "preparing" && mode !== "recording" && mode !== "stopping")
      return;
    const handleInterrupt = () => {
      if (preparingRef.current || modeRef.current === "preparing") {
        cancelPendingPreparation("prepare");
        return;
      }
      if (stoppingRef.current) {
        if (stopActionRef.current === "restart")
          stopActionRef.current = "discard";
        return;
      }
      if (recordingActiveRef.current) {
        stopRecordingWithAction(
          "interrupt",
          "화면 전환 또는 통화로 녹음이 중단되어 그때까지 녹음된 내용을 보존했습니다.",
        );
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") handleInterrupt();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", handleInterrupt);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", handleInterrupt);
    };
  }, [mode, cancelPendingPreparation, stopRecordingWithAction]);

  // Cleanup everything on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      cancelPendingPreparation("prepare");
      stopActionRef.current = "discard";
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          /* Ignore on unmount. */
        }
      }
      cleanupHardware();
      onRecordingBusyChange?.(false);
    };
  }, [cancelPendingPreparation, cleanupHardware, onRecordingBusyChange]);

  const openUnanalyzedRecording = (rec: Recording, persisted: boolean) => {
    const inferredKind: MediaKind =
      rec.draftMeta?.mediaKind ??
      (rec.mimeType.startsWith("video/") ? "video" : "audio");
    const saved = savedPianoInputs();
    setSelectedPieceId(
      rec.draftMeta ? (rec.draftMeta.pieceId ?? "") : saved.pieceId,
    );
    setSection(rec.draftMeta?.section ?? saved.section);
    setPlayedBpm(
      rec.draftMeta?.playedBpm ? String(rec.draftMeta.playedBpm) : "",
    );
    setFocus(rec.draftMeta?.focus ?? "");
    setMediaKind(inferredKind);
    const loaded: DraftRecording = {
      id: rec.id,
      blob: rec.blob,
      mimeType: rec.mimeType,
      durationSec: rec.durationSec,
      mediaKind: inferredKind,
      createdAt: rec.createdAt,
      persisted,
    };
    draftRecordingRef.current = loaded;
    setDraftRecording(loaded);
    setActivePendingRecordingId(null);
    setErrorNotice("");
    setErrorCode("");
    setStatusNotice(persisted ? "" : QUOTA_EXCEEDED_USER_MESSAGE);
    setShowConsent(false);
    setViewMode("review");
  };

  const openPendingOnlyFeedback = (pending: PendingFeedbackSave) => {
    draftRecordingRef.current = null;
    setDraftRecording(null);
    setActivePendingRecordingId(pending.recordingId);
    setErrorNotice("");
    setErrorCode("");
    setStatusNotice("");
    setShowConsent(false);
    setViewMode("pending");
  };

  const discardPendingOnlyFeedback = (recordingId: string) => {
    updatePendingFeedbackSaves((prev) =>
      removePendingFeedbackSaveForRecording(prev, recordingId),
    );
    setActivePendingRecordingId(null);
    setErrorNotice("");
    setErrorCode("");
    setStatusNotice("");
    setViewMode("history");
  };

  const savePendingFeedback = async (pending: PendingFeedbackSave) => {
    if (sending) return;
    setErrorNotice("");
    setErrorCode("");
    setStatusNotice("");
    setSending(true);
    try {
      const { quotaWarning } = await commitFeedbackSave({
        feedback: pending.feedback,
        draft: { id: pending.recordingId, persisted: pending.persistedDraft },
        releaseMemoryDraft: (id) => {
          if (memoryDraftRef.current?.id === id) {
            memoryDraftRef.current = null;
            setMemoryDraft(null);
          }
        },
      });
      updatePendingFeedbackSaves((prev) =>
        removePendingFeedbackSaveForRecording(prev, pending.recordingId),
      );
      if (draftRecordingRef.current?.id === pending.recordingId) {
        draftRecordingRef.current = null;
        setDraftRecording(null);
      }
      if (activePendingRecordingId === pending.recordingId) {
        setActivePendingRecordingId(null);
      }
      setActiveFeedbackId(pending.feedback.id);
      setStatusNotice(quotaWarning);
      setViewMode("detail");
    } catch (err) {
      updatePendingFeedbackSaves((prev) =>
        setPendingFeedbackSaveForRecording(prev, pending),
      );
      setErrorCode("save");
      setErrorNotice(
        isQuotaExceededError(err)
          ? "저장 공간이 부족해 지적 결과를 저장하지 못했습니다. 기기 공간을 확보한 뒤 ‘결과 다시 저장’을 누르면 녹음을 다시 보내지 않고 저장할 수 있어요."
          : "지적 결과는 받았지만 기기에 저장하지 못했습니다. 녹음을 다시 보내지 않고 ‘결과 다시 저장’으로 다시 시도해 주세요.",
      );
    } finally {
      setSending(false);
    }
  };

  const sendForFeedback = async (confirmConsent = false) => {
    if (!draftRecording || sending || feedbackBusy.current) return;
    const existingPending = getPendingFeedbackSaveForRecording(
      pendingFeedbackSaves,
      draftRecording.id,
    );
    if (existingPending) {
      await savePendingFeedback(existingPending);
      return;
    }
    feedbackBusy.current = true;
    setSending(true);
    let pendingToSave: PendingFeedbackSave | null = null;
    try {
      if (confirmConsent) {
        await grantAiConsent("piano");
        setShowConsent(false);
      }
      const localConsent = await hasAiConsent("piano");
      if (!localConsent) {
        setShowConsent(true);
        return;
      }
      setErrorNotice("");
      setErrorCode("");
      setStatusNotice("");
      const piece = pieces.find((p) => p.id === selectedPieceId) ?? null;
      const goalBpm = positiveBpm(piece?.targetBpm) ?? null;
      const actualBpm = positiveBpm(playedBpm);
      const practiceSection = section.trim();
      let responseModel = model;
      const effectiveKey = apiKey || (await getGeminiApiKey());
      const result = await requestPianoFeedback({
        apiKey: effectiveKey,
        model,
        onResponseModel: (respondingModel) => {
          responseModel = respondingModel;
        },
        blob: draftRecording.blob,
        mimeType: draftRecording.mimeType,
        context: {
          pieceTitle: piece?.title ?? "",
          targetBpm: goalBpm,
          composer: piece?.composer,
          section: practiceSection,
          playedBpm: actualBpm,
          focus: focus.trim(),
          mediaKind: draftRecording.mediaKind,
          durationSec: draftRecording.durationSec,
        },
      });

      const feedback: AiFeedback = {
        ...base(),
        date: localDateFromIso(draftRecording.createdAt),
        pieceId: piece?.id ?? null,
        practiceId: null,
        targetBpm: goalBpm,
        pieceTitle: piece?.title,
        composer: piece?.composer,
        section: practiceSection,
        playedBpm: actualBpm,
        focus: focus.trim(),
        mediaKind: draftRecording.mediaKind,
        durationSec: draftRecording.durationSec,
        model: responseModel,
        result,
        messages: [],
        recordingId: draftRecording.persisted ? draftRecording.id : null,
      };
      pendingToSave = {
        recordingId: draftRecording.id,
        feedback,
        persistedDraft: draftRecording.persisted,
      };
      const { quotaWarning } = await commitFeedbackSave({
        feedback,
        draft: { id: draftRecording.id, persisted: draftRecording.persisted },
        releaseMemoryDraft: (id) => {
          if (memoryDraftRef.current?.id === id) {
            memoryDraftRef.current = null;
            setMemoryDraft(null);
          }
        },
      });
      updatePendingFeedbackSaves((prev) =>
        removePendingFeedbackSaveForRecording(prev, draftRecording.id),
      );
      draftRecordingRef.current = null;
      setDraftRecording(null);
      setActiveFeedbackId(feedback.id);
      setStatusNotice(quotaWarning);
      setViewMode("detail");
    } catch (err) {
      if (pendingToSave) {
        const failedPending = pendingToSave;
        updatePendingFeedbackSaves((prev) =>
          setPendingFeedbackSaveForRecording(prev, failedPending),
        );
        setErrorCode("save");
        setErrorNotice(
          isQuotaExceededError(err)
            ? "저장 공간이 부족해 지적 결과를 저장하지 못했습니다. 기기 공간을 확보한 뒤 ‘결과 다시 저장’을 누르면 녹음을 다시 보내지 않고 저장할 수 있어요."
            : "지적 결과는 받았지만 기기에 저장하지 못했습니다. 녹음을 다시 보내지 않고 ‘결과 다시 저장’으로 다시 시도해 주세요.",
        );
      } else if (err instanceof GeminiError) {
        if (err.code === "consent") {
          setShowConsent(true);
        } else {
          setErrorCode(err.code);
          const [main, details] = err.message.split("\n", 2);
          setErrorNotice(
            details && draftRecording.persisted
              ? `${main} 녹음은 기기에 남아 있어요.\n${details}`
              : err.message,
          );
        }
      } else {
        setErrorCode("unknown");
        setErrorNotice(
          "지적 요청 중 오류가 발생했습니다. 녹음은 그대로 남아 있으니 다시 시도해 주세요.",
        );
      }
    } finally {
      feedbackBusy.current = false;
      setSending(false);
    }
  };

  const handleRequestFeedbackClick = () => {
    if (!draftRecording || sending) return;
    const existingPending = getPendingFeedbackSaveForRecording(
      pendingFeedbackSaves,
      draftRecording.id,
    );
    if (existingPending) {
      void savePendingFeedback(existingPending);
      return;
    }
    if (!consentGiven) {
      setShowConsent(true);
      return;
    }
    void sendForFeedback();
  };

  const handleConsentConfirm = () => sendForFeedback(true);
  const handleChatConsentConfirm = () => sendChatQuestion(true);

  const handleSeekAndPlay = (startSec: number, exact: boolean) => {
    if (!activeFeedback || !detailRecording) return;
    const target = seekTargetForTimestamp(startSec, activeFeedback.durationSec);
    if (target === null) return;
    const el = detailPlayerRef.current;
    if (!el) return;
    el.currentTime = exact ? startSec : target;
    void el.play().catch(() => {});
  };

  const sendChatQuestion = async (confirmConsent = false) => {
    if (!activeFeedback || !chatInput.trim() || chatSending || chatBusy.current)
      return;
    chatBusy.current = true;
    setChatSending(true);
    try {
      if (confirmConsent) await grantAiConsent("piano");
      const localConsent = await hasAiConsent("piano");
      if (!localConsent) {
        setShowChatConsent(true);
        return;
      }
      const question = chatInput.trim();
      const feedbackId = activeFeedback.id;
      setChatError("");
      setChatErrorCode("");
      setShowChatConsent(false);
      const piece = pieces.find((p) => p.id === activeFeedback.pieceId) ?? null;
      const effectiveKey = apiKey || (await getGeminiApiKey());
      // R8: Always use the currently configured model setting for follow-up questions
      const response = await askPianoFollowUp({
        apiKey: effectiveKey,
        model,
        context: {
          pieceTitle: activeFeedback.pieceTitle ?? piece?.title ?? "",
          composer: activeFeedback.composer ?? piece?.composer,
          section: activeFeedback.section,
          playedBpm: activeFeedback.playedBpm,
          targetBpm: activeFeedback.targetBpm,
          focus: activeFeedback.focus,
          mediaKind: activeFeedback.mediaKind,
          durationSec: activeFeedback.durationSec,
        },
        initialResult: activeFeedback.result,
        history: activeFeedback.messages,
        question,
        recording: detailRecording
          ? { blob: detailRecording.blob, mimeType: detailRecording.mimeType }
          : null,
      });
      const nowIso = new Date().toISOString();
      const userMsg: AiChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        text: question,
        createdAt: nowIso,
        sentWithMedia: response.sentWithMedia,
      };
      const modelMsg: AiChatMessage = {
        id: crypto.randomUUID(),
        role: "model",
        text: response.answer,
        createdAt: new Date().toISOString(),
        sentWithMedia: response.sentWithMedia,
      };
      // R5(b): Re-read latest feedback row right before writing so concurrent practiceId links are preserved
      const latest =
        (await db.records("aiFeedbacks").get(feedbackId)) ?? activeFeedback;
      const updated: AiFeedback = {
        ...latest,
        messages: [...latest.messages, userMsg, modelMsg],
      };
      await save("aiFeedbacks", updated);
      setChatInput("");
    } catch (err) {
      if (err instanceof GeminiError) {
        if (err.code === "consent") {
          setShowChatConsent(true);
        } else {
          setChatErrorCode(err.code);
          setChatError(err.message);
        }
      } else {
        setChatErrorCode("unknown");
        setChatError("질문을 보내지 못했습니다. 다시 시도해 주세요.");
      }
    } finally {
      chatBusy.current = false;
      setChatSending(false);
    }
  };

  const handleSendChat = async () => {
    if (!activeFeedback || !chatInput.trim() || chatSending) return;
    if (!consentGiven) {
      setShowChatConsent(true);
      return;
    }
    await sendChatQuestion();
  };

  const handleLinkPractice = async () => {
    if (!activeFeedback) return;
    const sameDay = practices
      .filter((p) => p.date === activeFeedback.date)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (sameDay) {
      const latest =
        (await db.records("aiFeedbacks").get(activeFeedback.id)) ??
        activeFeedback;
      await save("aiFeedbacks", { ...latest, practiceId: sameDay.id });
      setStatusNotice(`${sameDay.date} 피아노 연습 기록에 연결했어요.`);
      return;
    }
    onCreatePracticeForFeedback(activeFeedback);
  };

  const maxSec = maxDurationFor(mediaKind);
  const remainingSec = Math.max(0, maxSec - elapsedSec);
  const sortedFeedbacks = [...feedbacks].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const totalUnanalyzedCount =
    unanalyzedRecordings.length + (memoryDraft ? 1 : 0);
  const pendingForCurrentDraft = getPendingFeedbackSaveForRecording(
    pendingFeedbackSaves,
    draftRecording?.id,
  );
  const activePendingOnly = getPendingFeedbackSaveForRecording(
    pendingFeedbackSaves,
    activePendingRecordingId,
  );
  const orphanPendingSaves = useMemo(
    () =>
      listOrphanPendingFeedbackSaves({
        pendingSaves: pendingFeedbackSaves,
        memoryDraftId: memoryDraft?.id ?? null,
        unanalyzedRecordingIds: unanalyzedRecordings.map((r) => r.id),
      }),
    [pendingFeedbackSaves, memoryDraft, unanalyzedRecordings],
  );

  const pieceForInputs = pieces.find((piece) => piece.id === selectedPieceId);
  const practiceFields = (
    <div>
      <Field label="곡 선택 (선택)">
        <select
          value={pieceForInputs?.id ?? ""}
          disabled={sending}
          onChange={(e) => {
            setSelectedPieceId(e.target.value);
            rememberPianoInputs({ pieceId: e.target.value });
          }}
        >
          <option value="">선택 안 함</option>
          {pieces.map((piece) => (
            <option key={piece.id} value={piece.id}>
              {piece.title}
            </option>
          ))}
        </select>
      </Field>
      {pieceForInputs &&
        (pieceForInputs.composer || positiveBpm(pieceForInputs.targetBpm)) && (
          <p className="muted">
            {[
              pieceForInputs.composer,
              positiveBpm(pieceForInputs.targetBpm) &&
                `목표 ${pieceForInputs.targetBpm} BPM`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      <div className="split">
        <Field label="연습 구간 (선택)">
          <input
            placeholder="예: 12~20마디 또는 첫 주제"
            maxLength={160}
            disabled={sending}
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              rememberPianoInputs({ section: e.target.value });
            }}
          />
        </Field>
        <Field label="이번 연주 속도 (BPM, 선택)">
          <input
            type="number"
            min="1"
            placeholder="예: 72"
            value={playedBpm}
            disabled={sending}
            onChange={(e) => setPlayedBpm(e.target.value)}
          />
        </Field>
      </div>
      <Field label="신경 쓴 점이나 궁금한 점 (선택)">
        <input
          placeholder="예: 왼손이 오른손 선율을 덮는지"
          maxLength={500}
          value={focus}
          disabled={sending}
          onChange={(e) => setFocus(e.target.value)}
        />
      </Field>
    </div>
  );
  function prepareNewRecording() {
    const saved = savedPianoInputs();
    setSelectedPieceId(saved.pieceId);
    setSection(saved.section);
    setPlayedBpm("");
    setFocus("");
    setViewMode("prepare");
  }

  return (
    <Card className="ai-feedback-card">
      <div className="section-head">
        <h3>연주 녹음과 AI 지적</h3>
        <span className="pill">Gemini</span>
      </div>

      {mode === "closed" && (
        <>
          <p className="muted">
            연주를 녹음해 다시 듣고, 원할 때만 AI에게 피드백을 받을 수 있어요.
          </p>
          <div className="row">
            <button
              type="button"
              onClick={() => {
                setErrorNotice("");
                setErrorCode("");
                setStatusNotice("");
                prepareNewRecording();
              }}
            >
              녹음하고 지적받기
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setErrorNotice("");
                setStatusNotice("");
                setViewMode("history");
              }}
            >
              지난 피드백 ({sortedFeedbacks.length}
              {totalUnanalyzedCount ? ` · 미분석 ${totalUnanalyzedCount}` : ""}
              {orphanPendingSaves.length
                ? ` · 저장 대기 ${orphanPendingSaves.length}`
                : ""}
              )
            </button>
          </div>
        </>
      )}

      {mode === "prepare" && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>녹음 준비</strong>
            <div className="row">
              <button
                type="button"
                className="text-button"
                onClick={() => setViewMode("history")}
              >
                지난 피드백
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => setViewMode("closed")}
              >
                닫기
              </button>
            </div>
          </div>

          {!apiKey && (
            <div className="notice">
              <p>지적받기를 쓰려면 설정에서 Gemini API 키를 입력해 주세요.</p>
              {onOpenSettings && (
                <button
                  type="button"
                  className="text-button"
                  onClick={onOpenSettings}
                >
                  설정으로 이동 →
                </button>
              )}
            </div>
          )}

          {statusNotice && (
            <p role="status" className="notice">
              {statusNotice}
            </p>
          )}

          {errorNotice && (
            <p role="alert" className="notice">
              <GeminiFailureText message={errorNotice} />
            </p>
          )}

          {practiceFields}

          <div className="segmented" role="group" aria-label="녹음 방식">
            <button
              type="button"
              className={mediaKind === "audio" ? "active" : ""}
              aria-pressed={mediaKind === "audio"}
              onClick={() => setMediaKind("audio")}
            >
              소리 (최대 10분)
            </button>
            <button
              type="button"
              className={mediaKind === "video" ? "active" : ""}
              aria-pressed={mediaKind === "video"}
              onClick={() => setMediaKind("video")}
            >
              영상 (최대 5분)
            </button>
          </div>

          {mediaKind === "video" && (
            <div className="row">
              <span className="muted">카메라 방향</span>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setFacingMode((m) =>
                    m === "environment" ? "user" : "environment",
                  )
                }
              >
                {facingMode === "environment"
                  ? "후면 카메라 · 전면으로 전환"
                  : "전면 카메라 · 후면으로 전환"}
              </button>
            </div>
          )}

          <p className="muted">
            녹음을 시작하면 메트로놈은 자동으로 멈추고, 음악용 마이크 설정으로
            녹음합니다.
          </p>

          <button
            type="button"
            className="full record-start-btn"
            onClick={() => void startRecording(mediaKind, facingMode)}
          >
            녹음 시작
          </button>
        </div>
      )}

      {mode === "preparing" && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>
              {mediaKind === "video"
                ? "카메라·마이크 준비 중"
                : "마이크 준비 중"}
            </strong>
            <button
              type="button"
              className="text-button"
              onClick={() => cancelPendingPreparation("closed")}
            >
              닫기
            </button>
          </div>
          <p className="muted" role="status">
            권한과 장치를 확인하고 있습니다. 준비가 끝나면 녹음이 시작됩니다.
          </p>
          <div className="row">
            <button type="button" disabled className="record-start-btn">
              마이크 준비 중...
            </button>
            <button
              type="button"
              className="text-button danger"
              onClick={() => cancelPendingPreparation("prepare")}
            >
              그만두기
            </button>
          </div>
        </div>
      )}

      {mode === "recording" && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>
              {mediaKind === "video" ? "영상 녹화 중" : "소리 녹음 중"}
            </strong>
            <span className="pill">최대 {Math.floor(maxSec / 60)}분</span>
          </div>

          <div className="record-clock" aria-live="off">
            <span className="timer">{formatClock(elapsedSec)}</span>
            <span className="muted">/ {formatClock(maxSec)}</span>
          </div>

          {remainingSec <= WARNING_BEFORE_END_SEC && (
            <p role="status" className="notice">
              {remainingSec}초 후 최대 길이에 도달해 자동으로 완료됩니다.
            </p>
          )}

          {mediaKind === "video" && (
            <video
              ref={videoPreviewRef}
              className="media-player"
              muted
              playsInline
              autoPlay
            />
          )}

          <div className="level-meter-wrap">
            <span className="muted">입력 크기</span>
            <div
              className="level-meter"
              role="meter"
              aria-label="입력 소리 크기"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={level}
            >
              <i style={{ width: `${Math.max(4, level)}%` }} />
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              onClick={() => stopRecordingWithAction("finish")}
            >
              완료
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => stopRecordingWithAction("restart")}
            >
              취소하고 다시
            </button>
            <button
              type="button"
              className="text-button danger"
              onClick={() => stopRecordingWithAction("discard")}
            >
              그만두기
            </button>
          </div>
        </div>
      )}

      {mode === "stopping" && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>녹음 정리 중</strong>
          </div>
          <p className="muted" role="status">
            녹음 파일을 정리하고 있습니다...
          </p>
        </div>
      )}

      {mode === "review" && draftRecording && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>녹음 확인</strong>
            <div className="row">
              <span className="pill">
                {formatClock(draftRecording.durationSec)}
              </span>
              <button
                type="button"
                className="text-button"
                disabled={sending}
                onClick={() => {
                  draftRecordingRef.current = null;
                  setDraftRecording(null);
                  setErrorNotice("");
                  setErrorCode("");
                  setStatusNotice("");
                  setShowConsent(false);
                  setViewMode("closed");
                }}
              >
                닫기
              </button>
            </div>
          </div>

          {statusNotice && (
            <p role="status" className="notice">
              {statusNotice}
            </p>
          )}

          {draftRecording.mediaKind === "video" ? (
            <video
              controls
              playsInline
              src={draftUrl}
              className="media-player"
            />
          ) : (
            <audio controls src={draftUrl} className="media-player" />
          )}

          <p className="muted">
            {draftRecording.persisted
              ? "‘지적받기’를 누르기 전에는 녹음이 외부로 전송되지 않습니다. ‘닫기’를 누르면 녹음이 기기에 남아 지난 피드백에서 이어서 지적받을 수 있습니다."
              : "‘지적받기’를 누르기 전에는 녹음이 외부로 전송되지 않습니다. 이 녹음은 앱을 닫으면 사라져요. 앱을 닫기 전까지는 ‘닫기’ 후에도 지난 피드백에서 이어서 지적받을 수 있습니다."}
          </p>

          {!pendingForCurrentDraft && practiceFields}

          {showConsent && (
            <div
              className="consent-box"
              role="region"
              aria-label="전송 동의 안내"
            >
              <p>
                녹음이 구글로 전송되며, 무료로 쓰면 구글 제품 개선에 쓰일 수
                있습니다.
              </p>
              <div className="row">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConsentConfirm()}
                >
                  동의하고 지적받기
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setShowConsent(false)}
                >
                  취소
                </button>
              </div>
            </div>
          )}

          {pendingForCurrentDraft && (
            <div
              className="consent-box"
              role="region"
              aria-label="저장 대기 중인 AI 지적 결과"
            >
              <p>
                <strong>받은 AI 지적 결과 (저장 대기 중)</strong>
              </p>
              <p>{pendingForCurrentDraft.feedback.result.summary}</p>
              {pendingForCurrentDraft.feedback.result.nextPractice && (
                <p className="muted">
                  다음 연습:{" "}
                  {pendingForCurrentDraft.feedback.result.nextPractice}
                </p>
              )}
              <div className="row">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    void savePendingFeedback(pendingForCurrentDraft)
                  }
                >
                  {sending ? "저장 중..." : "결과 다시 저장"}
                </button>
              </div>
            </div>
          )}

          {errorNotice && (
            <div role="alert" className="notice">
              <p>
                <GeminiFailureText message={errorNotice} />
              </p>
              <div className="row">
                {pendingForCurrentDraft ? (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      void savePendingFeedback(pendingForCurrentDraft)
                    }
                  >
                    결과 다시 저장
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void sendForFeedback()}
                  >
                    다시 시도
                  </button>
                )}
                {(errorCode === "key" || errorCode === "model") &&
                  onOpenSettings && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={onOpenSettings}
                    >
                      설정 열기 →
                    </button>
                  )}
              </div>
            </div>
          )}

          <div className="row">
            {pendingForCurrentDraft ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => void savePendingFeedback(pendingForCurrentDraft)}
              >
                {sending ? "저장 중..." : "결과 다시 저장"}
              </button>
            ) : (
              <button
                type="button"
                disabled={sending}
                onClick={handleRequestFeedbackClick}
              >
                {sending ? "AI가 듣는 중..." : "지적받기"}
              </button>
            )}
            <button
              type="button"
              className="text-button"
              disabled={sending}
              onClick={() => {
                deleteCurrentDraft();
                setErrorNotice("");
                setErrorCode("");
                setStatusNotice("");
                setShowConsent(false);
                setViewMode("prepare");
              }}
            >
              다시 녹음
            </button>
            <button
              type="button"
              className="text-button danger"
              disabled={sending}
              onClick={() => {
                deleteCurrentDraft();
                setErrorNotice("");
                setErrorCode("");
                setStatusNotice("");
                setShowConsent(false);
                setViewMode("prepare");
              }}
            >
              버리기
            </button>
          </div>
        </div>
      )}

      {mode === "pending" && activePendingOnly && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>저장 대기 중인 AI 지적 결과</strong>
            <div className="row">
              <button
                type="button"
                className="text-button"
                disabled={sending}
                onClick={() => {
                  setActivePendingRecordingId(null);
                  setErrorNotice("");
                  setErrorCode("");
                  setStatusNotice("");
                  setViewMode("history");
                }}
              >
                목록
              </button>
              <button
                type="button"
                className="text-button"
                disabled={sending}
                onClick={() => {
                  setActivePendingRecordingId(null);
                  setErrorNotice("");
                  setErrorCode("");
                  setStatusNotice("");
                  setViewMode("closed");
                }}
              >
                닫기
              </button>
            </div>
          </div>

          <p className="muted">
            {activePendingOnly.feedback.date} ·{" "}
            {pieces.find((p) => p.id === activePendingOnly.feedback.pieceId)
              ?.title ?? "자유 연주"}{" "}
            ·{" "}
            {activePendingOnly.feedback.mediaKind === "video" ? "영상" : "소리"}{" "}
            {formatClock(activePendingOnly.feedback.durationSec)}
            {activePendingOnly.feedback.focus
              ? ` · ${activePendingOnly.feedback.focus}`
              : ""}
          </p>

          <p role="status" className="notice">
            임시 녹음이 바뀌어 녹음 파일은 남아 있지 않지만, 이미 받은 AI 지적
            결과 글은 보관되어 있습니다. 기기 공간을 확보한 뒤 ‘결과 다시
            저장’을 눌러 저장할 수 있어요.
          </p>

          <div className="feedback-section">
            <h4>한 줄 총평</h4>
            <p className="feedback-summary">
              {activePendingOnly.feedback.result.summary}
            </p>
          </div>

          {activePendingOnly.feedback.result.strengths.length > 0 && (
            <div className="feedback-section">
              <h4>잘된 점</h4>
              <ul className="feedback-bullets">
                {activePendingOnly.feedback.result.strengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {activePendingOnly.feedback.result.improvements.length > 0 && (
            <div className="feedback-section">
              <h4>고칠 점</h4>
              <div className="improvement-list">
                {activePendingOnly.feedback.result.improvements.map(
                  (item, idx) => (
                    <div className="improvement-item" key={idx}>
                      <div className="section-head">
                        <span className="muted">
                          {formatClock(item.startSec)}
                        </span>
                        <span className="pill">
                          확신: {confidenceLabel(item.confidence)}
                        </span>
                      </div>
                      <p className="improvement-issue">{item.issue}</p>
                      {item.reason && <p>연주에 미치는 영향: {item.reason}</p>}
                      <p>연습 방법: {item.practiceTip}</p>
                      {item.check && <p>좋아졌는지 확인: {item.check}</p>}
                    </div>
                  ),
                )}
              </div>
            </div>
          )}

          {activePendingOnly.feedback.result.nextPractice && (
            <div className="feedback-section">
              <h4>
                {activePendingOnly.feedback.result.improvements.some(
                  (item) => item.reason,
                )
                  ? "다음 연습 10분"
                  : "다음 연습 제안"}
              </h4>
              <p>{activePendingOnly.feedback.result.nextPractice}</p>
            </div>
          )}

          <small className="muted">
            모델 · {activePendingOnly.feedback.model}
          </small>

          {errorNotice && (
            <div role="alert" className="notice">
              <p>
                <GeminiFailureText message={errorNotice} />
              </p>
            </div>
          )}

          <div className="row">
            <button
              type="button"
              disabled={sending}
              onClick={() => void savePendingFeedback(activePendingOnly)}
            >
              {sending ? "저장 중..." : "결과 다시 저장"}
            </button>
            <button
              type="button"
              className="text-button danger"
              disabled={sending}
              onClick={() =>
                discardPendingOnlyFeedback(activePendingOnly.recordingId)
              }
            >
              버리기
            </button>
          </div>
        </div>
      )}

      {mode === "history" && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>지난 피드백</strong>
            <div className="row">
              <button
                type="button"
                className="text-button"
                onClick={prepareNewRecording}
              >
                새 녹음
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => setViewMode("closed")}
              >
                닫기
              </button>
            </div>
          </div>

          {orphanPendingSaves.length > 0 && (
            <div className="feedback-section">
              <h4>저장 대기 중인 AI 지적 결과</h4>
              <p className="muted">
                임시 녹음이 새 녹음으로 바뀌어 녹음 파일은 남지 않았지만, 받은
                지적 결과 글은 남아 있습니다. 눌러서 확인하고 다시 저장할 수
                있어요.
              </p>
              <div className="feedback-list">
                {orphanPendingSaves.map((item) => {
                  const pieceTitle =
                    pieces.find((p) => p.id === item.feedback.pieceId)?.title ??
                    "자유 연주";
                  return (
                    <button
                      key={`pending-${item.recordingId}`}
                      type="button"
                      className="feedback-list-item"
                      onClick={() => openPendingOnlyFeedback(item)}
                    >
                      <div className="section-head">
                        <strong>
                          {item.feedback.date} · {pieceTitle}
                        </strong>
                        <span className="pill">저장 대기</span>
                      </div>
                      <p>{item.feedback.result.summary}</p>
                      <small className="muted">
                        {MEMORY_TEMP_BADGE} ·{" "}
                        {item.feedback.mediaKind === "video" ? "영상" : "소리"}{" "}
                        {formatClock(item.feedback.durationSec)}
                        {item.feedback.focus ? ` · ${item.feedback.focus}` : ""}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(memoryDraft || unanalyzedRecordings.length > 0) && (
            <div className="feedback-section">
              <h4>아직 지적받지 않은 녹음</h4>
              <div className="feedback-list">
                {memoryDraft && (
                  <button
                    key={`mem-${memoryDraft.id}`}
                    type="button"
                    className="feedback-list-item"
                    onClick={() => openUnanalyzedRecording(memoryDraft, false)}
                  >
                    <div className="section-head">
                      <strong>
                        {pieces.find(
                          (p) => p.id === memoryDraft.draftMeta?.pieceId,
                        )?.title ?? "자유 연주"}
                      </strong>
                      <span className="pill">
                        {(memoryDraft.draftMeta?.mediaKind ??
                          (memoryDraft.mimeType.startsWith("video/")
                            ? "video"
                            : "audio")) === "video"
                          ? "영상"
                          : "소리"}{" "}
                        {formatClock(memoryDraft.durationSec)}
                      </span>
                    </div>
                    <small className="muted">
                      {MEMORY_TEMP_BADGE} ·{" "}
                      {new Date(memoryDraft.createdAt).toLocaleString("ko-KR")}
                      {memoryDraft.draftMeta?.focus
                        ? ` · ${memoryDraft.draftMeta.focus}`
                        : ""}
                      {getPendingFeedbackSaveForRecording(
                        pendingFeedbackSaves,
                        memoryDraft.id,
                      )
                        ? " · 저장 대기 중인 결과 있음"
                        : ""}
                    </small>
                  </button>
                )}
                {unanalyzedRecordings.map((rec) => {
                  const pieceTitle =
                    pieces.find((p) => p.id === rec.draftMeta?.pieceId)
                      ?.title ?? "자유 연주";
                  const kind =
                    rec.draftMeta?.mediaKind ??
                    (rec.mimeType.startsWith("video/") ? "video" : "audio");
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      className="feedback-list-item"
                      onClick={() => openUnanalyzedRecording(rec, true)}
                    >
                      <div className="section-head">
                        <strong>{pieceTitle}</strong>
                        <span className="pill">
                          {kind === "video" ? "영상" : "소리"}{" "}
                          {formatClock(rec.durationSec)}
                        </span>
                      </div>
                      <small className="muted">
                        {new Date(rec.createdAt).toLocaleString("ko-KR")}
                        {rec.draftMeta?.focus
                          ? ` · ${rec.draftMeta.focus}`
                          : ""}
                        {getPendingFeedbackSaveForRecording(
                          pendingFeedbackSaves,
                          rec.id,
                        )
                          ? " · 저장 대기 중인 결과 있음"
                          : ""}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!sortedFeedbacks.length ? (
            <Empty>
              아직 받은 AI 피드백이 없습니다. 녹음하고 지적받기로 시작해 보세요.
            </Empty>
          ) : (
            <div className="feedback-list">
              {sortedFeedbacks.map((item) => {
                const pieceTitle =
                  pieces.find((p) => p.id === item.pieceId)?.title ??
                  "자유 연주";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="feedback-list-item"
                    onClick={() => {
                      setActiveFeedbackId(item.id);
                      setStatusNotice("");
                      setChatError("");
                      setShowChatConsent(false);
                      setViewMode("detail");
                    }}
                  >
                    <div className="section-head">
                      <strong>
                        {item.date} · {pieceTitle}
                      </strong>
                      <span className="pill">
                        {item.mediaKind === "video" ? "영상" : "소리"}{" "}
                        {formatClock(item.durationSec)}
                      </span>
                    </div>
                    <p>{item.result.summary}</p>
                    <small className="muted">
                      고칠 점 {item.result.improvements.length}개 · 대화{" "}
                      {item.messages.length}건
                      {item.practiceId ? " · 연습 기록 연결됨" : ""}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {mode === "detail" && activeFeedback && (
        <div className="ai-panel">
          <div className="section-head">
            <strong>
              {activeFeedback.date} ·{" "}
              {pieces.find((p) => p.id === activeFeedback.pieceId)?.title ??
                "자유 연주"}
            </strong>
            <div className="row">
              <button
                type="button"
                className="text-button"
                onClick={() => setViewMode("history")}
              >
                목록
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => setViewMode("closed")}
              >
                닫기
              </button>
            </div>
          </div>

          <p className="muted">
            {activeFeedback.mediaKind === "video" ? "영상" : "소리"}{" "}
            {formatClock(activeFeedback.durationSec)}
            {activeFeedback.targetBpm
              ? ` · 목표 ${activeFeedback.targetBpm} BPM`
              : ""}
            {activeFeedback.focus ? ` · ${activeFeedback.focus}` : ""} ·{" "}
            {activeFeedback.model}
          </p>

          {statusNotice && (
            <p role="status" className="notice">
              {statusNotice}
            </p>
          )}

          {detailLoadingMedia ? (
            <p className="muted">녹음을 불러오는 중...</p>
          ) : detailRecording && detailMediaUrl ? (
            activeFeedback.mediaKind === "video" ? (
              <video
                ref={(el) => {
                  detailPlayerRef.current = el;
                }}
                controls
                playsInline
                src={detailMediaUrl}
                className="media-player"
              />
            ) : (
              <audio
                ref={(el) => {
                  detailPlayerRef.current = el;
                }}
                controls
                src={detailMediaUrl}
                className="media-player"
              />
            )
          ) : (
            <p className="muted">
              이 기기에 녹음이 남아 있지 않아 구간 재생을 사용할 수 없습니다.
              지적 내용은 그대로 보관됩니다.
            </p>
          )}

          <div className="feedback-section">
            <h4>한 줄 총평</h4>
            <p className="feedback-summary">{activeFeedback.result.summary}</p>
          </div>

          {activeFeedback.result.strengths.length > 0 && (
            <div className="feedback-section">
              <h4>잘된 점</h4>
              <ul className="feedback-bullets">
                {activeFeedback.result.strengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="feedback-section">
            <h4>고칠 점</h4>
            {activeFeedback.result.improvements.length === 0 ? (
              <p className="muted">뚜렷하게 지적할 부분이 없었습니다.</p>
            ) : (
              <div className="improvement-list">
                {activeFeedback.result.improvements.map((item, idx) => {
                  const seekSec = detailRecording
                    ? seekTargetForTimestamp(
                        item.startSec,
                        activeFeedback.durationSec,
                      )
                    : null;
                  return (
                    <div className="improvement-item" key={idx}>
                      <div className="section-head">
                        {seekSec !== null ? (
                          <button
                            type="button"
                            className="timestamp-btn"
                            onClick={() =>
                              handleSeekAndPlay(
                                item.startSec,
                                Boolean(item.reason),
                              )
                            }
                          >
                            ▶ {formatClock(item.startSec)}{" "}
                            {item.reason ? "구간 재생" : "(2초 전부터 듣기)"}
                          </button>
                        ) : (
                          <span className="muted">구간 재생 불가</span>
                        )}
                        <span className="pill">
                          확신: {confidenceLabel(item.confidence)}
                        </span>
                      </div>
                      <p className="improvement-issue">{item.issue}</p>
                      {item.reason && <p>연주에 미치는 영향: {item.reason}</p>}
                      <p>연습 방법: {item.practiceTip}</p>
                      {item.check && <p>좋아졌는지 확인: {item.check}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {activeFeedback.result.nextPractice && (
            <div className="feedback-section">
              <h4>
                {activeFeedback.result.improvements.some((item) => item.reason)
                  ? "다음 연습 10분"
                  : "다음 연습 제안"}
              </h4>
              <p>{activeFeedback.result.nextPractice}</p>
            </div>
          )}

          <small className="muted">모델 · {activeFeedback.model}</small>

          <div className="feedback-actions">
            {activeFeedback.practiceId &&
            practices.some((p) => p.id === activeFeedback.practiceId) ? (
              <span className="pill">✓ 연습 기록에 연결됨</span>
            ) : (
              <button type="button" onClick={() => void handleLinkPractice()}>
                연습 기록에 저장
              </button>
            )}
            <Delete
              onClick={() => {
                const recId = activeFeedback.recordingId;
                void remove("aiFeedbacks", activeFeedback).then(() => {
                  if (recId) void deleteRecording(recId).catch(() => {});
                  setActiveFeedbackId(null);
                  setViewMode("history");
                });
              }}
            />
          </div>

          <div className="feedback-chat">
            <h4>이어서 질문하기</h4>
            {!detailRecording && !detailLoadingMedia && (
              <p className="muted" role="status">
                녹음이 기기에서 삭제되어 글 내용만으로 답합니다.
              </p>
            )}
            {activeFeedback.messages.map((m) => (
              <div
                key={m.id}
                className={`chat-bubble ${m.role === "user" ? "chat-user" : "chat-model"}`}
              >
                <small className="muted">
                  {m.role === "user" ? "나" : "AI 코치"}
                  {m.role === "user" && m.sentWithMedia === false
                    ? " · 글만 전송"
                    : ""}
                </small>
                <p>{m.text}</p>
              </div>
            ))}
            {showChatConsent && (
              <div
                className="consent-box"
                role="region"
                aria-label="질문 전송 동의 안내"
              >
                <p>
                  질문과 녹음(기기 보관 시)이 구글로 전송되며, 무료로 쓰면 구글
                  제품 개선에 쓰일 수 있습니다.
                </p>
                <div className="row">
                  <button
                    type="button"
                    disabled={chatSending}
                    onClick={() => void handleChatConsentConfirm()}
                  >
                    동의하고 질문 보내기
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setShowChatConsent(false)}
                  >
                    취소
                  </button>
                </div>
              </div>
            )}
            {chatError && (
              <div role="alert" className="notice">
                <p>{chatError}</p>
                <div className="row">
                  <button
                    type="button"
                    disabled={chatSending || !chatInput.trim()}
                    onClick={() => void handleSendChat()}
                  >
                    다시 시도
                  </button>
                  {(chatErrorCode === "key" || chatErrorCode === "model") &&
                    onOpenSettings && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={onOpenSettings}
                      >
                        설정 열기 →
                      </button>
                    )}
                </div>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
            >
              <Field label="추가 질문">
                <textarea
                  placeholder="예: 왼손 반주를 더 고르게 치려면 어떤 연습이 좋을까요?"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                />
              </Field>
              <button type="submit" disabled={chatSending || !chatInput.trim()}>
                {chatSending ? "답변 기다리는 중..." : "질문 보내기"}
              </button>
            </form>
          </div>
        </div>
      )}
    </Card>
  );
}
