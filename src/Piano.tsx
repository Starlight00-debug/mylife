import { useEffect, useRef, useState } from "react";
import {
  base,
  remove,
  save,
  today,
  useRows,
  useSetting,
  type Piece,
  type Practice,
} from "./data";
import { Card, Chart, Delete, Empty, Field } from "./ui";
import { streak, weekly } from "./logic";
import { PracticeTimer } from "./timers";

export function Metronome() {
  const [bpm, setBpm] = useState(80),
    [meter, setMeter] = useState("4/4"),
    [playing, setPlaying] = useState(false),
    [beat, setBeat] = useState(0),
    [error, setError] = useState("");
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!playing) return;
    const ctx = audio.current;
    if (!ctx || ctx.state === "closed") return;
    // A pending resume/suspend may be cancelled when restore unmounts this screen.
    void ctx.resume().catch(() => {});
    let next = ctx.currentTime + 0.05,
      count = 0;
    const scheduled: ReturnType<typeof setTimeout>[] = [];
    const nodes = new Set<OscillatorNode>();
    const schedule = () => {
      while (next < ctx.currentTime + 0.12) {
        const step = count % Number(meter.split("/")[0]),
          osc = ctx.createOscillator(),
          gain = ctx.createGain();
        osc.frequency.value = step === 0 ? 1100 : 740;
        gain.gain.setValueAtTime(0.18, next);
        gain.gain.exponentialRampToValueAtTime(0.001, next + 0.04);
        osc.connect(gain);
        gain.connect(ctx.destination);
        nodes.add(osc);
        osc.onended = () => {
          nodes.delete(osc);
          osc.disconnect();
          gain.disconnect();
        };
        osc.start(next);
        osc.stop(next + 0.05);
        scheduled.push(
          setTimeout(
            () => setBeat(step),
            Math.max(0, (next - ctx.currentTime) * 1000),
          ),
        );
        next += 60 / bpm;
        count++;
      }
    };
    schedule();
    const id = setInterval(schedule, 25);
    return () => {
      clearInterval(id);
      scheduled.forEach(clearTimeout);
      for (const osc of nodes) {
        try {
          osc.stop();
        } catch {
          /* It already ended. */
        }
      }
      if (ctx.state !== "closed") void ctx.suspend().catch(() => {});
    };
  }, [playing, bpm, meter]);
  useEffect(
    () => () => {
      const ctx = audio.current;
      audio.current = null;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
    },
    [],
  );
  return (
    <Card>
      <div className="section-head">
        <h3>나의 리듬, 메트로놈</h3>
        <span className="pill">{playing ? `${beat + 1} 박` : "준비"}</span>
      </div>
      <div className="split">
        <Field label="템포 (BPM)">
          <input
            type="number"
            min="30"
            max="240"
            value={bpm}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 30 && n <= 240) {
                if (playing && audio.current)
                  void audio.current.resume().catch(() => {});
                setBpm(n);
              }
            }}
          />
        </Field>
        <Field label="박자">
          <select
            value={meter}
            onChange={(e) => {
              if (playing && audio.current)
                void audio.current.resume().catch(() => {});
              setMeter(e.target.value);
            }}
          >
            {["2/4", "3/4", "4/4", "6/8"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      </div>
      <button
        type="button"
        onClick={async () => {
          if (playing) {
            setPlaying(false);
            return;
          }
          try {
            audio.current ??= new AudioContext();
            await audio.current.resume();
            setPlaying(true);
            setError("");
          } catch {
            setError("이 브라우저에서 오디오를 시작할 수 없습니다.");
          }
        }}
      >
        {playing ? "메트로놈 정지" : "메트로놈 시작"}
      </button>
      <p className="muted">강박은 높은 소리 · BPM은 각 박 기준</p>
      {error && <p role="alert">{error}</p>}
    </Card>
  );
}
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
}: {
  quick?: string;
  tick?: number;
}) {
  const pieces = useRows("pianoPieces"),
    practices = useRows("pianoPractices"),
    start = Number(useSetting("week", "1"));
  const [piece, setPiece] = useState<Piece | null>(null),
    [draft, setDraft] = useState<Practice | null>(null),
    [message, setMessage] = useState("");
  return (
    <>
      <p className="subtitle">매일 조금씩, 어제보다 한 마디 더.</p>
      <PracticeTimer
        startSignal={quick === "타이머" ? tick : 0}
        storageKey="pianoTimer"
        onFinish={(minutes) =>
          setDraft((d) => ({ ...(d ?? newPractice()), minutes }))
        }
      />
      <Metronome />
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
                <input
                  type="number"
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
      <div className="section-head">
        <h2>연습의 조각들</h2>
        <button className="text-button" onClick={() => setDraft(newPractice())}>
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
                setDraft(null);
                setMessage("연습을 기록했어요.");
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
                <input
                  required
                  type="number"
                  min="1"
                  max="1440"
                  value={draft.minutes}
                  onChange={(e) =>
                    setDraft({ ...draft, minutes: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="연습 BPM">
                <input
                  required
                  type="number"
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
                  if (confirm("저장하지 않고 나갈까요?")) setDraft(null);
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
            <button className="text-button" onClick={() => setDraft({ ...p })}>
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
