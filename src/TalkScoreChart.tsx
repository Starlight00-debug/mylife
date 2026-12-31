import { useState } from "react";
import { remove, useRows } from "./data";
import {
  buildGrowthSegments,
  type TalkEvaluation,
  type TalkLang,
  type TalkMetrics,
  type TalkScore,
} from "./talk-score";
import { Card } from "./ui";

const SUBSCORE_LABELS = [
  ["sentence", "문장 만들기"],
  ["vocabulary", "어휘"],
  ["grammar", "문법 정확성"],
  ["flow", "대화 이어가기"],
] as const;

export function TalkScoreCard({
  lang,
  metrics,
  evaluation,
  model,
  ineligibleReason,
  scoreError,
  saveError,
  savingScore,
  retrying,
  onRetryScore,
  onRetrySave,
}: {
  lang: TalkLang;
  metrics: TalkMetrics;
  evaluation: TalkEvaluation | null;
  model: string;
  ineligibleReason: string | null;
  scoreError: string;
  saveError: string;
  savingScore: boolean;
  retrying: boolean;
  onRetryScore: () => void;
  onRetrySave: () => void;
}) {
  const unitLabel = metrics.lengthUnit === "words" ? "단어" : "글자";
  return (
    <Card className="talk-score-card">
      <h2>회화 평가</h2>
      <div className="talk-metrics-grid">
        <div>
          <span className="muted">내 말 횟수</span>
          <strong>{metrics.userTurns}회</strong>
        </div>
        <div>
          <span className="muted">말 평균 길이</span>
          <strong>
            {metrics.avgTurnLength} {unitLabel}
          </strong>
        </div>
        <div>
          <span className="muted">서로 다른 단어</span>
          <strong>{metrics.uniqueWords}개</strong>
        </div>
        <div>
          <span className="muted">반응 중앙값</span>
          <strong>
            {metrics.responseMedianSec !== null
              ? `약 ${metrics.responseMedianSec}초 (어림값)`
              : "측정 불가"}
          </strong>
        </div>
      </div>
      {(lang !== "en" || metrics.exampleTurns > 0) && (
        <p className="talk-example-ratio muted">
          예시 읽은 비율 {metrics.exampleRatio}% (스스로 말함{" "}
          {metrics.ownTurns}회 · 예시 {metrics.exampleTurns}회)
        </p>
      )}
      {ineligibleReason ? (
        <p role="status">{ineligibleReason}</p>
      ) : evaluation ? (
        <>
          <div className="talk-score-total">
            <strong>{evaluation.total}점</strong>
            <span className="muted">/ 100점</span>
          </div>
          <div className="talk-subscores">
            {SUBSCORE_LABELS.map(([key, label]) => (
              <div key={key} className="talk-subscore-row">
                <span>{label}</span>
                <strong>{evaluation.scores[key]} / 5</strong>
              </div>
            ))}
          </div>
          <p>
            <strong>잘한 점</strong> · {evaluation.strength}
          </p>
          <p>
            <strong>다음에 해 볼 것</strong> · {evaluation.nextFocus}
          </p>
          {model && <small className="muted">채점 모델 · {model}</small>}
          <p className="talk-score-note muted">
            자유 대화 점수는 주제에 따라 달라질 수 있어요.
          </p>
          {saveError && (
            <>
              <p role="alert">{saveError}</p>
              <button
                type="button"
                disabled={savingScore}
                onClick={onRetrySave}
              >
                {savingScore ? "저장 중..." : "점수 다시 저장"}
              </button>
            </>
          )}
        </>
      ) : scoreError ? (
        <>
          <p role="alert">{scoreError}</p>
          <button type="button" disabled={retrying} onClick={onRetryScore}>
            점수 다시 채점
          </button>
        </>
      ) : null}
    </Card>
  );
}

const LANG_TITLES: Record<TalkLang, string> = {
  ja: "일본어",
  zh: "중국어",
  en: "영어",
};

