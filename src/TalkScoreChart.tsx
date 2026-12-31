import { useState } from "react";
import { remove, useRows } from "./data";
import {
  addDaysToIsoDate,
  isDifferentLevelTestModel,
  LEVEL_TEST_FORM_LABELS,
  LEVEL_TEST_INTERVAL_DAYS,
} from "./level-test";
import {
  buildGrowthSegments,
  isFreeTalkScore,
  isLevelTestScore,
  resolveEnDifficulty,
  type EnTalkDifficulty,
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
  difficulty,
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
  difficulty?: EnTalkDifficulty;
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
      <h2>
        회화 평가
        {lang === "en" && difficulty
          ? ` (${difficulty === "low" ? "하 · 중학생 기준" : "상"})`
          : ""}
      </h2>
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
      {(lang !== "en" || difficulty === "low" || metrics.exampleTurns > 0) && (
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

export function TalkGrowthCard({
  lang,
  onStartLevelTest,
}: {
  lang: TalkLang;
  onStartLevelTest?: () => void;
}) {
  const allRows = useRows("talkScores");
  const levelTestRows = allRows.filter(
    (row) => row.lang === lang && isLevelTestScore(row),
  );
  const allFreeRows = allRows.filter(
    (row) => row.lang === lang && isFreeTalkScore(row),
  );
  const [enDiff, setEnDiff] = useState<EnTalkDifficulty>("high");
  const rows =
    lang === "en"
      ? allFreeRows.filter((row) => resolveEnDifficulty(row) === enDiff)
      : allFreeRows;
  const [deletingId, setDeletingId] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const levelOrdered = [...levelTestRows].sort((a, b) =>
    a.date === b.date
      ? a.createdAt.localeCompare(b.createdAt)
      : a.date.localeCompare(b.date),
  );
  const levelSegments = buildGrowthSegments(levelOrdered);
  const levelPoints = levelSegments.flatMap((seg) => seg.points);
  const levelRowById = new Map(levelOrdered.map((r) => [r.id, r]));
  const latestLevel = levelOrdered.at(-1);
  const prevLevel =
    levelOrdered.length >= 2 ? levelOrdered[levelOrdered.length - 2] : undefined;
  const levelDiff =
    latestLevel && prevLevel ? latestLevel.total - prevLevel.total : null;
  const nextRecommended = latestLevel
    ? addDaysToIsoDate(latestLevel.date, LEVEL_TEST_INTERVAL_DAYS)
    : null;
  const hasAnyDifferentModel = levelOrdered.some((r) =>
    isDifferentLevelTestModel(r),
  );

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
  const levelHeight = 152;
  const height = 130;
  const padX = 24;
  const padY = 16;
  const xForCount = (idx: number, totalCount: number) =>
    totalCount <= 1
      ? width / 2
      : padX + (idx / (totalCount - 1)) * (width - padX * 2);
  const yForHeight = (score: number, h: number) =>
    h - padY - (Math.max(0, Math.min(100, score)) / 100) * (h - padY * 2);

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
    <>
      <Card className="level-test-growth-card">
        <div className="level-test-growth-head">
          <h2>{LANG_TITLES[lang]} 레벨 테스트</h2>
          <span className="muted">2주 권장 · 약 3분</span>
        </div>
        {latestLevel ? (
          <>
            <div className="level-test-headline">
              <strong>{latestLevel.total}점</strong>
              {levelDiff !== null ? (
                <span className="level-test-diff-badge">
                  지난 시험 대비{" "}
                  {levelDiff > 0
                    ? `+${levelDiff}점`
                    : levelDiff < 0
                      ? `${levelDiff}점`
                      : "변화 없음"}
                </span>
              ) : (
                <span className="muted">첫 시험</span>
              )}
            </div>
            <p className="muted">
              전달력 {latestLevel.readingScore ?? 0}점 · 말하기{" "}
              {latestLevel.speakingScore ?? 0}점
              {latestLevel.testForm
                ? ` · ${LEVEL_TEST_FORM_LABELS[latestLevel.testForm]}`
                : ""}
            </p>
            {isDifferentLevelTestModel(latestLevel) && (
              <p className="level-test-model-badge">
                다른 모델 채점 · {latestLevel.scoringModel || latestLevel.model}
              </p>
            )}
            {nextRecommended && (
              <p className="level-test-next-date">
                다음 권장일 · <strong>{nextRecommended}</strong>
              </p>
            )}
          </>
        ) : (
          <p className="muted">
            2주마다 같은 난이도의 짧은 시험으로 {LANG_TITLES[lang]} 실력 변화를
            확인해요.
          </p>
        )}

        {levelPoints.length > 0 && (
          <>
            <svg
              className="talk-growth-svg"
              viewBox={`0 0 ${width} ${levelHeight}`}
              role="img"
              aria-label={`${LANG_TITLES[lang]} 레벨 테스트 성장 그래프`}
            >
              {[0, 50, 100].map((mark) => (
                <g key={mark}>
                  <line
                    x1={padX}
                    x2={width - padX}
                    y1={yForHeight(mark, levelHeight)}
                    y2={yForHeight(mark, levelHeight)}
                    stroke="var(--line)"
                    strokeWidth="1"
                  />
                  <text
                    x={2}
                    y={yForHeight(mark, levelHeight) + 4}
                    fontSize="10"
                    fill="var(--muted)"
                  >
                    {mark}
                  </text>
                </g>
              ))}
              {levelSegments.map((seg, sIdx) => (
                <g
                  key={`lt-${seg.rubricVersion}-${sIdx}`}
                  data-level-rubric-segment={seg.rubricVersion}
                >
                  {seg.points.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke="var(--green)"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={seg.points
                        .map(
                          (p) =>
                            `${xForCount(p.index, levelPoints.length)},${yForHeight(p.score, levelHeight)}`,
                        )
                        .join(" ")}
                    />
                  )}
                  {seg.points.map((p) => {
                    const row = levelRowById.get(p.id);
                    const diffModel = row
                      ? isDifferentLevelTestModel(row)
                      : false;
                    const cx = xForCount(p.index, levelPoints.length);
                    const cy = yForHeight(p.score, levelHeight);
                    const label = diffModel
                      ? `${p.date} · ${p.score}점 (다른 모델: ${row?.scoringModel || row?.model})`
                      : `${p.date} · ${p.score}점`;
                    return diffModel ? (
                      <polygon
                        key={p.id}
                        data-different-model="true"
                        points={`${cx},${cy - 6} ${cx + 6},${cy} ${cx},${cy + 6} ${cx - 6},${cy}`}
                        fill="var(--card)"
                        stroke="var(--accent)"
                        strokeWidth="2.4"
                      >
                        <title>{label}</title>
                      </polygon>
                    ) : (
                      <circle
                        key={p.id}
                        cx={cx}
                        cy={cy}
                        r="5"
                        fill="var(--green)"
                      >
                        <title>{label}</title>
                      </circle>
                    );
                  })}
                </g>
              ))}
            </svg>
            {hasAnyDifferentModel && (
              <p className="talk-score-note muted">
                ◇ 표시는 기본 모델 대신 다른 모델이 채점한 회차예요.
              </p>
            )}
          </>
        )}

        <p className="talk-score-note muted">
          더 일찍 볼 수는 있지만 점수 차이가 작으면 우연일 수 있어요.
        </p>

        {onStartLevelTest && (
          <button type="button" onClick={onStartLevelTest}>
            레벨 테스트 시작
          </button>
        )}

        {levelTestRows.length > 0 && (
          <details>
            <summary>시험 기록 {levelTestRows.length}개</summary>
            {[...levelTestRows]
              .sort((a, b) =>
                a.date === b.date
                  ? b.createdAt.localeCompare(a.createdAt)
                  : b.date.localeCompare(a.date),
              )
              .map((row) => (
                <div className="level-test-history-row" key={row.id}>
                  <div>
                    <strong>{row.total}점</strong>{" "}
                    <span className="muted">
                      {row.date}
                      {row.testForm
                        ? ` · ${LEVEL_TEST_FORM_LABELS[row.testForm]}`
                        : ""}
                      {` · 전달력 ${row.readingScore ?? 0} · 말하기 ${row.speakingScore ?? 0}`}
                      {isDifferentLevelTestModel(row)
                        ? ` · 다른 모델(${row.scoringModel || row.model})`
                        : ""}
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

      <Card className="talk-growth-card">
        <h2>{LANG_TITLES[lang]} 회화 성장 (자유 대화)</h2>
        {lang === "en" && (
          <div
            className="segmented"
            role="group"
            aria-label="영어 자유 대화 난이도별 성장"
          >
            {(
              [
                ["high", "상"],
                ["low", "하"],
              ] as const
            ).map(([level, label]) => (
              <button
                key={level}
                type="button"
                aria-pressed={enDiff === level}
                className={enDiff === level ? "active" : ""}
                onClick={() => setEnDiff(level)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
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
                  y1={yForHeight(mark, height)}
                  y2={yForHeight(mark, height)}
                  stroke="var(--line)"
                  strokeWidth="1"
                />
                <text
                  x={2}
                  y={yForHeight(mark, height) + 4}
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
                      .map(
                        (p) =>
                          `${xForCount(p.index, allPoints.length)},${yForHeight(p.rollingAvg, height)}`,
                      )
                      .join(" ")}
                  />
                )}
                {seg.points.map((p) => (
                  <circle
                    key={p.id}
                    cx={xForCount(p.index, allPoints.length)}
                    cy={yForHeight(p.score, height)}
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
                      {row.exampleRatio > 0
                        ? ` · 예시 ${row.exampleRatio}%`
                        : ""}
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
    </>
  );
}
