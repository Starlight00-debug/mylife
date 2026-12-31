import { GeminiFailureText } from "./GeminiRetryNotice";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { grantAiConsent, useAiConsent, useGeminiApiKey } from "./ai";
import {
  getRecording,
  isLanguageRecording,
  remove,
  useLanguageDrafts,
  useRows,
  type Recording,
} from "./data";
import { confidenceLabel } from "./gemini";
import GeminiSettings from "./GeminiSettings";
import type { JaSpeechEntry } from "./lang-data/types";
import { expressionKey, saveExpression } from "./language-cards";
import {
  answeredTurns,
  MAX_TURNS,
  type LangDraft,
  type LangMode,
  type LangSession,
  type RepeatResult,
  type SpeakingResult,
} from "./language-sessions";
import {
  dropRecording,
  isInMemory,
  keepRecording,
  keepTake,
  openTalk,
  sendRecording,
  sendText,
  startTalk,
  storeResult,
  useLanguageStore,
} from "./language-store";
import { Listen, Translation } from "./LanguageListen";
import { formatClock } from "./piano-media";
import { Card, Delete } from "./ui";
import {
  createVoiceRecorder,
  idleVoice,
  type VoiceRecorder,
} from "./voice-recorder";

const maxSeconds: Record<LangMode, number> = {
  repeat: 30,
  roleplay: 60,
  conversation: 60,
  speaking: 180,
};

// Newest first; takes the device had no room for are listed too.
function useDrafts(): Recording[] {
  const { memory } = useLanguageStore();
  const saved = useLanguageDrafts();
  return [
    ...memory,
    ...saved.filter((r) => !memory.some((m) => m.id === r.id)),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function useSession(id: string | null | undefined) {
  const rows = useRows("langSessions");
  const { unsaved } = useLanguageStore();
  const waiting = unsaved.find((u) => u.session.id === id);
  return {
    waiting,
    session: waiting?.session ?? rows.find((s) => s.id === id),
  };
}

/** API key and consent, shown only while one of them is missing. */
function AiGate({ children }: { children: (ready: boolean) => ReactNode }) {
  const consent = useAiConsent("language"),
    key = useGeminiApiKey();
  const [settings, setSettings] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <>
      {!key && (
        <>
          <p>AI에게 보내려면 Gemini API 키가 필요해요.</p>
          <button
            type="button"
            className="text-button"
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            Gemini 설정 {settings ? "닫기" : "바로가기"}
          </button>
          {settings && <GeminiSettings />}
        </>
      )}
      {!consent && (
        <div className="consent-box">
          <p>
            보내기를 누르면 언어 연습 녹음과 글이 Google로 전송됩니다. 무료 사용
            시 Google 제품 개선에 쓰일 수 있습니다.
          </p>
          <button
            type="button"
            onClick={() =>
              void grantAiConsent("language").catch(() => setFailed(true))
            }
          >
            언어 연습 전송에 동의
          </button>
          {failed && <p role="alert">동의를 저장하지 못했어요.</p>}
        </div>
      )}
      {children(consent && !!key)}
    </>
  );
}

function Recorder({
  draft,
  onRecord,
}: {
  draft: LangDraft;
  onRecord: () => void;
}) {
  const [voice, setVoice] = useState(idleVoice);
  const recorder = useRef<VoiceRecorder>(null);
  const draftRef = useRef(draft);
  const max = maxSeconds[draft.mode];
  useEffect(() => {
    draftRef.current = draft;
  });
  useEffect(() => {
    const current = createVoiceRecorder(
      max,
      setVoice,
      (take) => void keepTake(take, draftRef.current),
    );
    recorder.current = current;
    return () => current.leave();
  }, [max]);
  if (voice.phase === "preparing" || voice.phase === "stopping")
    return (
      <div className="ai-panel">
        <p role="status">
          {voice.phase === "preparing" ? "마이크 준비 중…" : "녹음 정리 중…"}
        </p>
        {voice.phase === "preparing" && (
          <button
            type="button"
            className="quiet"
            onClick={() => recorder.current?.stop("discard")}
          >
            그만두기
          </button>
        )}
      </div>
    );
  if (voice.phase === "recording")
    return (
      <div className="ai-panel">
        <div className="record-clock">
          <span className="timer">{formatClock(voice.seconds)}</span>
          <span className="muted">/ {formatClock(max)}</span>
        </div>
        {max > 60 && max - voice.seconds <= 30 && (
          <p role="status">{max - voice.seconds}초 뒤 자동으로 마쳐요.</p>
        )}
        <div
          className="level-meter"
          role="meter"
          aria-label="입력 소리 크기"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={voice.level}
        >
          <i style={{ width: `${Math.max(4, voice.level)}%` }} />
        </div>
        <button type="button" onClick={() => recorder.current?.stop("keep")}>
          완료
        </button>
        <div className="split">
          <button
            type="button"
            className="quiet"
            onClick={() => recorder.current?.stop("restart")}
          >
            취소하고 다시
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => recorder.current?.stop("discard")}
          >
            그만두기
          </button>
        </div>
      </div>
    );
  return (
    <div className="ai-panel">
      {voice.error && <p role="alert">{voice.error}</p>}
      <button
        type="button"
        className="record-start-btn"
        onClick={() => {
          onRecord();
          recorder.current?.start();
        }}
      >
        ● 녹음 시작
      </button>
    </div>
  );
}

