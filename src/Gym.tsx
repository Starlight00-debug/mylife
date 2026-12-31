import NumberInput from "./NumberInput";
import { Fragment, useEffect, useState } from "react";
import {
  base,
  db,
  refresh,
  save,
  today,
  useRows,
  useSetting,
  type Session,
  type GymSet,
} from "./data";
import { Card, Chart, Empty, Field } from "./ui";
import { completedSetNeedsReps } from "./number-input";
import {
  cardioMetrics,
  cardioTotal,
  completedCardioNeedsValue,
  editCardio,
  fillDistance,
  isManualDistance,
  reuseCardio,
  type CardioMetric,
} from "./cardio";
import { oneRM } from "./logic";
import GymHistory from "./GymHistory";
import { bodyParts, groupByPart, sameExerciseName } from "./gym-history";
import { RestTimer } from "./timers";
export default function Gym({
  quick = "",
  tick = 0,
}: {
  quick?: string;
  tick?: number;
}) {
  const allExercises = useRows("exercises", true),
    exercises = allExercises.filter((e) => !e.deletedAt),
    sessions = useRows("gymSessions"),
    sets = useRows("gymSets"),
    unit = useSetting("unit", "kg"),
    defaultRest = Number(useSetting("rest", "90"));
  const [blankSets, setBlankSets] = useState<Set<string>>(() => new Set());
  // Rows whose distance was typed by hand and must not be recalculated.
  const [manualSets, setManualSets] = useState<Set<string>>(() => new Set());
  const [metric, setMetric] = useState<CardioMetric>("distanceKm");
  // The row that stopped the last save; its reason is shown right below it.
  const [blockedId, setBlockedId] = useState("");
  const [draft, setDraft] = useState<Session | null>(null),
    [rows, setRows] = useState<GymSet[]>([]),
    [search, setSearch] = useState(""),
    [part, setPart] = useState("가슴"),
    [detail, setDetail] = useState(""),
    [period, setPeriod] = useState("90"),
    [message, setMessage] = useState(""),
    [reveal, setReveal] = useState("");
  useEffect(() => {
    if (!draft && reveal && sessions.some((s) => s.id === reveal)) {
      const frame = requestAnimationFrame(() =>
        document
          .getElementById(`session-${reveal}`)
          ?.scrollIntoView({ block: "start" }),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [draft, reveal, sessions]);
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
    const saved = sets
      .filter((r) => r.sessionId === s.id)
      .sort((a, b) => a.order - b.order);
    setRows(saved);
    setManualSets(new Set(saved.filter(isManualDistance).map((r) => r.id)));
    setMessage("");
    setBlockedId("");
  };
  const addSet = (exerciseId: string) => {
    if (!draft) return;
    const identity = base();
    setBlankSets((ids) => new Set([...ids, identity.id]));
    setRows((r) => [
      ...r,
      {
        ...identity,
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
  const updateCardio = (id: string, p: Partial<GymSet>) =>
    setRows((r) =>
      r.map((s) => (s.id === id ? editCardio(s, p, manualSets.has(id)) : s)),
    );
  const isCardio = (exerciseId: string) =>
    allExercises.find((e) => e.id === exerciseId)?.kind === "cardio";
  const persist = async () => {
    if (!draft || !rows.length) {
      setMessage("종목을 한 개 이상 추가해 주세요.");
      return;
    }
    const ready = rows.map((row) => {
      if (!isCardio(row.exerciseId)) return row;
      const next = fillDistance(row, manualSets.has(row.id));
      for (const key of ["inclinePct", "speedKmh", "calories"] as const)
        if (next[key] === undefined) delete next[key];
      return next;
    });
    const invalid = ready.find((row) =>
      isCardio(row.exerciseId)
        ? completedCardioNeedsValue(row)
        : completedSetNeedsReps(row),
    );
    if (invalid) {
      const cardio = isCardio(invalid.exerciseId);
      setMessage("");
      setBlockedId(invalid.id);
      requestAnimationFrame(() => {
        const input = document.getElementById(
          `gym-${cardio ? "time" : "reps"}-${invalid.id}`,
        );
        input?.focus();
        input?.scrollIntoView({ block: "center" });
      });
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
            (r) =>
              r.sessionId === draft.id && !ready.some((n) => n.id === r.id),
          ))
            await db.records("gymSets").put({
              ...s,
              deletedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          await db.records("gymSets").bulkPut(
            ready.map((r, order) => ({
              ...r,
              sessionId: draft.id,
              order,
              updatedAt: new Date().toISOString(),
            })),
          );
        },
      );
      setReveal(draft.id);
      setBlankSets(new Set());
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
  const cardioTrend = [
    ...new Set(
      filtered.map((s) => sessions.find((x) => x.id === s.sessionId)!.date),
    ),
  ]
    .sort()
    .map((date): [string, number] => [
      date,
      cardioTotal(
        filtered.filter((s) =>
          sessions.some((x) => x.id === s.sessionId && x.date === date),
        ),
        metric,
      ),
    ])
    .filter(([, value]) => value);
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
          <GymHistory
            sessions={sessions}
            sets={sets}
            exercises={allExercises}
            unit={unit}
            edit={edit}
            reveal={reveal}
          />
          <details className="card">
            <summary>종목 부위 관리</summary>
            <p className="muted">
              부위만 바꿀 수 있어요. 과거 기록도 현재 부위로 표시해요.
            </p>
            {groupByPart(exercises, (e) => e.bodyPart).map(
              ([group, entries]) => (
                <section key={group}>
                  <h3>{group}</h3>
                  {entries.map((e) => (
                    <Field key={e.id} label={`${e.name} 부위`}>
                      <select
                        value={e.bodyPart}
                        onChange={(event) =>
                          void save("exercises", {
                            ...e,
                            bodyPart: event.target.value,
                          })
                        }
                      >
                        {!bodyParts.includes(e.bodyPart) && (
                          <option value={e.bodyPart}>
                            {e.bodyPart.trim() || "기타"}
                          </option>
                        )}
                        {bodyParts.map((part) => (
                          <option key={part}>{part}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </section>
              ),
            )}
          </details>
          <h2>종목별 성장</h2>
          <Field label="종목 선택">
            <select value={detail} onChange={(e) => setDetail(e.target.value)}>
              <option value="">종목을 골라 주세요</option>
              {groupByPart(exercises, (e) => e.bodyPart).map(
                ([group, entries]) => (
                  <optgroup label={group} key={group}>
                    {entries.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </optgroup>
                ),
              )}
            </select>
          </Field>
          {exercise && (
            <Card>
              <h3>{exercise.name}</h3>
              {exercise.kind !== "cardio" && (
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
              )}
              {exercise.kind === "cardio" && (
                <Field label="그래프 항목">
                  <select
                    value={metric}
                    onChange={(e) => setMetric(e.target.value as CardioMetric)}
                  >
                    {Object.entries(cardioMetrics).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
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
              {exercise.kind === "cardio" ? (
                <>
                  <Chart
                    data={cardioTrend}
                    digits={2}
                    label={`날짜별 ${cardioMetrics[metric]} 추이`}
                  />
                  <p className="muted">날짜별 합계 · 완료한 줄 기준</p>
                </>
              ) : (
                <>
                  <Chart data={trend} label="날짜별 추정 1RM 추이" />
                  <p className="muted">Epley 추정치 · 완료한 세트 기준</p>
                </>
              )}
            </Card>
          )}
        </>
      ) : (
        <>
          <GymHistory
            compact
            focus={quick === "오늘 헬스" ? tick : 0}
            sessions={sessions}
            sets={sets}
            exercises={allExercises}
            unit={unit}
            edit={edit}
          />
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
              const ex = allExercises.find((e) => e.id === id) ?? {
                ...base(),
                id,
                name: "종목 정보 없음",
                bodyPart: "기타",
                kind: "strength" as const,
                restSec: defaultRest,
              };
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
                              (r) =>
                                r.sessionId === s.id && r.exerciseId === id,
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
                            ...(ex.kind === "cardio" ? reuseCardio(s) : s),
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
                  {ex.kind !== "cardio" && (
                    <div className="set-row muted">
                      <span>#</span>
                      <span>무게 ({unit})</span>
                      <span>횟수</span>
                      <span>완료</span>
                      <span />
                    </div>
                  )}
                  {rows
                    .filter((s) => s.exerciseId === id)
                    .map((s, i) => {
                      const done = (
                        <input
                          aria-label={`${ex.name} ${i + 1} 완료`}
                          type="checkbox"
                          checked={s.done}
                          onChange={(e) =>
                            update(s.id, { done: e.target.checked })
                          }
                        />
                      );
                      const removeRow = (
                        <button
                          aria-label="세트 삭제"
                          type="button"
                          onClick={() =>
                            setRows((r) => r.filter((x) => x.id !== s.id))
                          }
                        >
                          ×
                        </button>
                      );
                      const blocked = s.id === blockedId &&
                        (ex.kind === "cardio"
                          ? completedCardioNeedsValue(s)
                          : completedSetNeedsReps(s)) && (
                          <p role="alert" className="notice">
                            {ex.kind === "cardio"
                              ? "시간, 거리, 칼로리 중 하나를 입력하세요"
                              : "횟수를 입력하세요"}
                          </p>
                        );
                      if (ex.kind !== "cardio")
                        return (
                          <Fragment key={s.id}>
                            <div className="set-row">
                              <small>{i + 1}</small>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 무게`}
                                emptyZero={blankSets.has(s.id)}
                                min="0"
                                step="any"
                                value={Number((s.weightKg * factor).toFixed(2))}
                                onChange={(e) =>
                                  update(s.id, {
                                    weightKg: Number(e.target.value) / factor,
                                  })
                                }
                              />
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 횟수`}
                                id={`gym-reps-${s.id}`}
                                emptyZero={blankSets.has(s.id)}
                                min="0"
                                step="1"
                                value={s.reps}
                                onChange={(e) =>
                                  update(s.id, { reps: Number(e.target.value) })
                                }
                              />
                              {done}
                              {removeRow}
                            </div>
                            {blocked}
                          </Fragment>
                        );
                      const optional = (text: string) =>
                        text === "" ? undefined : Number(text);
                      return (
                        <Fragment key={s.id}>
                          <div className="cardio-row">
                            <small>{i + 1}</small>
                            <label>
                              <span>경사도 %</span>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 경사도`}
                                min="0"
                                step="any"
                                value={s.inclinePct ?? ""}
                                onChange={(e) =>
                                  updateCardio(s.id, {
                                    inclinePct: optional(e.target.value),
                                  })
                                }
                              />
                            </label>
                            <label>
                              <span>속도 km/h</span>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 속도`}
                                min="0"
                                step="any"
                                value={s.speedKmh ?? ""}
                                onChange={(e) =>
                                  updateCardio(s.id, {
                                    speedKmh: optional(e.target.value),
                                  })
                                }
                              />
                            </label>
                            <label>
                              <span>시간 분</span>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 시간`}
                                id={`gym-time-${s.id}`}
                                min="0"
                                step="any"
                                value={s.durationMin || ""}
                                onChange={(e) =>
                                  updateCardio(s.id, {
                                    durationMin: Number(e.target.value),
                                  })
                                }
                              />
                            </label>
                            <label>
                              <span>거리 km</span>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 거리`}
                                min="0"
                                step="any"
                                value={s.distanceKm || ""}
                                onChange={(e) => {
                                  const distanceKm = Number(e.target.value);
                                  setManualSets((ids) => {
                                    const next = new Set(ids);
                                    if (distanceKm) next.add(s.id);
                                    else next.delete(s.id);
                                    return next;
                                  });
                                  update(s.id, { distanceKm });
                                }}
                                onBlur={(e) => {
                                  // Refill only after leaving, so typing "0.5"
                                  // or clearing the field is not interrupted.
                                  if (!Number(e.target.value))
                                    setRows((r) =>
                                      r.map((x) =>
                                        x.id === s.id
                                          ? fillDistance(x, false)
                                          : x,
                                      ),
                                    );
                                }}
                              />
                            </label>
                            <label>
                              <span>칼로리 kcal</span>
                              <NumberInput
                                aria-label={`${ex.name} ${i + 1} 칼로리`}
                                min="0"
                                step="1"
                                value={s.calories ?? ""}
                                onChange={(e) =>
                                  updateCardio(s.id, {
                                    calories: optional(e.target.value),
                                  })
                                }
                              />
                            </label>
                            {done}
                            {removeRow}
                          </div>
                          {blocked}
                        </Fragment>
                      );
                    })}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => addSet(id)}
                  >
                    ＋ 세트 추가
                  </button>
                  <Field label="종목 휴식 (초)">
                    <NumberInput
                      restoreEmpty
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
              {groupByPart(
                exercises.filter((e) => e.name.trim().includes(search.trim())),
                (e) => e.bodyPart,
              ).map(([group, entries]) => (
                <section className="exercise-group" key={group}>
                  <h3>{group}</h3>
                  <div className="row">
                    {entries.map((e) => (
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
                </section>
              ))}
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
                  exercises.some((e) => sameExerciseName(e.name, search))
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
        </>
      )}
    </>
  );
}
