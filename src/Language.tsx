import LiveTalk from "./LiveTalk";
import { useEffect, useState } from "react";
import { setSetting, today, useRows, useSetting } from "./data";
import { Card, Field } from "./ui";
import { JA_PHRASE_CATEGORIES, JA_PHRASES } from "./lang-data/ja-phrases";
import { EN_TOPICS } from "./lang-data/en-topics";
import {
  decks,
  grade,
  progress,
  reviewQueue,
  substitute,
  type StudyItem,
} from "./language-cards";
import type { JaPhrase } from "./lang-data/types";
import { Listen, Translation } from "./LanguageListen";
import {
  PendingRecordings,
  PracticeHistory,
  RepeatPanel,
  SpeakingPanel,
  TalkPanel,
  usePendingCount,
} from "./LanguageSpeaking";
import "./Language.css";

export function ReviewLink({ open }: { open: () => void }) {
  const count = reviewQueue(useRows("langCards"), today()).length;
  return (
    <button className="problem-link" onClick={open}>
      오늘 복습할 카드 <strong>{count}장</strong>
      <span>언어 →</span>
    </button>
  );
}

const answers = [
  ...new Set(JA_PHRASES.flatMap((p) => p.replies.map((r) => r.meaning))),
];
function Quiz({ phrase, hide }: { phrase: JaPhrase; hide: boolean }) {
  const [index, next] = useState(0);
  const reply = phrase.replies[index];
  const [choice, choose] = useState("");
  const [offset] = useState(() => Math.floor(Math.random() * 3));
  const choices = answers.filter(
    (a) => a !== reply.meaning && a !== phrase.replies[0].meaning,
  );
  const start = answers.indexOf(reply.meaning);
  const options = [
    choices[(start + 7) % choices.length],
    choices[(start + 18) % choices.length],
  ];
  options.splice((offset + index) % 3, 0, reply.meaning);
  return (
    <Card>
      <h2>들리는 대답 맞히기</h2>
      <p>내 말 · {phrase.meaning}</p>
      <Listen key={reply.id} text={reply.text} />
      <p>대답을 듣고 뜻을 골라 보세요.</p>
      {options.map((o) => (
        <button
          className="answer quiet"
          key={o}
          disabled={!!choice}
          onClick={() => choose(o)}
        >
          {choice && o === reply.meaning ? "✓ " : choice === o ? "× " : ""}
          {o}
        </button>
      ))}
      {choice && (
        <div role="status">
          <h2>
            {choice === reply.meaning ? "정답이에요!" : "다시 들어 볼까요?"}
          </h2>
          <Translation entry={reply} hide={hide} />
        </div>
      )}
      {phrase.replies.length > 1 && (
        <button
          className="text-button"
          onClick={() => {
            next(1 - index);
            choose("");
          }}
        >
          다른 대답 →
        </button>
      )}
    </Card>
  );
}

