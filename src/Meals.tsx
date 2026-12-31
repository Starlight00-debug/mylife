import MealPhoto, { Preview, SavedPhoto } from "./MealPhoto";
import { savePhotoMeal } from "./meal-photo";
import { useEffect, useState, useRef } from "react";
import NumberInput from "./NumberInput";
import { MealGoalFields } from "./MealGoalSettings";
import {
  base,
  localDate,
  remove,
  save,
  today,
  useRows,
  useSetting,
  type Meal,
  type MealItem,
  type MealType,
} from "./data";
import {
  MEAL_TYPES,
  dayMealTotals,
  emptyMealItem,
  formatNumber,
  groupMealsByType,
  localTime,
  mealTotals,
  mealTrend,
  msUntilNextMidnight,
  newMealDraftDefaults,
  nextCustomDate,
  parseMealGoal,
  recentMenuItems,
  resolveSelectedDate,
  roundKcal,
  roundMacro,
  shiftDate,
  todayCardioCalories,
  type GymSetWithCalories,
} from "./meals-logic";
import { Card, Delete, Empty, Field } from "./ui";
import "./meals.css";

interface DraftItem extends MealItem {
  key: string;
  isNew: boolean;
}

interface MealDraft {
  thumbnail?: Blob;
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  date: string;
  time: string;
  mealType: MealType;
  items: DraftItem[];
  memo: string;
  source: "photo" | "manual";
  photoId: string | null;
}

function makeDraftItem(item?: MealItem, isNew = true): DraftItem {
  return {
    ...(item ?? emptyMealItem()),
    key: crypto.randomUUID(),
    isNew,
  };
}

function createDraft(
  customDate: string | null,
  initialItem?: MealItem,
  now: Date = new Date(),
): MealDraft {
  const defaults = newMealDraftDefaults(customDate, now);
  return {
    ...base(),
    ...defaults,
    items: [makeDraftItem(initialItem, !initialItem)],
    memo: "",
    source: "manual",
    photoId: null,
  };
}

function editDraft(meal: Meal): MealDraft {
  return {
    ...meal,
    items:
      meal.items.length > 0
        ? meal.items.map((item) => makeDraftItem(item, false))
        : [makeDraftItem(undefined, true)],
  };
}

