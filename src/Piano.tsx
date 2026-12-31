import NumberInput from "./NumberInput";
import { Metronome, type MetroControls } from "./Metronome";
import { useRef, useState } from "react";
import {
  base,
  db,
  remove,
  save,
  today,
  useRows,
  useSetting,
  type AiFeedback,
  type Piece,
  type Practice,
} from "./data";
import { Card, Chart, Delete, Empty, Field } from "./ui";
import { streak, weekly } from "./logic";
import { PianoAiFeedback } from "./PianoAiFeedback";
import { PracticeTimer } from "./timers";

const newPractice = (): Practice => ({
  ...base(),
  date: today(),
  pieceIds: [],
  minutes: 20,
  bpm: 80,
  focus: "",
  rating: 3,
  memo: "",
});
export default function Piano({
  quick = "",
  tick = 0,
  visible = true,
  onState,
  stopSignal = 0,
  onOpenSettings,
}: {
  quick?: string;
  tick?: number;
  visible?: boolean;
  onOpenSettings?: () => void;
} & MetroControls) {
  const pieces = useRows("pianoPieces"),
    practices = useRows("pianoPractices"),
    start = Number(useSetting("week", "1"));
  const [piece, setPiece] = useState<Piece | null>(null),
    [draft, setDraft] = useState<Practice | null>(null),
    [pendingFeedbackId, setPendingFeedbackId] = useState<string | null>(null),
    [recordStopMetro, setRecordStopMetro] = useState(0),
    [recordingBusy, setRecordingBusy] = useState(false),
    [message, setMessage] = useState("");
  const draftAnchorRef = useRef<HTMLDivElement | null>(null);
  return (
    <>
      <p className="subtitle">매일 조금씩, 어제보다 한 마디 더.</p>
      <PracticeTimer
        startSignal={quick === "타이머" ? tick : 0}
        storageKey="pianoTimer"
        onFinish={(minutes) => {
          setPendingFeedbackId(null);
          setDraft((d) => ({ ...(d ?? newPractice()), minutes }));
        }}
      />
      <Metronome
        onState={onState}
        stopSignal={stopSignal + recordStopMetro}
        recordingLocked={recordingBusy}
      />
      <PianoAiFeedback
        pieces={pieces}
        practices={practices}
        visible={visible}
        onStopMetronome={() => setRecordStopMetro((n) => n + 1)}
        onRecordingBusyChange={setRecordingBusy}
        onOpenSettings={onOpenSettings}
        onCreatePracticeForFeedback={(feedback: AiFeedback) => {
          setPendingFeedbackId(feedback.id);
          setDraft({
            ...base(),
            date: feedback.date,
            pieceIds: feedback.pieceId ? [feedback.pieceId] : [],
            minutes: Math.max(1, Math.ceil(feedback.durationSec / 60)),
            bpm: feedback.targetBpm ?? 80,
            focus: feedback.focus,
            rating: 3,
            memo: "",
          });
          setMessage(
            "녹음 시간과 곡을 채운 연습 기록을 열었어요. 저장하면 AI 피드백에 연결됩니다.",
          );
          setTimeout(
            () =>
              draftAnchorRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              }),
            0,
          );
        }}
      />
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <div className="section-head">
        <h2>나의 악보장</h2>
        <button
          className="text-button"
          onClick={() =>
            setPiece({
              ...base(),
              title: "",
              composer: "",
              status: "연습 중",
              targetBpm: 100,
            })
          }
        >
          ＋ 곡 추가
        </button>
      </div>
      {piece && (
        <Card>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await save("pianoPieces", {
                  ...piece,
                  title: piece.title.trim(),
                });
                setPiece(null);
              } catch (err) {
                setMessage(String(err));
              }
            }}
          >
            <h3>곡 관리</h3>
            <Field label="곡명">
              <input
                required
                maxLength={200}
                value={piece.title}
                onChange={(e) => setPiece({ ...piece, title: e.target.value })}
              />
            </Field>
            <Field label="작곡가">
              <input
                value={piece.composer}
                onChange={(e) =>
                  setPiece({ ...piece, composer: e.target.value })
                }
              />
            </Field>
            <div className="split">
              <Field label="상태">
                <select
                  value={piece.status}
                  onChange={(e) =>
                    setPiece({ ...piece, status: e.target.value })
                  }
                >
                  {["연습 중", "완성", "보류"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="목표 BPM">
                <NumberInput
                  required
                  min="20"
                  max="400"
                  value={piece.targetBpm}
                  onChange={(e) =>
                    setPiece({ ...piece, targetBpm: Number(e.target.value) })
                  }
                />
              </Field>
            </div>
            <div className="row">
              <button disabled={!piece.title.trim()}>곡 저장</button>
              <button
                type="button"
                className="text-button"
                onClick={() => setPiece(null)}
              >
                취소
              </button>
            </div>
          </form>
        </Card>
      )}
      {!pieces.length && !piece && (
        <Card>
          <Empty>연습하고 싶은 곡을 추가해 보세요.</Empty>
        </Card>
      )}
      {pieces.map((p) => (
        <Card key={p.id}>
          <div className="section-head">
            <h3>{p.title}</h3>
            <span className="pill">{p.status}</span>
          </div>
          <p>
            {p.composer || "작곡가 미입력"} · 목표 {p.targetBpm} BPM
          </p>
          <button className="text-button" onClick={() => setPiece({ ...p })}>
            편집
          </button>
          <Delete onClick={() => void remove("pianoPieces", p)} />
        </Card>
      ))}
      <div className="section-head" ref={draftAnchorRef}>
        <h2>연습의 조각들</h2>
        <button
          className="text-button"
          onClick={() => {
            setPendingFeedbackId(null);
            setDraft(newPractice());
          }}
        >
          ＋ 직접 기록
        </button>
      </div>
      {draft && (
        <Card>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await save("pianoPractices", draft);
                if (pendingFeedbackId) {
                  const target = await db
                    .records("aiFeedbacks")
                    .get(pendingFeedbackId);
                  if (target && !target.deletedAt) {
                    await save("aiFeedbacks", {
                      ...target,
                      practiceId: draft.id,
                    });
                  }
                  setPendingFeedbackId(null);
                  setMessage("연습을 기록하고 AI 피드백에 연결했어요.");
                } else {
                  setMessage("연습을 기록했어요.");
                }
                setDraft(null);
              } catch (err) {
                setMessage(String(err));
              }
            }}
          >
            <h3>피아노 연습 기록</h3>
            <Field label="연습 날짜">
              <input
                required
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </Field>
            <p className="muted">연습한 곡 (여러 곡 선택 가능)</p>
            {pieces.map((p) => (
              <label className="inline-check" key={p.id}>
                <input
                  type="checkbox"
                  checked={draft.pieceIds.includes(p.id)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      pieceIds: e.target.checked
                        ? [...draft.pieceIds, p.id]
                        : draft.pieceIds.filter((id) => id !== p.id),
                    })
                  }
                />
                {p.title}
              </label>
            ))}
            <div className="split">
              <Field label="연습 시간 (분)">
                <NumberInput
                  required

                  min="1"
                  max="1440"
                  value={draft.minutes}
                  onChange={(e) =>
                    setDraft({ ...draft, minutes: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="연습 BPM">
                <NumberInput
                  required

                  min="20"
                  max="400"
                  value={draft.bpm}
                  onChange={(e) =>
                    setDraft({ ...draft, bpm: Number(e.target.value) })
                  }
                />
              </Field>
            </div>
            <Field label="집중한 부분">
              <input
                placeholder="예: 12–20마디 왼손"
                value={draft.focus}
                onChange={(e) => setDraft({ ...draft, focus: e.target.value })}
              />
            </Field>
            <Field label="만족도">
              <select
                value={draft.rating}
                onChange={(e) =>
                  setDraft({ ...draft, rating: Number(e.target.value) })
                }
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option value={n} key={n}>
                    {"★".repeat(n)} {n}/5
                  </option>
                ))}
              </select>
            </Field>
            <Field label="연습 메모">
              <textarea
                value={draft.memo}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </Field>
            <div className="row">
              <button>연습 저장</button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (confirm("저장하지 않고 나갈까요?")) {
                    setDraft(null);
                    setPendingFeedbackId(null);
                  }
                }}
              >
                취소
              </button>
            </div>
          </form>
        </Card>
      )}
      {[...practices]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((p) => (
          <Card key={p.id}>
            <div className="section-head">
              <h3>{p.date}</h3>
              <span className="pill">{p.minutes}분</span>
            </div>
            <p>
              {p.pieceIds
                .map(
                  (id) => pieces.find((x) => x.id === id)?.title ?? "삭제된 곡",
                )
                .join(", ") || "자유 연습"}
              <br />
              {p.bpm} BPM · {"★".repeat(p.rating)}
            </p>
            {p.focus && <p>{p.focus}</p>}
            {p.memo && <p>{p.memo}</p>}
            <button
              className="text-button"
              onClick={() => {
                setPendingFeedbackId(null);
                setDraft({ ...p });
              }}
            >
              편집
            </button>
            <Delete onClick={() => void remove("pianoPractices", p)} />
          </Card>
        ))}
      <h2>쌓여가는 시간</h2>
      <Card>
        <p>
          연속 연습{" "}
          <strong className="metric">{streak(practices, today())}</strong> 일
        </p>
        <h3>주별 연습 시간 · 분</h3>
        <Chart
          data={Object.entries(weekly(practices, (p) => p.minutes, start))
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(-8)}
          label="주별 피아노 연습 시간"
        />
        <h3>곡별 누적 시간 · 분</h3>
        <Chart
          data={pieces.map((p) => [
            p.title,
            practices
              .filter((r) => r.pieceIds.includes(p.id))
              .reduce((sum, r) => sum + r.minutes / r.pieceIds.length, 0),
          ])}
          label="곡별 피아노 누적 시간"
        />
        <p className="muted">
          여러 곡을 연습한 시간은 선택한 곡 수로 나눕니다.
        </p>
      </Card>
    </>
  );
}