function Player({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return url ? <audio controls src={url} className="media-player" /> : null;
}
function SavedPlayer({ id }: { id: string }) {
  const [blob, setBlob] = useState<Blob>();
  useEffect(() => {
    let active = true;
    void getRecording(id)
      .then((r) => {
        if (active && r && isLanguageRecording(r)) setBlob(r.blob);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);
  return blob ? <Player blob={blob} /> : null;
}

/** Listen again, then send, record again or throw away. */
function Take({
  recording,
  hide,
  onSent,
}: {
  recording: Recording;
  hide: boolean;
  onSent?: (sessionId: string) => void;
}) {
  const { busy, errors, unsaved } = useLanguageStore();
  const waiting = unsaved.find((u) => u.recordingId === recording.id);
  const [saving, setSaving] = useState(false);
  const draft = recording.langDraft!;
  const talk = !!draft.sessionId;
  const [dropFailed, setDropFailed] = useState(false);
  const error = errors[recording.id];
  return (
    <div className="ai-panel">
      <Player blob={recording.blob} />
      {isInMemory(recording) && (
        <>
          <p role="status">
            기기 저장 공간이 부족해 이 녹음은 앱을 닫으면 사라져요.
          </p>
          <button
            type="button"
            className="quiet"
            disabled={saving || !!busy}
            onClick={() => {
              setSaving(true);
              void keepRecording(recording).finally(() => setSaving(false));
            }}
          >
            녹음 다시 저장
          </button>
        </>
      )}
      {draft.mode === "speaking" && recording.durationSec < 60 && !waiting && (
        <p className="muted">
          1분 이상 말하면 더 자세히 봐 줄 수 있어요. 지금 보내도 괜찮아요.
        </p>
      )}
      {error && (
        <p role="alert">
          <GeminiFailureText message={error} />
        </p>
      )}
      {waiting ? (
        <>
          {waiting.session.result && (
            <Result session={waiting.session} hide={hide} />
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              void storeResult(waiting).finally(() => setSaving(false));
            }}
          >
            결과 다시 저장
          </button>
        </>
      ) : (
        <AiGate>
          {(ready) => (
            <button
              type="button"
              disabled={!ready || !!busy}
              onClick={() =>
                void sendRecording(recording).then((id) => {
                  if (id) onSent?.(id);
                })
              }
            >
              {busy === recording.id
                ? "AI가 듣는 중…"
                : error
                  ? "다시 시도"
                  : talk
                    ? "이 대답 보내기"
                    : "AI에게 들려주기"}
            </button>
          )}
        </AiGate>
      )}
      <button
        type="button"
        className="quiet"
        disabled={busy === recording.id}
        onClick={() => {
          setDropFailed(false);
          void dropRecording(recording.id).catch(() => setDropFailed(true));
        }}
      >
        지우고 다시 녹음
      </button>
      {dropFailed && <p role="alert">녹음을 지우지 못했어요.</p>}
    </div>
  );
}

function SaveExpression({ text, meaning }: { text: string; meaning: string }) {
  const saved = useRows("langCards").some(
    (c) =>
      c.lang === "en" &&
      c.kind === "phrase" &&
      c.itemKey === expressionKey(text),
  );
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        className="text-button"
        disabled={saved}
        onClick={() => {
          setFailed(false);
          void saveExpression(text, meaning).catch(() => setFailed(true));
        }}
      >
        {saved ? "✓ 카드에 있어요" : "＋ 카드로 저장"}
      </button>
      {failed && <p role="alert">카드를 저장하지 못했어요.</p>}
    </>
  );
}

const delivered = {
  yes: "뜻이 잘 전달돼요",
  partly: "일부만 전달돼요",
  no: "아직 전달되기 어려워요",
};
function Result({ session, hide }: { session: LangSession; hide: boolean }) {
  if (session.mode === "repeat") {
    const r = session.result as RepeatResult;
    return (
      <div className="lang-result">
        <h3>{delivered[r.delivered]}</h3>
        <p>{r.summary}</p>
        <p>
          이렇게 들렸어요 · <span lang="ja">{r.heard}</span>
        </p>
        {r.awkward.map((a, i) => (
          <div key={i} className="lang-item">
            <strong>{a.sound}</strong>
            <p>{a.tip}</p>
          </div>
        ))}
        <p>다음에 해볼 점 · {r.nextTry}</p>
      </div>
    );
  }
  if (session.mode === "speaking") {
    const r = session.result as SpeakingResult;
    return (
      <div className="lang-result">
        <h3>{r.summary}</h3>
        {r.strengths.length > 0 && (
          <>
            <h4>잘한 표현</h4>
            {r.strengths.map((s, i) => (
              <p key={i}>✓ {s}</p>
            ))}
          </>
        )}
        <h4>고칠 문장</h4>
        {!r.corrections.length && <p>뚜렷하게 고칠 문장은 없었어요.</p>}
        {r.corrections.map((c, i) => (
          <div key={i} className="lang-item">
            <p>
              내가 한 말 · <span lang="en">{c.said}</span>
            </p>
            <strong lang="en">{c.better}</strong>
            <p>{c.meaning}</p>
            <p>이유 · {c.reason}</p>
            <p className="muted">확신 정도 · {confidenceLabel(c.confidence)}</p>
            <Listen text={c.better} lang="en" />
            <SaveExpression text={c.better} meaning={c.meaning} />
          </div>
        ))}
        {r.phrases.length > 0 && <h4>바로 쓸 표현</h4>}
        {r.phrases.map((p, i) => (
          <div key={i} className="lang-item">
            <strong lang="en">{p.text}</strong>
            <p>{p.meaning}</p>
            <Listen text={p.text} lang="en" />
            <SaveExpression text={p.text} meaning={p.meaning} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="lang-result">
      {session.messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="lang-item mine">
            <small>나</small>
            <p lang={session.lang}>{m.text}</p>
            {m.recordingId && <SavedPlayer id={m.recordingId} />}
          </div>
        ) : (
          <div key={m.id} className="lang-item">
            <small>{session.lang === "ja" ? "점원" : "AI"}</small>
            {session.lang === "ja" ? (
              <Translation entry={m as unknown as JaSpeechEntry} hide={hide} />
            ) : (
              <>
                <strong lang="en">{m.text}</strong>
                <p>{m.meaning}</p>
              </>
            )}
            <Listen text={m.text} lang={session.lang} />
            {session.lang === "en" && (
              <SaveExpression text={m.text} meaning={m.meaning ?? ""} />
            )}
          </div>
        ),
      )}
      {session.result && <p>마무리 · {session.result.summary}</p>}
    </div>
  );
}

/** One prompt: record, listen, send, and see the result in the same place. */
function Practice({
  draft,
  matches,
  hide,
  onRecord,
}: {
  draft: LangDraft;
  matches: (d: LangDraft) => boolean;
  hide: boolean;
  onRecord: () => void;
}) {
  const take = useDrafts().find((r) => matches(r.langDraft!));
  const [sent, setSent] = useState<string>();
  const { session } = useSession(sent);
  return (
    <Card>
      {take ? (
        <Take key={take.id} recording={take} hide={hide} onSent={setSent} />
      ) : (
        <>
          {session && <Result session={session} hide={hide} />}
          <Recorder draft={draft} onRecord={onRecord} />
        </>
      )}
    </Card>
  );
}

export function RepeatPanel({
  entry,
  hide,
  onRecord,
}: {
  entry: JaSpeechEntry;
  hide: boolean;
  onRecord: () => void;
}) {
  return (
    <Practice
      draft={{
        lang: "ja",
        mode: "repeat",
        topic: entry.meaning,
        target: entry,
      }}
      matches={(d) => d.mode === "repeat" && d.target?.text === entry.text}
      hide={hide}
      onRecord={onRecord}
    />
  );
}

export function SpeakingPanel({
  topic,
  prompt,
  onRecord,
}: {
  topic: string;
  prompt: string;
  onRecord: () => void;
}) {
  return (
    <>
      <p>이 주제로 1~3분 영어로 말해 보세요. 3분이 되면 자동으로 마쳐요.</p>
      <Practice
        draft={{ lang: "en", mode: "speaking", topic, prompt }}
        matches={(d) => d.mode === "speaking" && d.topic === topic}
        hide
        onRecord={onRecord}
      />
    </>
  );
}

function TalkAnswer({
  session,
  hide,
  onRecord,
}: {
  session: LangSession;
  hide: boolean;
  onRecord: () => void;
}) {
  const { busy, errors } = useLanguageStore();
  const take = useDrafts().find((r) => r.langDraft?.sessionId === session.id);
  const [text, setText] = useState("");
  const [help, setHelp] = useState(false);
  const { lang, mode, topic } = session;
  const hints = session.messages.at(-1)?.hints ?? [];
  const error = errors[session.id];
  if (take) return <Take key={take.id} recording={take} hide={hide} />;
  return (
    <div className="ai-panel">
      {hints.length > 0 && (
        <button
          type="button"
          className="quiet"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
        >
          {help ? "도움 닫기" : "도움"}
        </button>
      )}
      {help &&
        hints.map((h, i) => (
          <div key={i} className="lang-item">
            <Translation entry={h} hide={hide} />
            <Listen text={h.text} />
          </div>
        ))}
      <Recorder
        draft={{ lang, mode, topic, sessionId: session.id }}
        onRecord={onRecord}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void sendText(session.id, text.trim()).then((id) => {
            if (id) setText("");
          });
        }}
      >
        <label>
          글로 답하기
          <input
            lang={lang}
            value={text}
            maxLength={500}
            disabled={!!busy}
            placeholder={lang === "ja" ? "일본어로 적기" : "Type your answer"}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert">
            <GeminiFailureText message={error} />
          </p>
        )}
        <AiGate>
          {(ready) => (
            <button
              type="submit"
              className="quiet"
              disabled={!ready || !!busy || !text.trim()}
            >
              {busy === session.id ? "답을 기다리는 중…" : "글 보내기"}
            </button>
          )}
        </AiGate>
      </form>
    </div>
  );
}

export function TalkPanel({
  mode,
  topic,
  prompt,
  hide,
  onRecord,
}: {
  mode: "roleplay" | "conversation";
  topic: string;
  prompt: string;
  hide: boolean;
  onRecord: () => void;
}) {
  const { busy, errors, open } = useLanguageStore();
  const { session, waiting } = useSession(open[mode]);
  const [saving, setSaving] = useState(false);
  if (!session)
    return (
      <Card>
        <p>
          {mode === "roleplay"
            ? "AI가 점원이 되어 짧은 한 문장씩 말해요. 최대 6번 주고받아요."
            : "AI가 이 주제로 질문을 하나씩 해요. 말이나 글로 최대 6번 답해요."}
        </p>
        {errors.start && <p role="alert">{errors.start}</p>}
        <AiGate>
          {(ready) => (
            <button
              type="button"
              disabled={!ready || !!busy}
              onClick={() =>
                void startTalk({
                  lang: mode === "roleplay" ? "ja" : "en",
                  mode,
                  topic,
                  prompt,
                })
              }
            >
              {busy === "start"
                ? "준비하는 중…"
                : errors.start
                  ? "다시 시도"
                  : mode === "roleplay"
                    ? "상황극 시작"
                    : "질문 받기"}
            </button>
          )}
        </AiGate>
      </Card>
    );
  const turns = answeredTurns(session);
  return (
    <Card>
      <div className="section-head">
        <h3>{session.topic}</h3>
        <span className="pill">
          {turns} / {MAX_TURNS}번
        </span>
      </div>
      <Result session={session} hide={hide} />
      {waiting ? (
        <>
          <p role="alert">
            받은 답을 기기에 저장하지 못했어요. 저장한 뒤 이어 갈 수 있어요.
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              void storeResult(waiting).finally(() => setSaving(false));
            }}
          >
            결과 다시 저장
          </button>
        </>
      ) : (
        <>
          {turns < MAX_TURNS && (
            <TalkAnswer
              key={turns}
              session={session}
              hide={hide}
              onRecord={onRecord}
            />
          )}
          <button
            type="button"
            className="text-button"
            disabled={!!busy}
            onClick={() => openTalk(mode)}
          >
            {turns < MAX_TURNS ? "여기서 마치기" : "새로 시작하기"}
          </button>
        </>
      )}
    </Card>
  );
}