function Phrase({
  phrase,
  hide,
  repeat,
  onRecord,
}: {
  phrase: JaPhrase;
  hide: boolean;
  repeat: boolean;
  onRecord: () => void;
}) {
  const [values, select] = useState<Record<string, string>>({});
  const entry = substitute(phrase, values);
  return (
    <>
      <Card>
        {phrase.slots?.map((slot) => (
          <Field key={slot.key} label={slot.label}>
            <select
              value={values[slot.key] ?? slot.defaultValue}
              onChange={(e) =>
                select({ ...values, [slot.key]: e.target.value })
              }
            >
              {slot.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.meaning} · {o.text}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <Translation entry={entry} hide={hide} />
        <Listen key={entry.text} text={entry.text} />
      </Card>
      {repeat && (
        <RepeatPanel
          key={entry.text}
          entry={entry}
          hide={hide}
          onRecord={onRecord}
        />
      )}
    </>
  );
}

function Travel({
  hide,
  mode,
  onRecord,
}: {
  hide: boolean;
  mode: string;
  onRecord: () => void;
}) {
  const [category, setCategory] = useState("airport");
  const [index, setIndex] = useState(0);
  const list = JA_PHRASES.filter((p) => p.category === category);
  const phrase = list[index];
  return (
    <>
      <Field label="여행 상황">
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setIndex(0);
          }}
        >
          {JA_PHRASE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <details key={category}>
        <summary>
          문장 목록 · {index + 1} / {list.length}
        </summary>
        {list.map((p, i) => (
          <button
            key={p.id}
            className="answer quiet"
            aria-pressed={index === i}
            onClick={(e) => {
              setIndex(i);
              const menu = e.currentTarget.closest("details");
              if (menu) {
                menu.open = false;
                menu.querySelector("summary")?.focus();
              }
            }}
          >
            {p.meaning}
          </button>
        ))}
      </details>
      {mode === "대답 맞히기" ? (
        <Quiz key={phrase.id} phrase={phrase} hide={hide} />
      ) : (
        <Phrase
          key={phrase.id}
          phrase={phrase}
          hide={hide}
          repeat={mode === "따라 말하기"}
          onRecord={onRecord}
        />
      )}
      <div className="lang-pager">
        <button
          className="quiet"
          onClick={() => setIndex((index + list.length - 1) % list.length)}
        >
          ← 이전
        </button>
        <span>
          {index + 1} / {list.length}
        </span>
        <button onClick={() => setIndex((index + 1) % list.length)}>
          다음 →
        </button>
      </div>
    </>
  );
}

function Flashcard({
  item,
  hide,
  shown,
  reveal,
}: {
  item: StudyItem;
  hide: boolean;
  shown: boolean;
  reveal: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function mark(known: boolean) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await grade(item, known);
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return (
    <Card className="flashcard">
      <strong lang={item.lang}>{item.text}</strong>
      {shown ? (
        <>
          <p>{item.reading}</p>
          {!hide && <p className="pronunciation">{item.koreanReading}</p>}
          <p>{item.meaning}</p>
          <Listen text={item.text} lang={item.lang} />
          <div className="split">
            <button
              className="quiet"
              disabled={busy}
              onClick={() => mark(false)}
            >
              모르겠음
            </button>
            <button disabled={busy} onClick={() => mark(true)}>
              알았음
            </button>
          </div>
        </>
      ) : (
        <button onClick={reveal}>정답 보기</button>
      )}
      {error && <p role="alert">저장하지 못했어요. 다시 시도해 주세요.</p>}
    </Card>
  );
}
function Cards({ hide }: { hide: boolean }) {
  const rows = useRows("langCards");
  const day = today();
  const due = reviewQueue(rows, day);
  const { learned, remaining, unlocked } = progress(rows, day);
  const [deck, change] = useState<keyof typeof decks>("히라가나");
  const [extension, extend] = useState<{ day: string; limit: number }>();
  const limit = extension?.day === day ? extension.limit : 5;
  const [revealed, reveal] = useState<string>();
  const available = remaining(deck);
  // Keep the open card ahead of reviews that became due at midnight.
  const pending = available[0]?.itemKey === revealed ? available[0] : undefined;
  const review = pending ? undefined : due[0];
  const item =
    pending ?? review ?? (learned < limit ? available[0] : undefined);
  // A grade just before midnight can make this same card due again immediately.
  const cardKey = review
    ? JSON.stringify([review.itemKey, review.updatedAt])
    : item?.itemKey;
  // Saving finishes before useRows delivers the new queue. Keep the graded
  // card locked until it actually leaves the screen, including the last card.
  useEffect(() => {
    // A fast tap may already have revealed the incoming card.
    reveal((key) => (key === cardKey ? key : undefined));
  }, [cardKey]);
  return (
    <>
      <h2>하루 5분 · 오늘의 카드</h2>
      <p>
        남은 복습 {due.length}장 · 새로 배운 카드 {learned}장
      </p>
      {!due.length && (
        <>
          <Field label="새 카드 묶음">
            <select
              value={deck}
              onChange={(e) => {
                reveal(undefined);
                change(e.target.value as keyof typeof decks);
              }}
            >
              {(Object.keys(decks) as (keyof typeof decks)[]).map((d) => (
                <option
                  key={d}
                  value={d}
                  disabled={d === "가타카나" && !unlocked}
                >
                  {d} · {decks[d].length - remaining(d).length}/
                  {decks[d].length}
                </option>
              ))}
            </select>
          </Field>
          {!unlocked && <p>히라가나 46자를 마치면 가타카나가 열려요.</p>}
        </>
      )}
      {item ? (
        <Flashcard
          key={cardKey}
          item={item}
          hide={hide}
          shown={revealed === cardKey}
          reveal={() => reveal(cardKey)}
        />
      ) : (
        <Card>
          {available.length ? (
            <>
              <h2>오늘의 목표를 채웠어요!</h2>
              <button onClick={() => extend({ day, limit: learned + 5 })}>
                5장 더 배우기
              </button>
            </>
          ) : (
            <p>이 묶음의 새 카드를 모두 배웠어요.</p>
          )}
        </Card>
      )}
      <p>
        맞히면 1 · 3 · 7 · 14 · 30일 뒤에 복습해요. 모르겠음은 다음 날 다시
        나와요.
      </p>
    </>
  );
}

function EnglishCards() {
  const rows = useRows("langCards").filter((r) => r.lang === "en");
  const due = reviewQueue(rows, today());
  const [revealed, reveal] = useState<string>();
  const card = due[0];
  const cardKey = card && JSON.stringify([card.itemKey, card.updatedAt]);
  return (
    <>
      <h2>저장한 표현</h2>
      <p>
        남은 복습 {due.length}장 · 저장한 표현 {rows.length}장
      </p>
      {card ? (
        <Flashcard
          key={cardKey}
          item={card}
          hide
          shown={revealed === cardKey}
          reveal={() => reveal(cardKey)}
        />
      ) : (
        <Card>
          <p>
            {rows.length
              ? "오늘 복습할 표현을 모두 봤어요."
              : "말하기 결과에서 마음에 드는 표현을 저장하면 여기서 복습해요."}
          </p>
        </Card>
      )}
      <p>일본어 카드와 똑같이 1 · 3 · 7 · 14 · 30일 간격으로 복습해요.</p>
    </>
  );
}

function English({ onRecord }: { onRecord: () => void }) {
  const [mode, setMode] = useState("주제");
  const [offset, next] = useState(0);
  const topic =
    EN_TOPICS[(Date.parse(today()) / 86400000 + offset) % EN_TOPICS.length];
  return (
    <>
      <Modes
        modes={["주제", "말하기", "이어 말하기", "카드"]}
        mode={mode}
        setMode={setMode}
      />
      {mode === "카드" ? (
        <EnglishCards />
      ) : (
        <>
          <h2>오늘의 주제</h2>
          <Card key={topic.id}>
            <h2 lang="en">{topic.titleEn}</h2>
            <p>{topic.titleKo}</p>
            <strong lang="en">{topic.promptEn}</strong>
            <p>{topic.promptKo}</p>
            <Listen text={topic.promptEn} lang="en" />
            <details>
              <summary>시작 문장 힌트 2개</summary>
              {topic.starters.map((s) => (
                <div key={s.en}>
                  <strong lang="en">{s.en}</strong>
                  <p>{s.ko}</p>
                  <Listen lang="en" text={s.en} />
                </div>
              ))}
            </details>
          </Card>
          <button className="quiet" onClick={() => next(offset + 1)}>
            다른 주제 →
          </button>
          {mode === "말하기" && (
            <>
              <SpeakingPanel
                key={topic.id}
                topic={topic.titleKo}
                prompt={topic.promptEn}
                onRecord={onRecord}
              />
              <PracticeHistory mode="speaking" />
            </>
          )}
          {mode === "이어 말하기" && (
            <>
              <TalkPanel
                mode="conversation"
                topic={topic.titleKo}
                prompt={topic.promptEn}
                hide
                onRecord={onRecord}
              />
              <PracticeHistory mode="conversation" />
            </>
          )}
        </>
      )}
    </>
  );
}

function RolePlay({ hide, onRecord }: { hide: boolean; onRecord: () => void }) {
  const [scene, setScene] = useState("restaurant");
  const { label, description } = JA_PHRASE_CATEGORIES.find(
    (c) => c.id === scene,
  )!;
  return (
    <>
      <Field label="상황극 장소">
        <select value={scene} onChange={(e) => setScene(e.target.value)}>
          {JA_PHRASE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <TalkPanel
        mode="roleplay"
        topic={label}
        prompt={description}
        hide={hide}
        onRecord={onRecord}
      />
      <PracticeHistory mode="roleplay" hide={hide} />
    </>
  );
}

function Modes({
  modes,
  mode,
  setMode,
}: {
  modes: string[];
  mode: string;
  setMode: (mode: string) => void;
}) {
  return (
    <div className="segmented modes">
      {modes.map((m) => (
        <button
          key={m}
          aria-pressed={mode === m}
          className={mode === m ? "active" : ""}
          onClick={() => setMode(m)}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

export default function Language({
  review,
  onRecord,
}: {
  review: boolean;
  onRecord: () => void;
}) {
  const pending = usePendingCount();
  const [showPending, setShowPending] = useState(false);
  const [showLive, setShowLive] = useState(false);
  const saved = useSetting("language", "ja");
  const [selected, select] = useState(review ? "ja" : undefined);
  const lang = selected ?? saved;
  const savedHide = useSetting("hideKoreanReading") === "yes";
  const [hidden, setHidden] = useState<boolean>();
  const hide = hidden ?? savedHide;
  const [failed, setFailed] = useState(false);
  function remember(key: string, value: string) {
    void setSetting(key, value).catch(() => setFailed(true));
  }
  const [mode, setMode] = useState(review ? "카드" : "여행 문장");
  if (showLive)
    return (
      <div className="language">
        <LiveTalk
          initial={lang === "en" ? "en" : "ja"}
          back={() => setShowLive(false)}
        />
      </div>
    );
  return (
    <div className="language">
      <p className="eyebrow">DAILY LANGUAGE</p>
      <h1>
        언어<span className="accent">.</span>
      </h1>
      <div className="segmented">
        {["ja", "en"].map((l) => (
          <button
            key={l}
            aria-pressed={lang === l}
            className={lang === l ? "active" : ""}
            onClick={() => {
              select(l);
              remember("language", l);
            }}
          >
            {l === "ja" ? "일본어" : "영어"}
          </button>
        ))}
      </div>
      <button
        className="answer quiet"
        type="button"
        onClick={() => setShowLive(true)}
      >
        실시간 회화 시험
      </button>
      {failed && <p role="alert">언어 설정을 저장하지 못했어요.</p>}
      {(pending > 0 || showPending) && (
        <button
          className="answer quiet"
          onClick={() => setShowPending(!showPending)}
        >
          {showPending
            ? "← 연습으로 돌아가기"
            : `아직 마치지 않은 녹음 ${pending}개 보기 →`}
        </button>
      )}
      {showPending ? (
        <PendingRecordings hide={hide} />
      ) : lang === "en" ? (
        <English onRecord={onRecord} />
      ) : (
        <>
          <Modes
            modes={[
              "여행 문장",
              "대답 맞히기",
              "카드",
              "따라 말하기",
              "상황극",
            ]}
            mode={mode}
            setMode={setMode}
          />
          <label className="row">
            <input
              type="checkbox"
              checked={hide}
              onChange={() => {
                setHidden(!hide);
                remember("hideKoreanReading", hide ? "no" : "yes");
              }}
            />
            한글 발음 가리기
          </label>
          {mode === "카드" ? (
            <Cards hide={hide} />
          ) : mode === "상황극" ? (
            <RolePlay hide={hide} onRecord={onRecord} />
          ) : (
            <Travel hide={hide} mode={mode} onRecord={onRecord} />
          )}
          {mode === "따라 말하기" && (
            <PracticeHistory mode="repeat" hide={hide} />
          )}
        </>
      )}
    </div>
  );
}
