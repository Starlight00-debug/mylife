import NumberInput from "./NumberInput";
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
  type GolfPractice,
  type GolfProblem,
  type GolfSolution,
  type GolfItem,
} from "./data";
import { Card, Chart, Delete, Empty, Field } from "./ui";
import { weekly } from "./logic";
import { PracticeTimer } from "./timers";
const categories = [
  "드라이버",
  "우드",
  "아이언",
  "웨지",
  "숏게임",
  "퍼팅",
  "기타",
];
const statuses = { open: "진행 중", solved: "해결됨", hold: "보류" };
const results = { better: "좋아짐", same: "그대로", worse: "나빠짐" };
const effects = { good: "효과 있음", unknown: "모름", bad: "효과 없음" };
const newPractice = (): GolfPractice => ({
  ...base(),
  date: today(),
  place: "연습장",
  minutes: 30,
  balls: [],
  memo: "",
});
export default function Golf({
  quick = "",
  tick = 0,
}: {
  quick?: string;
  tick?: number;
}) {
  const practices = useRows("golfPractices"),
    problems = useRows("golfProblems"),
    solutions = useRows("golfSolutions"),
    items = useRows("golfPracticeItems"),
    week = Number(useSetting("week", "1"));
  const [mode, setMode] = useState("연습 기록"),
    [draft, setDraft] = useState<GolfPractice | null>(null),
    [draftItems, setDraftItems] = useState<GolfItem[]>([]),
    [problem, setProblem] = useState<GolfProblem | null>(null),
    [solution, setSolution] = useState<GolfSolution | null>(null),
    [selected, setSelected] = useState(""),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (quick === "골프") {
      setDraft((d) => d ?? newPractice());
      setMode("연습 기록");
    }
    if (quick === "오늘 골프") setMode("연습 기록");
    if (quick === "문제점") setMode("문제점 관리");
  }, [quick, tick]);
  const selectedProblem = problems.find((p) => p.id === selected);
  const begin = (p: GolfPractice) => {
    setDraft({ ...p, balls: p.balls.map((b) => ({ ...b })) });
    setDraftItems(
      items.filter((i) => i.practiceId === p.id).map((i) => ({ ...i })),
    );
    setMode("연습 기록");
  };
  const editItem = (id: string, patch: Partial<GolfItem>) =>
    setDraftItems((rows) =>
      rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  const months = practices.reduce<Record<string, number>>((acc, p) => {
    const key = p.date.slice(0, 7);
    acc[key] = (acc[key] ?? 0) + p.minutes;
    return acc;
  }, {});
  return (
    <>
      <p className="subtitle">좋은 스윙은, 작은 발견에서 시작해요.</p>
      <div className="segmented">
        {["연습 기록", "문제점 관리", "통계"].map((m) => (
          <button
            key={m}
            className={mode === m ? "active" : ""}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {mode === "연습 기록" && (
        <>
          <PracticeTimer
            storageKey="golfTimer"
            onFinish={(minutes) => {
              setDraft((d) => ({ ...(d ?? newPractice()), minutes }));
              setMode("연습 기록");
            }}
          />
          <div className="section-head">
            <h2>오늘의 연습 노트</h2>
            <button onClick={() => begin(newPractice())}>＋ 연습 기록</button>
          </div>
          {draft && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await db.transaction(
                    "rw",
                    db.records("golfPractices"),
                    db.records("golfPracticeItems"),
                    async () => {
                      await db
                        .records("golfPractices")
                        .put({ ...draft, updatedAt: new Date().toISOString() });
                      for (const old of items.filter(
                        (i) =>
                          i.practiceId === draft.id &&
                          !draftItems.some((d) => d.id === i.id),
                      ))
                        await db
                          .records("golfPracticeItems")
                          .put({ ...old, deletedAt: new Date().toISOString() });
                      await db.records("golfPracticeItems").bulkPut(
                        draftItems.map((i) => ({
                          ...i,
                          updatedAt: new Date().toISOString(),
                        })),
                      );
                    },
                  );
                  refresh();
                  setDraft(null);
                  setDraftItems([]);
                  setMessage("발견과 연습을 함께 기록했어요.");
                } catch (err) {
                  setMessage(String(err));
                }
              }}
            >
              <Card>
                <h3>골프 연습 기록</h3>
                <Field label="연습 날짜">
                  <input
                    required
                    type="date"
                    value={draft.date}
                    onChange={(e) =>
                      setDraft({ ...draft, date: e.target.value })
                    }
                  />
                </Field>
                <div className="split">
                  <Field label="장소">
                    <select
                      value={draft.place}
                      onChange={(e) =>
                        setDraft({ ...draft, place: e.target.value })
                      }
                    >
                      {["연습장", "스크린", "필드 연습"].map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="연습 시간 (분)">
                    <NumberInput
                      min="1"
                      max="1440"
                      required
                      value={draft.minutes}
                      onChange={(e) =>
                        setDraft({ ...draft, minutes: Number(e.target.value) })
                      }
                    />
                  </Field>
                </div>
                <Field label="그날 메모">
                  <textarea
                    value={draft.memo}
                    onChange={(e) =>
                      setDraft({ ...draft, memo: e.target.value })
                    }
                  />
                </Field>
                <details>
                  <summary>클럽별 공 개수 (선택)</summary>
                  {draft.balls.map((b, i) => (
                    <div className="row" key={i}>
                      <Field label={`클럽 ${i + 1}`}>
                        <input
                          required
                          value={b.club}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              balls: draft.balls.map((x, j) =>
                                j === i ? { ...x, club: e.target.value } : x,
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label="공 개수">
                        <NumberInput
                          emptyZero={
                            !practices.find((p) => p.id === draft.id)?.balls[i]
                          }
                          min="0"
                          step="1"
                          value={b.count}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              balls: draft.balls.map((x, j) =>
                                j === i
                                  ? { ...x, count: Number(e.target.value) }
                                  : x,
                              ),
                            })
                          }
                        />
                      </Field>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            balls: draft.balls.filter((_, j) => j !== i),
                          })
                        }
                      >
                        제거
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        balls: [...draft.balls, { club: "드라이버", count: 0 }],
                      })
                    }
                  >
                    ＋ 클럽 추가
                  </button>
                </details>
              </Card>
              <h2>오늘 다룬 문제점</h2>
              <p className="muted">
                진행 중인 문제점과 효과 있던 해결책을 먼저 살펴보세요.
              </p>
              {[...problems]
                .sort(
                  (a, b) =>
                    Number(b.status === "open") - Number(a.status === "open"),
                )
                .map((p) => {
                  const item = draftItems.find((i) => i.problemId === p.id),
                    ss = solutions.filter((s) => s.problemId === p.id);
                  return (
                    <Card key={p.id}>
                      <label className="inline-check">
                        <input
                          type="checkbox"
                          checked={!!item}
                          onChange={(e) =>
                            setDraftItems((rows) =>
                              e.target.checked
                                ? [
                                    ...rows,
                                    {
                                      ...base(),
                                      practiceId: draft.id,
                                      problemId: p.id,
                                      solutionId: "",
                                      result: "same",
                                      memo: "",
                                    },
                                  ]
                                : rows.filter((i) => i.problemId !== p.id),
                            )
                          }
                        />
                        <strong>{p.title}</strong>
                        <span className="pill">{statuses[p.status]}</span>
                      </label>
                      {ss
                        .filter((s) => s.effect === "good")
                        .map((s) => (
                          <p key={s.id} className="muted">
                            ✓ {s.content}
                          </p>
                        ))}
                      {item && (
                        <>
                          <Field label="오늘 해본 해결책">
                            <select
                              value={item.solutionId}
                              onChange={(e) =>
                                editItem(item.id, {
                                  solutionId: e.target.value,
                                })
                              }
                            >
                              <option value="">
                                선택 안 함 · 아래 메모에 직접 작성 가능
                              </option>
                              {ss.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.content}
                                </option>
                              ))}
                            </select>
                          </Field>
                          <Field label="오늘의 결과">
                            <select
                              value={item.result}
                              onChange={(e) =>
                                editItem(item.id, {
                                  result: e.target.value as GolfItem["result"],
                                })
                              }
                            >
                              {Object.entries(results).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </Field>
                          <Field label="해결책 시도와 결과 메모">
                            <textarea
                              value={item.memo}
                              onChange={(e) =>
                                editItem(item.id, { memo: e.target.value })
                              }
                            />
                          </Field>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setSelected(p.id);
                              setSolution({
                                ...base(),
                                problemId: p.id,
                                content: "",
                                source: "",
                                effect: "unknown",
                              });
                              setMode("문제점 관리");
                            }}
                          >
                            ＋ 이 문제의 해결책 만들기
                          </button>
                        </>
                      )}
                    </Card>
                  );
                })}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setProblem({
                    ...base(),
                    title: "",
                    category: "드라이버",
                    symptom: "",
                    status: "open",
                    openedAt: today(),
                    solvedAt: null,
                  });
                  setMode("문제점 관리");
                }}
              >
                ＋ 새 문제점 만들기
              </button>
              <div className="row">
                <button>골프 연습 저장</button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    if (confirm("저장하지 않고 나갈까요?")) {
                      setDraft(null);
                      setDraftItems([]);
                    }
                  }}
                >
                  취소
                </button>
              </div>
            </form>
          )}
          {!practices.length && !draft && (
            <Card>
              <Empty>
                오늘의 발견을 기록해 두면
                <br />
                다음 연습이 조금 더 선명해져요.
              </Empty>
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
                  {p.place} · {p.balls.reduce((sum, b) => sum + b.count, 0)}개
                </p>
                {p.memo && <p>{p.memo}</p>}
                {items
                  .filter((i) => i.practiceId === p.id)
                  .map((i) => (
                    <div className="timeline" key={i.id}>
                      <strong>
                        {problems.find((x) => x.id === i.problemId)?.title ??
                          "삭제된 문제점"}
                      </strong>
                      <p>
                        {solutions.find((s) => s.id === i.solutionId)
                          ?.content ?? "직접 시도"}{" "}
                        · {results[i.result]}
                        <br />
                        {i.memo}
                      </p>
                    </div>
                  ))}
                <button className="text-button" onClick={() => begin(p)}>
                  편집
                </button>
                <Delete onClick={() => void remove("golfPractices", p)} />
              </Card>
            ))}
        </>
      )}
      {mode === "문제점 관리" && (
        <>
          <div className="section-head">
            <h2>스윙의 작은 숙제</h2>
            <button
              className="text-button"
              onClick={() =>
                setProblem({
                  ...base(),
                  title: "",
                  category: "드라이버",
                  symptom: "",
                  status: "open",
                  openedAt: today(),
                  solvedAt: null,
                })
              }
            >
              ＋ 문제점 추가
            </button>
          </div>
          {problem && (
            <Card>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await save("golfProblems", {
                      ...problem,
                      title: problem.title.trim(),
                      solvedAt:
                        problem.status === "solved"
                          ? problem.solvedAt || today()
                          : null,
                    });
                    setSelected(problem.id);
                    setProblem(null);
                  } catch (err) {
                    setMessage(String(err));
                  }
                }}
              >
                <h3>문제점 관리</h3>
                <Field label="문제점 제목">
                  <input
                    required
                    maxLength={200}
                    value={problem.title}
                    onChange={(e) =>
                      setProblem({ ...problem, title: e.target.value })
                    }
                  />
                </Field>
                <Field label="분류">
                  <select
                    value={problem.category}
                    onChange={(e) =>
                      setProblem({ ...problem, category: e.target.value })
                    }
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="증상 설명">
                  <textarea
                    value={problem.symptom}
                    onChange={(e) =>
                      setProblem({ ...problem, symptom: e.target.value })
                    }
                  />
                </Field>
                <Field label="문제점 상태">
                  <select
                    value={problem.status}
                    onChange={(e) =>
                      setProblem({
                        ...problem,
                        status: e.target.value as GolfProblem["status"],
                      })
                    }
                  >
                    {Object.entries(statuses).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="생긴 날">
                  <input
                    required
                    type="date"
                    value={problem.openedAt}
                    onChange={(e) =>
                      setProblem({ ...problem, openedAt: e.target.value })
                    }
                  />
                </Field>
                {problem.status === "solved" && (
                  <Field label="해결한 날">
                    <input
                      type="date"
                      min={problem.openedAt}
                      value={problem.solvedAt ?? today()}
                      onChange={(e) =>
                        setProblem({ ...problem, solvedAt: e.target.value })
                      }
                    />
                  </Field>
                )}
                <div className="row">
                  <button disabled={!problem.title.trim()}>문제점 저장</button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setProblem(null)}
                  >
                    취소
                  </button>
                </div>
              </form>
            </Card>
          )}
          {!problems.length && !problem && (
            <Card>
              <Empty>바꾸고 싶은 한 가지를 적어 보세요.</Empty>
            </Card>
          )}
          {problems.map((p) => (
            <Card key={p.id}>
              <div className="section-head">
                <h3>{p.title}</h3>
                <span className="pill">{statuses[p.status]}</span>
              </div>
              <p>
                {p.category} · {p.openedAt}
              </p>
              <button className="text-button" onClick={() => setSelected(p.id)}>
                증상·해결책·타임라인 →
              </button>
              <button
                className="text-button"
                onClick={() => setProblem({ ...p })}
              >
                편집
              </button>
              <Delete onClick={() => void remove("golfProblems", p)} />
            </Card>
          ))}
          {selectedProblem && (
            <Card>
              <h2>{selectedProblem.title}</h2>
              <p>{selectedProblem.symptom || "증상 설명 없음"}</p>
              <p className="muted">
                {statuses[selectedProblem.status]} · {selectedProblem.openedAt}
                {selectedProblem.solvedAt && ` → ${selectedProblem.solvedAt}`}
              </p>
              <div className="section-head">
                <h3>해결책 모음</h3>
                <button
                  className="text-button"
                  onClick={() =>
                    setSolution({
                      ...base(),
                      problemId: selected,
                      content: "",
                      source: "",
                      effect: "unknown",
                    })
                  }
                >
                  ＋ 해결책
                </button>
              </div>
              {solutions
                .filter((s) => s.problemId === selected)
                .map((s) => (
                  <div className="timeline" key={s.id}>
                    <strong>{s.content}</strong>
                    <p>
                      {effects[s.effect]}
                      {s.source && ` · ${s.source}`}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => setSolution({ ...s })}
                    >
                      편집
                    </button>
                    <Delete onClick={() => void remove("golfSolutions", s)} />
                  </div>
                ))}
              {solution && solution.problemId === selected && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await save("golfSolutions", {
                        ...solution,
                        content: solution.content.trim(),
                      });
                      setSolution(null);
                    } catch (err) {
                      setMessage(String(err));
                    }
                  }}
                >
                  <Field label="해결책 내용">
                    <textarea
                      required
                      value={solution.content}
                      onChange={(e) =>
                        setSolution({ ...solution, content: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="출처 (레슨·영상·스스로 등)">
                    <input
                      value={solution.source}
                      onChange={(e) =>
                        setSolution({ ...solution, source: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="해결책 효과">
                    <select
                      value={solution.effect}
                      onChange={(e) =>
                        setSolution({
                          ...solution,
                          effect: e.target.value as GolfSolution["effect"],
                        })
                      }
                    >
                      {Object.entries(effects).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <button disabled={!solution.content.trim()}>
                    해결책 저장
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setSolution(null)}
                  >
                    취소
                  </button>
                </form>
              )}
              <h3>연습 타임라인</h3>
              {items
                .filter(
                  (i) =>
                    i.problemId === selected &&
                    practices.some((p) => p.id === i.practiceId),
                )
                .sort((a, b) =>
                  (
                    practices.find((p) => p.id === b.practiceId)?.date ?? ""
                  ).localeCompare(
                    practices.find((p) => p.id === a.practiceId)?.date ?? "",
                  ),
                )
                .map((i) => {
                  const p = practices.find((p) => p.id === i.practiceId)!;
                  return (
                    <div className="timeline" key={i.id}>
                      <strong>
                        {p.date} · {results[i.result]}
                      </strong>
                      <p>
                        {solutions.find((s) => s.id === i.solutionId)
                          ?.content ?? "해결책 미선택"}
                        <br />
                        {i.memo || p.memo}
                      </p>
                    </div>
                  );
                })}
            </Card>
          )}
          {draft && (
            <button onClick={() => setMode("연습 기록")}>
              작성 중인 연습으로 돌아가기
            </button>
          )}
        </>
      )}
      {mode === "통계" && (
        <>
          <Card>
            <div className="split">
              <div>
                <p>진행 중인 문제</p>
                <strong className="metric">
                  {problems.filter((p) => p.status === "open").length}
                </strong>
              </div>
              <div>
                <p>해결된 문제</p>
                <strong className="metric">
                  {problems.filter((p) => p.status === "solved").length}
                </strong>
              </div>
            </div>
            <h3>분류별 진행 중인 문제</h3>
            <Chart
              data={categories.map((c) => [
                c,
                problems.filter((p) => p.category === c && p.status === "open")
                  .length,
              ])}
              label="분류별 진행 중 문제점"
            />
          </Card>
          <Card>
            <h3>주별 연습 시간 · 분</h3>
            <Chart
              data={Object.entries(weekly(practices, (p) => p.minutes, week))
                .sort(([a], [b]) => a.localeCompare(b))
                .slice(-8)}
              label="주별 골프 연습 시간"
            />
            <h3>월별 연습 시간 · 분</h3>
            <Chart
              data={Object.entries(months)
                .sort(([a], [b]) => a.localeCompare(b))
                .slice(-12)}
              label="월별 골프 연습 시간"
            />
          </Card>
        </>
      )}
    </>
  );
}