export default function Meals() {
  const meals = useRows("meals");
  const sessions = useRows("gymSessions");
  const sets = useRows("gymSets") as GymSetWithCalories[];
  const goalKcal = parseMealGoal(useSetting("mealGoalKcal", ""));
  const goalProtein = parseMealGoal(useSetting("mealGoalProtein", ""));

  const [view, setView] = useState<"오늘" | "추세">("오늘");
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [, setClockToday] = useState(() => today());
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failedPhotoId, setFailedPhotoId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const [trendMetric, setTrendMetric] = useState<"kcal" | "protein">("kcal");

  const currentToday = today();
  const selectedDate = resolveSelectedDate(customDate, currentToday);
  const totals = dayMealTotals(meals, selectedDate);
  const groups = groupMealsByType(meals, selectedDate);
  const recentMenus = recentMenuItems(meals, 12);
  const cardioKcal = todayCardioCalories(sessions, sets, selectedDate);
  const trend = mealTrend(meals, currentToday, trendDays);

  useEffect(() => {
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    const syncToday = () => {
      const live = today();
      setClockToday((prev) => (prev === live ? prev : live));
    };
    const scheduleMidnight = () => {
      midnightTimer = setTimeout(() => {
        syncToday();
        scheduleMidnight();
      }, msUntilNextMidnight());
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncToday();
    };
    scheduleMidnight();
    const interval = setInterval(syncToday, 60000);
    window.addEventListener("focus", syncToday);
    window.addEventListener("pageshow", syncToday);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (midnightTimer !== undefined) clearTimeout(midnightTimer);
      clearInterval(interval);
      window.removeEventListener("focus", syncToday);
      window.removeEventListener("pageshow", syncToday);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const selectDate = (next: string) => {
    const liveToday = today();
    setClockToday((prev) => (prev === liveToday ? prev : liveToday));
    setCustomDate(nextCustomDate(next, liveToday));
  };

  const openNewMeal = (initialItem?: MealItem) => {
    const now = new Date();
    const liveToday = localDate(now);
    setClockToday((prev) => (prev === liveToday ? prev : liveToday));
    setDraft(createDraft(customDate, initialItem, now));
    setMessage("");
  };

  const insertRecentItem = (item: MealItem) => {
    if (!draft) {
      openNewMeal(item);
      return;
    }
    setDraft((prev) => {
      if (!prev) return prev;
      const singleBlank =
        prev.items.length === 1 &&
        !prev.items[0].name.trim() &&
        !prev.items[0].amount.trim() &&
        prev.items[0].kcal === 0 &&
        prev.items[0].protein === 0;
      return {
        ...prev,
        items: singleBlank
          ? [makeDraftItem(item, false)]
          : [...prev.items, makeDraftItem(item, false)],
      };
    });
    setMessage(`"${item.name}" 항목을 넣었어요.`);
  };

  const updateItem = (key: string, patch: Partial<DraftItem>) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.key === key ? { ...item, ...patch } : item,
            ),
          }
        : prev,
    );
  };

  const removeItem = (key: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.items.filter((item) => item.key !== key);
      return {
        ...prev,
        items: next.length > 0 ? next : [makeDraftItem(undefined, true)],
      };
    });
  };

  const persistDraft = async (withoutPhoto = false) => {
    if (!draft || savingRef.current) return;
    const cleaned: MealItem[] = draft.items
      .map((item) => ({
        name: item.name.trim(),
        amount: item.amount.trim(),
        kcal: roundKcal(item.kcal),
        protein: roundMacro(item.protein),
        carbs: roundMacro(item.carbs ?? 0),
        fat: roundMacro(item.fat ?? 0),
        ...(item.confidence ? { confidence: item.confidence } : {}),
      }))
      .filter((item) => item.name.length > 0);
    if (cleaned.length === 0) {
      setMessage("음식 이름을 한 개 이상 입력해 주세요.");
      return;
    }
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)
      ? draft.time
      : localTime();
    savingRef.current = true;
    setSaving(true);
    setMessage("");
    try {
      const record: Meal = {
        id: draft.id,
        createdAt: draft.createdAt,
        updatedAt: draft.updatedAt,
        deletedAt: draft.deletedAt,
        date: draft.date,
        time,
        mealType: draft.mealType,
        items: cleaned,
        memo: draft.memo.trim(),
        source: draft.source,
        photoId: withoutPhoto ? null : draft.photoId,
      };
      if (draft.thumbnail && !withoutPhoto)
        await savePhotoMeal(record, draft.thumbnail);
      else await save("meals", record);
      setFailedPhotoId(null);
      selectDate(draft.date);
      setDraft(null);
      setMessage("식단을 기록했어요.");
    } catch {
      if (draft.thumbnail && !withoutPhoto) setFailedPhotoId(draft.id);
      else
        setMessage(
          "식단을 저장하지 못했어요. 기기 저장 공간을 확인하고 다시 시도해 주세요.",
        );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const draftTotals = draft ? mealTotals(draft.items) : null;
  const trendMax = Math.max(
    1,
    ...trend.points.map((p) => (trendMetric === "kcal" ? p.kcal : p.protein)),
  );
  const recordedPoints = trend.points.filter((p) => p.hasRecords).reverse();

  return (
    <>
      <p className="eyebrow">NOURISH YOUR DAY</p>
      <h1>
        오늘의 식탁<span className="accent">.</span>
      </h1>
      <p className="subtitle">
        부담 없이 남기는 하루의 한 끼 · 모든 수치는 어림값
      </p>
      <div className="segmented" role="tablist" aria-label="식단 보기 전환">
        {(["오늘", "추세"] as const).map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={view === tab}
            className={view === tab ? "active" : ""}
            key={tab}
            onClick={() => setView(tab)}
          >
            {tab === "오늘" ? "오늘 식단" : "7일 · 30일 추세"}
          </button>
        ))}
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {view === "오늘" ? (
        <>
          <div className="meals-date-bar">
            <button
              type="button"
              aria-label="이전 날짜"
              onClick={() =>
                selectDate(
                  shiftDate(resolveSelectedDate(customDate, today()), -1),
                )
              }
            >
              ◀
            </button>
            <input
              aria-label="식단 조회 날짜"
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) selectDate(e.target.value);
              }}
            />
            <button
              type="button"
              aria-label="다음 날짜"
              onClick={() =>
                selectDate(
                  shiftDate(resolveSelectedDate(customDate, today()), 1),
                )
              }
            >
              ▶
            </button>
            {selectedDate !== currentToday && (
              <button type="button" onClick={() => selectDate(today())}>
                오늘
              </button>
            )}
          </div>

          <Card>
            <div className="meals-summary-head">
              <h2>
                {selectedDate === currentToday
                  ? "오늘 먹은 양"
                  : `${selectedDate} 먹은 양`}
              </h2>
              <span className="meals-approx-tag">어림값</span>
            </div>
            <div className="meals-summary-grid">
              <div className="meals-stat-box">
                <span className="meals-stat-label">먹은 칼로리</span>
                <div className="meals-stat-value">
                  <strong>{formatNumber(totals.kcal)}</strong>
                  <small>kcal (어림값)</small>
                </div>
                {goalKcal !== null && (
                  <span className="meals-goal-line">
                    목표 {formatNumber(goalKcal)} kcal
                  </span>
                )}
              </div>
              <div className="meals-stat-box">
                <span className="meals-stat-label">단백질</span>
                <div className="meals-stat-value">
                  <strong>{formatNumber(totals.protein)}</strong>
                  <small>g (어림값)</small>
                </div>
                {goalProtein !== null && (
                  <span className="meals-goal-line">
                    목표 {formatNumber(goalProtein)} g
                  </span>
                )}
              </div>
            </div>
            {(totals.carbs > 0 || totals.fat > 0) && (
              <p className="meals-macro-sub">
                탄수화물 {formatNumber(totals.carbs)}g · 지방{" "}
                {formatNumber(totals.fat)}g (어림값)
              </p>
            )}
            {cardioKcal !== null && (
              <div
                className="meals-cardio-box"
                aria-label="완료한 유산소 칼로리"
              >
                <span>그날 완료한 유산소</span>
                <strong>{formatNumber(cardioKcal)} kcal</strong>
              </div>
            )}
          </Card>

          {!draft && (
            <div className="section-head">
              <h2>끼니별 기록</h2>
              <button type="button" onClick={() => openNewMeal()}>
                ＋ 직접 입력
              </button>
            </div>
          )}

          {!draft && (
            <Card>
              <MealPhoto
                review={(items, memo, thumbnail) => {
                  const next = createDraft(customDate);
                  setDraft({
                    ...next,
                    thumbnail,
                    memo,
                    source: items.length ? "photo" : "manual",
                    items: items.length
                      ? items.map((item) => makeDraftItem(item, false))
                      : next.items,
                  });
                  setMessage("");
                }}
              />
            </Card>
          )}
          {!draft && recentMenus.length > 0 && (
            <Card>
              <h3>최근 메뉴 다시 넣기</h3>
              <p className="muted">
                누르면 새 식단 입력에 바로 담겨요 (어림값)
              </p>
              <div className="meals-recent-list">
                {recentMenus.map((item) => (
                  <button
                    type="button"
                    className="meals-recent-chip"
                    key={`${item.name}::${item.amount}`}
                    onClick={() => insertRecentItem(item)}
                  >
                    ＋ {item.name}
                    {item.amount ? ` ${item.amount}` : ""}
                    <small>
                      {formatNumber(item.kcal)} kcal · 단{" "}
                      {formatNumber(item.protein)}g
                    </small>
                  </button>
                ))}
              </div>
            </Card>
          )}

          {draft && (
            <Card>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void persistDraft();
                }}
              >
                <div className="meals-summary-head">
                  <h2>
                    {draft.source === "photo"
                      ? "식단 분석 확인"
                      : "식단 직접 입력"}
                  </h2>
                  <span className="meals-approx-tag">저장 전 미기록</span>
                </div>
                {draft.thumbnail && <Preview blob={draft.thumbnail} />}
                <div className="split">
                  <Field label="식단 날짜">
                    <input
                      required
                      type="date"
                      value={draft.date}
                      onChange={(e) =>
                        setDraft({ ...draft, date: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="먹은 시각">
                    <input
                      required
                      type="time"
                      value={draft.time}
                      onChange={(e) =>
                        setDraft({ ...draft, time: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <p className="muted">
                  끼니 (시간에 맞춰 자동 선택 · 변경 가능)
                </p>
                <div
                  className="meals-type-grid"
                  role="group"
                  aria-label="끼니 선택"
                >
                  {MEAL_TYPES.map((type) => (
                    <button
                      type="button"
                      key={type}
                      aria-pressed={draft.mealType === type}
                      onClick={() => setDraft({ ...draft, mealType: type })}
                    >
                      {type}
                    </button>
                  ))}
                </div>

                {recentMenus.length > 0 && (
                  <details>
                    <summary>
                      최근 메뉴 다시 넣기 ({recentMenus.length})
                    </summary>
                    <div className="meals-recent-list">
                      {recentMenus.map((item) => (
                        <button
                          type="button"
                          className="meals-recent-chip"
                          key={`draft-${item.name}::${item.amount}`}
                          onClick={() => insertRecentItem(item)}
                        >
                          ＋ {item.name}
                          {item.amount ? ` ${item.amount}` : ""}
                          <small>{formatNumber(item.kcal)} kcal</small>
                        </button>
                      ))}
                    </div>
                  </details>
                )}

                <h3>음식 항목</h3>
                <p className="muted">
                  칼로리와 영양소는 어림값으로 가볍게 적어 주세요.
                </p>
                {draft.items.map((item, idx) => (
                  <div className="meal-item-editor" key={item.key}>
                    <div className="meal-item-head">
                      <strong>음식 {idx + 1}</strong>
                      <button
                        type="button"
                        className="text-button danger"
                        aria-label={`음식 ${idx + 1} 삭제`}
                        onClick={() => removeItem(item.key)}
                      >
                        항목 삭제
                      </button>
                    </div>
                    {item.confidence && (
                      <small>확신 정도 · {item.confidence}</small>
                    )}
                    <Field label={`음식 ${idx + 1} 이름`}>
                      <input
                        placeholder="예: 현미밥, 닭가슴살 샐러드"
                        maxLength={120}
                        value={item.name}
                        onChange={(e) =>
                          updateItem(item.key, { name: e.target.value })
                        }
                      />
                    </Field>
                    <Field label={`음식 ${idx + 1} 양 (선택)`}>
                      <input
                        placeholder="예: 1공기, 150g"
                        maxLength={80}
                        value={item.amount}
                        onChange={(e) =>
                          updateItem(item.key, { amount: e.target.value })
                        }
                      />
                    </Field>
                    <div className="split">
                      <Field label={`음식 ${idx + 1} 칼로리 (kcal, 어림값)`}>
                        <NumberInput
                          emptyZero={item.isNew}
                          min="0"
                          max="20000"
                          step="1"
                          value={item.kcal}
                          onChange={(e) =>
                            updateItem(item.key, {
                              kcal: Number(e.target.value) || 0,
                              isNew: false,
                            })
                          }
                        />
                      </Field>
                      <Field label={`음식 ${idx + 1} 단백질 (g, 어림값)`}>
                        <NumberInput
                          emptyZero={item.isNew}
                          min="0"
                          max="1000"
                          step="any"
                          value={item.protein}
                          onChange={(e) =>
                            updateItem(item.key, {
                              protein: Number(e.target.value) || 0,
                              isNew: false,
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="split">
                      <Field
                        label={`음식 ${idx + 1} 탄수화물 (g, 선택, 어림값)`}
                      >
                        <NumberInput
                          emptyZero={item.isNew}
                          min="0"
                          max="2000"
                          step="any"
                          value={item.carbs ?? 0}
                          onChange={(e) =>
                            updateItem(item.key, {
                              carbs: Number(e.target.value) || 0,
                              isNew: false,
                            })
                          }
                        />
                      </Field>
                      <Field label={`음식 ${idx + 1} 지방 (g, 선택, 어림값)`}>
                        <NumberInput
                          emptyZero={item.isNew}
                          min="0"
                          max="1000"
                          step="any"
                          value={item.fat ?? 0}
                          onChange={(e) =>
                            updateItem(item.key, {
                              fat: Number(e.target.value) || 0,
                              isNew: false,
                            })
                          }
                        />
                      </Field>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            items: [
                              ...prev.items,
                              makeDraftItem(undefined, true),
                            ],
                          }
                        : prev,
                    )
                  }
                >
                  ＋ 음식 항목 추가
                </button>

                {draftTotals && (
                  <div className="meal-draft-total">
                    이 끼니 합계 ·{" "}
                    <strong>{formatNumber(draftTotals.kcal)} kcal</strong> ·
                    단백질 <strong>{formatNumber(draftTotals.protein)}g</strong>{" "}
                    (어림값)
                  </div>
                )}

                <Field label="식단 메모 (선택)">
                  <textarea
                    placeholder="예: 밥 반 공기만 먹음"
                    value={draft.memo}
                    onChange={(e) =>
                      setDraft({ ...draft, memo: e.target.value })
                    }
                  />
                </Field>

                <div className="row">
                  {draft.thumbnail && failedPhotoId === draft.id && (
                    <>
                      <p role="alert">
                        사진을 저장하지 못했어요. 저장 공간을 확인하거나 사진
                        없이 식단만 저장해 주세요.
                      </p>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void persistDraft(true)}
                      >
                        사진 없이 저장
                      </button>
                    </>
                  )}
                  <button type="submit" disabled={saving}>
                    식단 저장
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={saving}
                    onClick={() => {
                      setDraft(null);
                      setFailedPhotoId(null);
                      setMessage("");
                    }}
                  >
                    취소
                  </button>
                </div>
              </form>
            </Card>
          )}

          {groups.length === 0 ? (
            <Card>
              <Empty>
                {selectedDate === currentToday
                  ? "아직 오늘 기록한 식단이 없어요."
                  : `${selectedDate}에 기록한 식단이 없어요.`}
                <br />
                직접 입력으로 가볍게 남겨 보세요.
              </Empty>
            </Card>
          ) : (
            groups.map((group) => (
              <section className="meal-group" key={group.mealType}>
                <div className="meal-group-head">
                  <h3>{group.mealType}</h3>
                  <small>
                    {formatNumber(group.totals.kcal)} kcal · 단백질{" "}
                    {formatNumber(group.totals.protein)}g (어림값)
                  </small>
                </div>
                {group.meals.map((meal) => {
                  const sub = mealTotals(meal.items);
                  return (
                    <Card key={meal.id}>
                      <div className="section-head">
                        <span className="pill">
                          {meal.mealType} · {meal.time}
                        </span>
                        <small className="muted">
                          {formatNumber(sub.kcal)} kcal · 단{" "}
                          {formatNumber(sub.protein)}g (어림값)
                        </small>
                      </div>
                      {meal.photoId && <SavedPhoto id={meal.photoId} />}
                      <ul className="meal-entry-list">
                        {meal.items.map((item, i) => (
                          <li
                            className="meal-entry-item"
                            key={`${meal.id}-${i}`}
                          >
                            <span className="meal-entry-name">
                              {item.name}
                              {item.amount && <small>{item.amount}</small>}
                            </span>
                            <span className="meal-entry-nums">
                              {formatNumber(item.kcal)} kcal · 단{" "}
                              {formatNumber(item.protein)}g
                            </span>
                          </li>
                        ))}
                      </ul>
                      {meal.memo && <p className="muted">{meal.memo}</p>}
                      <div className="row">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            setDraft(editDraft(meal));
                            setMessage("");
                          }}
                        >
                          수정
                        </button>
                        <Delete
                          onClick={() => {
                            void remove("meals", meal);
                            setMessage("식단 기록을 삭제했어요.");
                          }}
                        />
                      </div>
                    </Card>
                  );
                })}
              </section>
            ))
          )}

          <details className="card">
            <summary>식단 목표 설정 (선택)</summary>
            <MealGoalFields />
          </details>
        </>
      ) : (
        <>
          <Card>
            <div className="meals-summary-head">
              <h2>최근 {trendDays}일 추세</h2>
              <span className="meals-approx-tag">어림값</span>
            </div>
            <div className="segmented" role="group" aria-label="조회 기간">
              {([7, 30] as const).map((days) => (
                <button
                  type="button"
                  key={days}
                  className={trendDays === days ? "active" : ""}
                  onClick={() => setTrendDays(days)}
                >
                  최근 {days}일
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label="추세 지표">
              <button
                type="button"
                className={trendMetric === "kcal" ? "active" : ""}
                onClick={() => setTrendMetric("kcal")}
              >
                칼로리 (kcal)
              </button>
              <button
                type="button"
                className={trendMetric === "protein" ? "active" : ""}
                onClick={() => setTrendMetric("protein")}
              >
                단백질 (g)
              </button>
            </div>
            <div className="meal-trend-stats">
              <div className="meals-stat-box">
                <span className="meals-stat-label">일 평균 칼로리</span>
                <div className="meals-stat-value">
                  <strong>{formatNumber(trend.avgKcal)}</strong>
                  <small>kcal (어림값)</small>
                </div>
              </div>
              <div className="meals-stat-box">
                <span className="meals-stat-label">일 평균 단백질</span>
                <div className="meals-stat-value">
                  <strong>{formatNumber(trend.avgProtein)}</strong>
                  <small>g (어림값)</small>
                </div>
              </div>
            </div>
            <p className="muted">
              최근 {trendDays}일 중 {trend.recordedDays}일 기록 기준 평균
              (어림값)
            </p>
            {trend.recordedDays === 0 ? (
              <Empty>최근 {trendDays}일 동안 기록한 식단이 없어요.</Empty>
            ) : trendDays === 7 ? (
              <div
                className="chart"
                role="img"
                aria-label={`최근 7일 ${trendMetric === "kcal" ? "칼로리" : "단백질"} 추세 (어림값)`}
              >
                {trend.points.map((point) => {
                  const value =
                    trendMetric === "kcal" ? point.kcal : point.protein;
                  const width =
                    value > 0 ? Math.max((value / trendMax) * 100, 3) : 0;
                  return (
                    <div className="meal-trend-row" key={point.date}>
                      <span>{point.label}</span>
                      <div>
                        {width > 0 && <i style={{ width: `${width}%` }} />}
                      </div>
                      <b>
                        {point.hasRecords
                          ? `${formatNumber(value)} ${trendMetric === "kcal" ? "kcal" : "g"}`
                          : "—"}
                      </b>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <div
                  className="meal-bars-30"
                  role="img"
                  aria-label={`최근 30일 ${trendMetric === "kcal" ? "칼로리" : "단백질"} 추세 (어림값)`}
                >
                  {trend.points.map((point) => {
                    const value =
                      trendMetric === "kcal" ? point.kcal : point.protein;
                    const pct =
                      value > 0 ? Math.max((value / trendMax) * 100, 6) : 0;
                    return (
                      <span
                        key={point.date}
                        className={point.hasRecords ? "" : "empty-day"}
                        style={
                          point.hasRecords ? { height: `${pct}%` } : undefined
                        }
                        title={`${point.date}: ${formatNumber(point.kcal)} kcal, 단백질 ${formatNumber(point.protein)}g (어림값)`}
                      />
                    );
                  })}
                </div>
                <div className="meal-bars-axis">
                  <span>{trend.points[0]?.label}</span>
                  <span>{trend.points[14]?.label}</span>
                  <span>{trend.points[29]?.label}</span>
                </div>
                <h3>기록한 날 (어림값)</h3>
                <ul className="meal-entry-list">
                  {recordedPoints.map((point) => (
                    <li className="meal-entry-item" key={point.date}>
                      <span className="meal-entry-name">{point.date}</span>
                      <span className="meal-entry-nums">
                        {formatNumber(point.kcal)} kcal · 단{" "}
                        {formatNumber(point.protein)}g
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </>
      )}
    </>
  );
}