export function PracticeHistory({
  mode,
  hide = true,
}: {
  mode: LangMode;
  hide?: boolean;
}) {
  const { busy, open } = useLanguageStore();
  const [shown, show] = useState(false);
  const [selected, select] = useState<string>();
  const talk = mode === "roleplay" || mode === "conversation";
  const rows = useRows("langSessions")
    .filter((s) => s.mode === mode)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!rows.length) return null;
  return (
    <>
      <button
        type="button"
        className="text-button"
        aria-expanded={shown}
        onClick={() => show(!shown)}
      >
        지난 연습 {rows.length}개 {shown ? "닫기" : "보기"}
      </button>
      {shown &&
        rows.map((s) => (
          <Card key={s.id}>
            <button
              type="button"
              className="answer quiet"
              aria-expanded={selected === s.id}
              onClick={() => select(selected === s.id ? undefined : s.id)}
            >
              {s.date} · {s.topic}
              {talk && ` · ${answeredTurns(s)}/${MAX_TURNS}번`}
            </button>
            {selected === s.id && (
              <>
                {s.recordingId && <SavedPlayer id={s.recordingId} />}
                <Result session={s} hide={hide} />
                <div className="row">
                  {talk && !s.result && open[mode] !== s.id && (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => openTalk(mode, s.id)}
                    >
                      이어서 하기
                    </button>
                  )}
                  {!busy && (
                    <Delete onClick={() => void remove("langSessions", s)} />
                  )}
                </div>
              </>
            )}
          </Card>
        ))}
    </>
  );
}