export function TalkGrowthCard({ lang }: { lang: TalkLang }) {
  const allRows = useRows("talkScores");
  const rows = allRows.filter((row) => row.lang === lang);
  const [deletingId, setDeletingId] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const segments = buildGrowthSegments(rows);
  const allPoints = segments.flatMap((seg) => seg.points);
  const latestSeg = segments.at(-1);
  const latestCount = latestSeg?.points.length ?? 0;
  const recentFive = latestSeg?.points.slice(-5) ?? [];
  const recentAvg =
    recentFive.length >= 5
      ? Math.round(
          (recentFive.reduce((sum, p) => sum + p.score, 0) /
            recentFive.length) *
            10,
        ) / 10
      : null;

  const width = 320;
  const height = 130;
  const padX = 24;
  const padY = 16;
  const count = allPoints.length;
  const xFor = (idx: number) =>
    count <= 1
      ? width / 2
      : padX + (idx / (count - 1)) * (width - padX * 2);
  const yFor = (score: number) =>
    height - padY - (Math.max(0, Math.min(100, score)) / 100) * (height - padY * 2);

  async function deleteRecord(row: TalkScore) {
    if (deletingId) return;
    setDeletingId(row.id);
    setDeleteError("");
    try {
      await remove("talkScores", row);
    } catch {
      setDeleteError("기록을 지우지 못했어요.");
    } finally {
      setDeletingId("");
    }
  }

  return (
    <Card className="talk-growth-card">
      <h2>{LANG_TITLES[lang]} 회화 성장</h2>
      {recentAvg !== null ? (
        <div className="talk-growth-headline">
          <span className="muted">최근 5회 평균</span>
          <strong>{recentAvg}점</strong>
        </div>
      ) : (
        <p className="muted">
          {latestCount === 0
            ? "자유 회화를 5번 마치면 최근 5회 평균 추세가 보여요."
            : `${5 - latestCount}번 더 대화하면 최근 5회 평균 추세가 보여요. (현재 ${latestCount}회)`}
        </p>
      )}
      {allPoints.length > 0 && (
        <svg
          className="talk-growth-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${LANG_TITLES[lang]} 회화 점수 추세 그래프`}
        >
          {[0, 50, 100].map((mark) => (
            <g key={mark}>
              <line
                x1={padX}
                x2={width - padX}
                y1={yFor(mark)}
                y2={yFor(mark)}
                stroke="var(--line)"
                strokeWidth="1"
              />
              <text
                x={2}
                y={yFor(mark) + 4}
                fontSize="10"
                fill="var(--muted)"
              >
                {mark}
              </text>
            </g>
          ))}
          {segments.map((seg, sIdx) => (
            <g
              key={`${seg.rubricVersion}-${sIdx}`}
              data-rubric-segment={seg.rubricVersion}
            >
              {seg.points.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="var(--green)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={seg.points
                    .map((p) => `${xFor(p.index)},${yFor(p.rollingAvg)}`)
                    .join(" ")}
                />
              )}
              {seg.points.map((p) => (
                <circle
                  key={p.id}
                  cx={xFor(p.index)}
                  cy={yFor(p.score)}
                  r="3.5"
                  fill="var(--ink)"
                  opacity="0.7"
                >
                  <title>
                    {p.date} · {p.score}점
                  </title>
                </circle>
              ))}
            </g>
          ))}
        </svg>
      )}
      <p className="talk-score-note muted">
        자유 대화 점수는 주제에 따라 달라질 수 있어요.
      </p>
      {deleteError && <p role="alert">{deleteError}</p>}
      {rows.length > 0 && (
        <details>
          <summary>점수 기록 {rows.length}개</summary>
          {[...rows]
            .sort((a, b) =>
              a.date === b.date
                ? b.createdAt.localeCompare(a.createdAt)
                : b.date.localeCompare(a.date),
            )
            .map((row) => (
              <div className="talk-score-history-row" key={row.id}>
                <div>
                  <strong>{row.total}점</strong>{" "}
                  <span className="muted">
                    {row.date} · {row.metrics.userTurns}회
                    {row.exampleRatio > 0 ? ` · 예시 ${row.exampleRatio}%` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  className="text-button danger"
                  disabled={deletingId === row.id}
                  onClick={() => void deleteRecord(row)}
                >
                  삭제
                </button>
              </div>
            ))}
        </details>
      )}
    </Card>
  );
}
