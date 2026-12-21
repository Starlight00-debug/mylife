import { useEffect, useState } from "react";
import {
  base,
  db,
  refresh,
  remove,
  save,
  today,
  useRows,
  useSetting,
  type Session,
  type GymSet,
} from "./data";
import { Card, Chart, Delete, Empty, Field } from "./ui";
import { oneRM } from "./logic";
import { RestTimer } from "./timers";
export default function Gym({
  quick = "",
  tick = 0,
}: {
  quick?: string;
  tick?: number;
}) {
  const exercises = useRows("exercises"),
    sessions = useRows("gymSessions"),
    sets = useRows("gymSets"),
    unit = useSetting("unit", "kg"),
    defaultRest = Number(useSetting("rest", "90"));
  const [draft, setDraft] = useState<Session | null>(null),
    [rows, setRows] = useState<GymSet[]>([]),
    [search, setSearch] = useState(""),
    [part, setPart] = useState("가슴"),
    [detail, setDetail] = useState(""),
    [period, setPeriod] = useState("90"),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (quick === "헬스")
      setDraft(
        (d) =>
          d ?? {
            ...base(),
            date: today(),
            startedAt: new Date().toISOString(),
            endedAt: "",
            memo: "",
          },
      );
  }, [quick, tick]);
  const factor = unit === "lb" ? 2.2046226218 : 1;
  const edit = (s: Session) => {
    setDraft({ ...s });
    setRows(
      sets
        .filter((r) => r.sessionId === s.id)
        .sort((a, b) => a.order - b.order),
    );
    setMessage("");
  };
  const addSet = (exerciseId: string) => {
    if (!draft) return;
    setRows((r) => [
      ...r,
      {
        ...base(),
        sessionId: draft.id,
        exerciseId,
        order: r.length,
        weightKg: 0,
        reps: 0,
        done: false,
        durationMin: 0,
        distanceKm: 0,
      },
    ]);
  };
  const update = (id: string, p: Partial<GymSet>) =>
    setRows((r) => r.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const persist = async () => {
    if (!draft || !rows.length) {
      setMessage("종목을 한 개 이상 추가해 주세요.");
      return;
    }
    try {
      await db.transaction(
        "rw",
        db.records("gymSessions"),
        db.records("gymSets"),
        async () => {
          await db.records("gymSessions").put({
            ...draft,
            endedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
          const old = await db.records("gymSets").toArray();
          for (const s of old.filter(
            (r) => r.sessionId === draft.id && !rows.some((n) => n.id === r.id),
          ))
            await db.records("gymSets").put({
              ...s,
              deletedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          await db.records("gymSets").bulkPut(
            rows.map((r, order) => ({
              ...r,
              sessionId: draft.id,
              order,
              updatedAt: new Date().toISOString(),
            })),
          );
        },
      );
      refresh();
      setDraft(null);
      setRows([]);
      setMessage("운동을 기록했어요.");
    } catch (e) {
      setMessage(String(e));
    }
  };
  const exercise = exercises.find((e) => e.id === detail),
    history = sets.filter(
      (s) =>
        s.exerciseId === detail &&
        s.done &&
        sessions.some((x) => x.id === s.sessionId),
    );
  const filtered = history.filter((s) => {
    const session = sessions.find((x) => x.id === s.sessionId)!;
    return Date.parse(session.date) >= Date.now() - Number(period) * 86400000;
  });
  const trend = Object.entries(
    filtered.reduce<Record<string, number>>((acc, s) => {
      const date = sessions.find((x) => x.id === s.sessionId)!.date;
      acc[date] = Math.max(acc[date] ?? 0, oneRM(s.weightKg, s.reps) * factor);
      return acc;
    }, {}),
  ).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {!draft ? (
        <>
          <div className="section-head">
            <h2>오늘의 움직임</h2>
            <button
              onClick={() => {
                setDraft({
                  ...base(),
                  date: today(),
                  startedAt: new Date().toISOString(),
                  endedAt: "",
                  memo: "",
                });
                setRows([]);
                setMessage("");
              }}
            >
              ＋ 헬스 기록
            </button>
          </div>
          {!sessions.length && (
            <Card>
              <Empty>
                첫 세트부터, 차곡차곡.
                <br />
                오늘의 운동을 남겨 보세요.
              </Empty>
            </Card>
          )}
          {[...sessions]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((s) => {
              const ss = sets.filter((r) => r.sessionId === s.id);
              return (
                <Card key={s.id}>
                  <div className="section-head">
                    <h3>{s.date}</h3>
                    <span className="pill">
                      {new Set(ss.map((r) => r.exerciseId)).size}종목
                    </span>
                  </div>
                  <p>
                    {Math.round(
                      ss
                        .filter((r) => r.done)
                        .reduce((n, r) => n + r.weightKg * r.reps, 0) * factor,
                    ).toLocaleString()}{" "}
                    {unit} · 총 볼륨
                  </p>
                  {s.memo && <p>{s.memo}</p>}
                  <button className="text-button" onClick={() => edit(s)}>
                    기록 편집 →
                  </button>
                  <Delete onClick={() => void remove("gymSessions", s)} />
                </Card>
              );
            })}
          <h2>종목별 성장</h2>
          <Field label="종목 선택">
            <select value={detail} onChange={(e) => setDetail(e.target.value)}>
              <option value="">종목을 골라 주세요</option>
              {exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
          {exercise && (
            <Card>
              <h3>{exercise.name}</h3>
              <div className="split">
                <div>
                  <p>최고 무게</p>
                  <strong className="metric">
                    {(
                      Math.max(0, ...history.map((s) => s.weightKg)) * factor
                    ).toFixed(1)}
                  </strong>
                  <small> {unit}</small>
                </div>
                <div>
                  <p>추정 1RM</p>
                  <strong className="metric">
                    {(
                      Math.max(
                        0,
                        ...history.map((s) => oneRM(s.weightKg, s.reps)),
                      ) * factor
                    ).toFixed(1)}
                  </strong>
                  <small> {unit}</small>
                </div>
              </div>
              <Field label="조회 기간">
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="30">최근 30일</option>
                  <option value="90">최근 90일</option>
                  <option value="36500">전체</option>
                </select>
              </Field>
              <Chart data={trend} label="날짜별 추정 1RM 추이" />
              <p className="muted">Epley 추정치 · 완료한 세트 기준</p>
            </Card>
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persist();
          }}
        >
          <Card>
            <h2>헬스 기록</h2>
            <Field label="운동 날짜">
              <input
                required
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </Field>
            <Field label="오늘의 메모">
              <textarea
                value={draft.memo}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </Field>
          </Card>
          {[...new Set(rows.map((s) => s.exerciseId))].map((id) => {
            const ex = exercises.find((e) => e.id === id);
            if (!ex) return null;
            return (
              <Card key={id}>
                <div className="section-head">
                  <h3>{ex.name}</h3>
                  <span className="pill">{ex.bodyPart}</span>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    const prior = sessions
                      .filter(
                        (s) =>
                          s.id !== draft.id &&
                          s.date <= draft.date &&
                          sets.some(
                            (r) => r.sessionId === s.id && r.exerciseId === id,
                          ),
                      )
                      .sort(
                        (a, b) =>
                          b.date.localeCompare(a.date) ||
                          b.startedAt.localeCompare(a.startedAt),
                      )[0];
                    if (!prior) {
                      setMessage("이 종목의 이전 기록이 없습니다.");
                      return;
                    }
                    setRows((r) => [
                      ...r.filter((s) => s.exerciseId !== id),
                      ...sets
                        .filter(
                          (s) =>
                            s.sessionId === prior.id && s.exerciseId === id,
                        )
                        .sort((a, b) => a.order - b.order)
                        .map((s) => ({
                          ...s,
                          ...base(),
                          sessionId: draft.id,
                          done: false,
                        })),
                    ]);
                    setMessage(`${prior.date} 기록을 불러왔어요.`);
                  }}
                >
                  이전 기록 불러오기
                </button>
                <div className="set-row muted">
                  <span>#</span>
                  <span>
                    {ex.kind === "cardio" ? "시간 (분)" : `무게 (${unit})`}
                  </span>
                  <span>{ex.kind === "cardio" ? "거리 (km)" : "횟수"}</span>
                  <span>완료</span>
                  <span />
                </div>
                {rows
                  .filter((s) => s.exerciseId === id)
                  .map((s, i) => (
                    <div className="set-row" key={s.id}>
                      <small>{i + 1}</small>
                      <input
                        aria-label={`${ex.name} ${i + 1} ${ex.kind === "cardio" ? "시간" : "무게"}`}
                        required
                        type="number"
                        min="0"
                        step="any"
                        value={
                          ex.kind === "cardio"
                            ? s.durationMin
                            : Number((s.weightKg * factor).toFixed(2))
                        }
                        onChange={(e) =>
                          update(
                            s.id,
                            ex.kind === "cardio"
                              ? { durationMin: Number(e.target.value) }
                              : { weightKg: Number(e.target.value) / factor },
                          )
                        }
                      />
                      <input
                        aria-label={`${ex.name} ${i + 1} ${ex.kind === "cardio" ? "거리" : "횟수"}`}
                        required
                        type="number"
                        min="0"
                        step={ex.kind === "cardio" ? "any" : "1"}
                        value={ex.kind === "cardio" ? s.distanceKm : s.reps}
                        onChange={(e) =>
                          update(
                            s.id,
                            ex.kind === "cardio"
                              ? { distanceKm: Number(e.target.value) }
                              : { reps: Number(e.target.value) },
                          )
                        }
                      />
                      <input
                        aria-label={`${ex.name} ${i + 1} 완료`}
                        type="checkbox"
                        checked={s.done}
                        onChange={(e) =>
                          update(s.id, { done: e.target.checked })
                        }
                      />
                      <button
                        aria-label="세트 삭제"
                        type="button"
                        onClick={() =>
                          setRows((r) => r.filter((x) => x.id !== s.id))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => addSet(id)}
                >
                  ＋ 세트 추가
                </button>
                <Field label="종목 휴식 (초)">
                  <input
                    type="number"
                    min="1"
                    max="3600"
                    value={ex.restSec}
                    onChange={(e) => {
                      if (Number(e.target.value) > 0)
                        void save("exercises", {
                          ...ex,
                          restSec: Number(e.target.value),
                        });
                    }}
                  />
                </Field>
                <RestTimer seconds={ex.restSec} />
              </Card>
            );
          })}
          <Card>
            <h3>종목 추가</h3>
            <Field label="종목 검색 또는 새 이름">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="예: 벤치프레스"
              />
            </Field>
            <div className="row">
              {exercises
                .filter((e) => e.name.includes(search))
                .map((e) => (
                  <button
                    type="button"
                    className="text-button"
                    key={e.id}
                    onClick={() => addSet(e.id)}
                  >
                    ＋ {e.name}
                  </button>
                ))}
            </div>
            <Field label="새 종목 부위">
              <select value={part} onChange={(e) => setPart(e.target.value)}>
                {["가슴", "등", "하체", "어깨", "팔", "코어", "유산소"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </select>
            </Field>
            <button
              type="button"
              disabled={
                !search.trim() ||
                exercises.some((e) => e.name === search.trim())
              }
              onClick={async () => {
                const ex = {
                  ...base(),
                  name: search.trim(),
                  bodyPart: part,
                  kind:
                    part === "유산소"
                      ? ("cardio" as const)
                      : ("strength" as const),
                  restSec: defaultRest,
                };
                await save("exercises", ex);
                addSet(ex.id);
                setSearch("");
              }}
            >
              새 종목 만들고 추가
            </button>
          </Card>
          <div className="row">
            <button type="submit">운동 저장</button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                if (confirm("저장하지 않고 나갈까요?")) {
                  setDraft(null);
                  setRows([]);
                }
              }}
            >
              취소
            </button>
          </div>
        </form>
      )}
    </>
  );
}
