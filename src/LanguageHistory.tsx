import { useEffect, useState } from "react";
import {
  getRecording,
  isLanguageRecording,
  useLanguageDrafts,
  useRows,
} from "./data";
import { confidenceLabel } from "./gemini";
import type { JaSpeechEntry } from "./lang-data/types";
import { expressionKey, saveExpression } from "./language-cards";
import {
  answeredTurns,
  MAX_TURNS,
  type LangSession,
  type RepeatResult,
  type SpeakingResult,
} from "./language-sessions";
import { Listen, Translation } from "./LanguageListen";
import { formatClock } from "./piano-media";
import { Card } from "./ui";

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

export default function LanguageHistory({
  lang,
  hide,
}: {
  lang: "ja" | "en";
  hide: boolean;
}) {
  const sessions = useRows("langSessions")
    .filter((row) => row.lang === lang)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const drafts = useLanguageDrafts().filter(
    (row) => row.langDraft?.lang === lang,
  );
  if (!sessions.length && !drafts.length) return null;
  return (
    <details>
      <summary>지난 연습 {sessions.length + drafts.length}개 보기</summary>
      {sessions.map((session) => (
        <Card key={session.id}>
          <details>
            <summary>
              {session.date} · {session.topic}
              {(session.mode === "roleplay" ||
                session.mode === "conversation") &&
                ` · ${answeredTurns(session)}/${MAX_TURNS}번`}
            </summary>
            {session.recordingId && <SavedPlayer id={session.recordingId} />}
            <Result session={session} hide={hide} />
          </details>
        </Card>
      ))}
      {drafts.map((recording) => (
        <Card key={recording.id}>
          <details>
            <summary>
              보관된 녹음 · {recording.langDraft?.topic} ·{" "}
              {formatClock(recording.durationSec)}
            </summary>
            <Player blob={recording.blob} />
          </details>
        </Card>
      ))}
    </details>
  );
}
