import { useEffect, useState } from "react";
import {
  remove,
  today,
  type Exercise,
  type GymSet,
  type Session,
} from "./data";
import { Delete } from "./ui";
import { cardioTotalDescription } from "./cardio";
import {
  sessionExercises,
  setDescription,
  sortedSessions,
} from "./gym-history";

export default function GymHistory({
  sessions,
  sets,
  exercises,
  unit,
  edit,
  compact = false,
  reveal = "",
  focus = 0,
}: {
  sessions: Session[];
  sets: GymSet[];
  exercises: Exercise[];
  unit: string;
  edit: (s: Session) => void;
  compact?: boolean;
  reveal?: string;
  focus?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (focus) setExpanded(true);
  }, [focus]);
  const date = today();
  const rows = sortedSessions(sessions, date).filter(
    (s) => !compact || s.date === date,
  );
  if (!rows.length) return null;
  const content = rows.map((s) => {
    const ss = sets.filter((r) => r.sessionId === s.id);
    return (
      <details
        className="card gym-history"
        id={`session-${s.id}`}
        data-session-id={s.id}
        key={`${s.id}-${s.date}-${reveal === s.id}`}
        open={s.date === date || reveal === s.id}
      >
        <summary>
          {s.date}
          {s.date === date ? " · 오늘" : ""} ·{" "}
          {new Set(ss.map((r) => r.exerciseId)).size}종목
          <small>
            {" "}
            {s.startedAt
              ? new Date(s.startedAt).toLocaleTimeString("ko-KR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : ""}
          </small>
        </summary>
        <p>
          {Math.round(
            ss
              .filter((r) => r.done)
              .reduce((n, r) => n + r.weightKg * r.reps, 0) *
              (unit === "lb" ? 2.2046226218 : 1),
          ).toLocaleString()}{" "}
          {unit} · 총 볼륨
        </p>
        {sessionExercises(ss, exercises).map(([part, items]) => (
          <section className="history-part" key={part}>
            <h3>{part}</h3>
            {items.map(({ id, exercise, sets: entries }) => (
              <div key={id} className="history-exercise">
                <strong>
                  {exercise?.name || "종목 정보 없음"}
                  {exercise?.deletedAt ? " (삭제됨)" : ""}
                </strong>
                <ol>
                  {entries.map((r) => (
                    <li key={r.id}>
                      {setDescription(
                        r,
                        exercise?.kind ?? "strength",
                        unit === "lb" ? 2.2046226218 : 1,
                        unit,
                      )}
                    </li>
                  ))}
                </ol>
                {exercise?.kind === "cardio" &&
                  entries.length > 1 &&
                  cardioTotalDescription(entries) && (
                    <p>합계 {cardioTotalDescription(entries)}</p>
                  )}
              </div>
            ))}
          </section>
        ))}
        {s.memo && <p>{s.memo}</p>}
        <button type="button" className="text-button" onClick={() => edit(s)}>
          기록 편집 →
        </button>
        <Delete onClick={() => void remove("gymSessions", s)} />
      </details>
    );
  });
  return compact ? (
    <section className="today-history">
      <button
        type="button"
        className="today-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        오늘 헬스 {rows.length}건 · {expanded ? "접기" : "기록 펼치기"}
      </button>
      {expanded && content}
    </section>
  ) : (
    <section aria-label="저장한 헬스 기록">{content}</section>
  );
}