// Answers whose recording is already gone still wait here to be stored.
function useOrphans() {
  const drafts = useDrafts();
  return useLanguageStore().unsaved.filter(
    (u) => !drafts.some((r) => r.id === u.recordingId),
  );
}
export function usePendingCount() {
  return useDrafts().length + useOrphans().length;
}
export function PendingRecordings({ hide }: { hide: boolean }) {
  const drafts = useDrafts(),
    orphans = useOrphans();
  const [sent, setSent] = useState<string>();
  const { session } = useSession(sent);
  return (
    <>
      <h2>아직 마치지 않은 녹음</h2>
      {session && (
        <Card>
          <h3>{session.topic}</h3>
          <Result session={session} hide={hide} />
        </Card>
      )}
      {!drafts.length && !orphans.length && <p>남은 녹음이 없어요.</p>}
      {drafts.map((r) => (
        <Card key={r.id}>
          <p>
            {new Date(r.createdAt).toLocaleString("ko-KR", {
              dateStyle: "short",
              timeStyle: "short",
            })}{" "}
            · {r.langDraft!.topic} · {formatClock(r.durationSec)}
          </p>
          <Take recording={r} hide={hide} onSent={setSent} />
        </Card>
      ))}
      {orphans.map((u) => (
        <Card key={u.session.id}>
          <Result session={u.session} hide={hide} />
          <button type="button" onClick={() => void storeResult(u)}>
            결과 다시 저장
          </button>
        </Card>
      ))}
    </>
  );
}
