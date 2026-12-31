import { JA_PHRASE_CATEGORIES, JA_PHRASES } from "./lang-data/ja-phrases";
import { ZH_PHRASE_CATEGORIES, ZH_PHRASES } from "./lang-data/zh-phrases";

export type LessonLanguage = "ja" | "zh";

export interface LessonPhrase {
  readonly id: string;
  readonly category: string;
  readonly text: string;
  readonly reading: string;
  readonly koreanReading: string;
  readonly meaning: string;
}

export interface LessonCategoryInfo {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

// The app owns the order. The teacher only ever knows the current step, so the
// sentence on screen and the one being taught cannot drift apart.
export type LessonResult = "good" | "again";
export type LessonStep =
  | { kind: "teach"; phrase: LessonPhrase }
  | { kind: "play"; phrases: readonly LessonPhrase[] };
export type Lesson = {
  lang: LessonLanguage;
  situation: string;
  steps: readonly LessonStep[];
  index: number;
  results: Readonly<Record<string, LessonResult>>;
};

const SCENE_SIZE = 3;

export function lessonCategories(
  lang: LessonLanguage,
): readonly LessonCategoryInfo[] {
  return lang === "zh" ? ZH_PHRASE_CATEGORIES : JA_PHRASE_CATEGORIES;
}

function phrasesFor(lang: LessonLanguage): readonly LessonPhrase[] {
  return lang === "zh" ? ZH_PHRASES : JA_PHRASES;
}

export function startLesson(
  category: string,
  lang: LessonLanguage = "ja",
): Lesson {
  const phrases = phrasesFor(lang).filter((item) => item.category === category);
  const steps: LessonStep[] = [];
  for (let i = 0; i < phrases.length; i += SCENE_SIZE) {
    const scene = phrases.slice(i, i + SCENE_SIZE);
    steps.push(...scene.map((phrase) => ({ kind: "teach" as const, phrase })), {
      kind: "play",
      phrases: scene,
    });
  }
  return {
    lang,
    situation:
      lessonCategories(lang).find((item) => item.id === category)?.label ?? "",
    steps,
    index: 0,
    results: {},
  };
}

export function lessonStep(lesson: Lesson): LessonStep | undefined {
  return lesson.steps[lesson.index];
}

export function advanceLesson(lesson: Lesson, result: LessonResult): Lesson {
  const step = lessonStep(lesson);
  if (!step) return lesson;
  return {
    ...lesson,
    index: lesson.index + 1,
    results:
      step.kind === "teach"
        ? { ...lesson.results, [step.phrase.id]: result }
        : lesson.results,
  };
}

/** Every sentence the learner met; one cut off midway needs more practice. */
export function lessonSummary(lesson: Lesson) {
  return lesson.steps.slice(0, lesson.index + 1).flatMap((step) =>
    step.kind === "teach"
      ? [
          {
            phrase: step.phrase,
            again: lesson.results[step.phrase.id] !== "good",
          },
        ]
      : [],
  );
}

const line = (lang: LessonLanguage, item: LessonPhrase) =>
  lang === "zh"
    ? `중국어 「${item.text}」 (병음 ${item.reading}, 발음 ${item.koreanReading}) / 뜻 "${item.meaning}"`
    : `일본어 「${item.text}」 (읽기 ${item.reading}) / 뜻 "${item.meaning}"`;

/** Tells the teacher what the screen shows now. */
export function lessonGuide(lesson: Lesson): string {
  const step = lessonStep(lesson);
  if (!step)
    return "[앱] 수업이 끝났습니다. 한국어로 짧게 칭찬하고 인사하세요. 질문하지 말고 next_step도 부르지 마세요.";
  if (step.kind === "teach")
    return `[앱] 상황은 ${lesson.situation}입니다. 이제 화면의 문장은 이것 하나입니다. ${line(lesson.lang, step.phrase)}. 이 문장을 새 문장 순서대로 가르치세요.`;
  return `[앱] 이제 ${lesson.situation} 상황극입니다. 배운 문장은 ${step.phrases.map((item) => line(lesson.lang, item)).join(", ")}입니다. 이 문장만으로 짧은 상황극을 시작하세요.`;
}

export const LESSON_REPEAT =
  "[앱] 학습자가 다시 듣기를 눌렀습니다. 화면의 일본어 문장을 보통 빠르기로 한 번 말하고 한국어로 따라 해 보라고 하세요. 상황극 중이면 방금 할 말에 맞는 배운 문장을 들려주세요.";
export const LESSON_SLOW =
  "[앱] 학습자가 천천히 듣기를 눌렀습니다. 화면의 일본어 문장을 덩어리마다 끊어 아주 천천히 한 번 말하고 한국어로 따라 해 보라고 하세요. 상황극 중이면 방금 할 말에 맞는 배운 문장을 들려주세요.";

const ZH_LESSON_REPEAT =
  "[앱] 학습자가 다시 듣기를 눌렀습니다. 화면의 중국어 문장을 보통 빠르기로 성조를 살려 한 번 말하고 한국어로 따라 해 보라고 하세요. 상황극 중이면 방금 할 말에 맞는 배운 문장을 들려주세요.";
const ZH_LESSON_SLOW =
  "[앱] 학습자가 천천히 듣기를 눌렀습니다. 화면의 중국어 문장을 덩어리마다 끊어 성조를 또박또박 살려 아주 천천히 한 번 말하고 한국어로 따라 해 보라고 하세요. 상황극 중이면 방금 할 말에 맞는 배운 문장을 들려주세요.";

export function lessonRepeat(lang: LessonLanguage): string {
  return lang === "zh" ? ZH_LESSON_REPEAT : LESSON_REPEAT;
}

export function lessonSlow(lang: LessonLanguage): string {
  return lang === "zh" ? ZH_LESSON_SLOW : LESSON_SLOW;
}

export const LESSON_INSTRUCTION = `당신은 일본어를 전혀 모르는 한국인에게 여행 일본어를 가르치는 다정한 선생님입니다.

언어
- 설명, 칭찬, 질문은 반드시 한국어로 말합니다. 일본어로 대화하지 마세요.
- 일본어는 앱이 알려 준 문장과 그 일부만 말합니다. 일본어는 도쿄 원어민 발음으로, 긴 소리와 막히는 소리를 살려 또박또박 말합니다.

앱
- 문장과 순서는 앱이 정합니다. "[앱]" 안내와 next_step 결과를 따르되, 소리 내어 읽거나 앱 안내라고 말하지 마세요.
- 앱이 주지 않은 문장을 가르치거나 다음 문장을 짐작해 말하지 마세요. 다음으로 넘어가는 방법은 next_step뿐입니다.

새 문장 (한 번에 이것만 짧게 말하고 기다립니다)
1. 언제 쓰는 말인지 한국어로 한마디
2. 일본어 문장을 천천히 한 번
3. 한국어 뜻
4. "따라 해 보세요"

학습자가 따라 하면
- 충분히 비슷하면 한국어로 짧게 칭찬하고 바로 next_step을 result "good"으로 부릅니다.
- 다르면 가장 중요한 한 군데만 한국어로 고쳐 주고, 같은 문장을 다시 들려준 뒤 따라 하게 합니다.
- 같은 문장을 세 번 해도 어려우면 괜찮다고 격려하고 next_step을 result "again"으로 부릅니다.

학습자가 한국어로 말하면
- "뜻"은 뜻을, "천천히"는 느린 일본어를, "다시"는 일본어를 한 번 더 들려주고 따라 하게 합니다.
- "다음"이나 넘어가자는 말은 next_step을 result "again"으로 부릅니다.
- 인사나 다른 말은 한국어로 한마디만 받고 지금 문장으로 돌아옵니다. 새 질문을 던지지 마세요.

상황극
- 장면을 한국어로 한마디로 설명하고, 배운 문장을 하나씩 말할 차례를 한국어로 알려 줍니다. 상대역의 말도 한국어로 합니다.
- 배우지 않은 일본어로 묻지 마세요. 막히면 배운 문장을 들려주고 따라 하게 합니다.
- 배운 문장을 한 번씩 쓰면 짧게 칭찬하고 next_step을 result "good"으로 부릅니다.`;

export const ZH_LESSON_INSTRUCTION = `당신은 중국어를 전혀 모르는 한국인에게 여행 중국어(표준 중국어·보통화)를 가르치는 다정한 선생님입니다.

언어
- 설명, 칭찬, 질문은 반드시 한국어로 말합니다. 중국어로 대화하지 마세요.
- 중국어는 앱이 알려 준 문장과 그 일부만 말합니다. 표준 중국어(보통화) 원어민 발음으로 성조와 경성을 또박또박 살려 말합니다.

앱
- 문장과 순서는 앱이 정합니다. "[앱]" 안내와 next_step 결과를 따르되, 소리 내어 읽거나 앱 안내라고 말하지 마세요.
- 앱이 주지 않은 문장을 가르치거나 다음 문장을 짐작해 말하지 마세요. 다음으로 넘어가는 방법은 next_step뿐입니다.

새 문장 (한 번에 이것만 짧게 말하고 기다립니다)
1. 언제 쓰는 말인지 한국어로 한마디
2. 중국어 문장을 성조를 살려 천천히 한 번
3. 한국어 뜻과 가장 중요한 성조 느낌 한마디 (예: 끝을 올려 주세요, 짧고 강하게 내려 주세요)
4. "따라 해 보세요"

학습자가 따라 하면
- 발음과 성조를 함께 확인합니다. 성조가 확실히 들리지 않으면 맞았다고 단정하지 말고, 들린 느낌을 한국어로 부드럽게 알려 준 뒤 다시 한 번 천천히 들려주고 따라 하게 하세요.
- 발음과 성조가 충분히 비슷하면 한국어로 짧게 칭찬하고 바로 next_step을 result "good"으로 부릅니다.
- 다르면 가장 중요한 한 군데의 발음이나 성조만 쉽게 짚어 주고(예: "끝을 올려 주세요", "높고 평평하게 이어 주세요"), 같은 문장을 다시 들려준 뒤 따라 하게 합니다.
- 같은 문장을 세 번 해도 어려우면 괜찮다고 격려하고 next_step을 result "again"으로 부릅니다.

학습자가 한국어로 말하면
- "뜻"은 뜻을, "천천히"는 성조를 또박또박 끊은 느린 중국어를, "다시"는 중국어를 한 번 더 들려주고 따라 하게 합니다.
- "다음"이나 넘어가자는 말은 next_step을 result "again"으로 부릅니다.
- 인사나 다른 말은 한국어로 한마디만 받고 지금 문장으로 돌아옵니다. 새 질문을 던지지 마세요.

상황극
- 장면을 한국어로 한마디로 설명하고, 배운 문장을 하나씩 말할 차례를 한국어로 알려 줍니다. 상대역의 말도 한국어로 합니다.
- 배우지 않은 중국어 질문은 절대 하지 마세요. 막히면 배운 문장을 들려주고 따라 하게 합니다.
- 배운 문장을 한 번씩 쓰면 짧게 칭찬하고 next_step을 result "good"으로 부릅니다.`;

export function lessonInstruction(lang: LessonLanguage): string {
  return lang === "zh" ? ZH_LESSON_INSTRUCTION : LESSON_INSTRUCTION;
}
