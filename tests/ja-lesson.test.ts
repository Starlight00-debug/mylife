import { expect, it } from "vitest";
import {
  advanceLesson,
  lessonGuide,
  lessonStep,
  lessonSummary,
  startLesson,
} from "../src/ja-lesson";
import { JA_PHRASE_CATEGORIES, JA_PHRASES } from "../src/lang-data/ja-phrases";
import { HIRAGANA_ITEMS } from "../src/lang-data/ja-kana";

it("teaches every sentence of a situation once, with a scene after each three", () => {
  for (const { id } of JA_PHRASE_CATEGORIES) {
    const { steps } = startLesson(id);
    const taught = steps.flatMap((s) => (s.kind === "teach" ? [s.phrase] : []));
    expect(taught).toEqual(JA_PHRASES.filter((p) => p.category === id));
    let learned: unknown[] = [];
    for (const step of steps) {
      if (step.kind === "teach") learned.push(step.phrase);
      else {
        expect(step.phrases).toEqual(learned);
        learned = [];
      }
    }
    expect(learned).toEqual([]);
  }
});

it("tells the teacher only the sentence on screen", () => {
  let lesson = startLesson("restaurant");
  while (lessonStep(lesson)) {
    const step = lessonStep(lesson)!;
    const shown = step.kind === "teach" ? [step.phrase] : step.phrases;
    const guide = lessonGuide(lesson);
    for (const phrase of JA_PHRASES)
      expect(guide.includes(`「${phrase.text}」`)).toBe(shown.includes(phrase));
    lesson = advanceLesson(lesson, "good");
  }
  expect(lessonGuide(lesson)).toContain("수업이 끝났습니다");
  expect(advanceLesson(lesson, "again")).toBe(lesson);
});

it("marks hard and unfinished sentences for more practice", () => {
  let lesson = startLesson("restaurant");
  lesson = advanceLesson(lesson, "good");
  lesson = advanceLesson(lesson, "again");
  expect(lessonSummary(lesson).map((r) => [r.phrase.id, r.again])).toEqual([
    ["restaurant-01", false],
    ["restaurant-02", true],
    ["restaurant-03", true],
  ]);
  lesson = advanceLesson(advanceLesson(lesson, "good"), "again");
  expect(lessonSummary(lesson).map((r) => r.again)).toEqual([
    false,
    true,
    false,
    true,
  ]);
});

// Independent spelling of the rules in lang-data/types.ts: particles, small
// tsu, n and long vowels, derived from the hiragana reading.
const VOICED: Record<string, string> = {
  がぎぐげご: "가기구게고",
  ざじずぜぞ: "자지즈제조",
  だぢづでど: "다지즈데도",
  ばびぶべぼ: "바비부베보",
  ぱぴぷぺぽ: "파피푸페포",
};
const kana = new Map(
  HIRAGANA_ITEMS.map((item) => [item.char, item.koreanReading]),
);
for (const [from, to] of Object.entries(VOICED))
  [...from].forEach((char, i) => kana.set(char, to[i]));
const VOWELS = "아애야얘어에여예오와왜외요우워웨위유으의이";
const vowel = (s: string) =>
  VOWELS[Math.floor(((s.charCodeAt(0) - 0xac00) % 588) / 28)];
const swapVowel = (s: string, v: string) => {
  const code = s.charCodeAt(0) - 0xac00;
  return String.fromCharCode(
    0xac00 + Math.floor(code / 588) * 588 + VOWELS.indexOf(v) * 28,
  );
};
const close = (s: string, final: number) =>
  s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + final);
function hangul(reading: string) {
  return reading
    .split(/([ 、。？！]+)/)
    .map((word) => {
      let out = "";
      const chars = [...word.replace(/(?<=.)は$/, "わ").replace(/へ$/, "え")];
      chars.forEach((char, i) => {
        const last = out.at(-1);
        const sound = char === "を" ? "오" : kana.get(char);
        if ("ゃゅょ".includes(char) && last) {
          const plain = /[지치]/.test(last);
          const v = (plain ? "아우오" : "야유요")["ゃゅょ".indexOf(char)];
          out = out.slice(0, -1) + swapVowel(last, v);
        } else if ("ぁぃぇぉ".includes(char) && last) {
          // ふぁ is spelled 파, not 하.
          const base = last === "후" ? "푸" : last;
          out =
            out.slice(0, -1) +
            swapVowel(base, "아이에오"["ぁぃぇぉ".indexOf(char)]);
        } else if (char === "っ") out = close(out, 19);
        else if (char === "ん")
          out = close(
            out,
            /[まみむめもばびぶべぼぱぴぷぺぽ]/.test(chars[i + 1] ?? "")
              ? 16
              : 4,
          );
        else if (
          last &&
          (last.charCodeAt(0) - 0xac00) % 28 === 0 &&
          ((char === "あ" && "아야와".includes(vowel(last))) ||
            (char === "う" && "우유오요으".includes(vowel(last))) ||
            (char === "お" && "오요".includes(vowel(last))) ||
            (char === "え" && vowel(last) === "에"))
        )
          return;
        else out += sound ?? char;
      });
      return out;
    })
    .join("");
}

it("spells every lesson sentence in Hangul as it is pronounced", () => {
  // Katakana long i ("びいる") is shortened; native "いい" is not.
  const plain = (s: string) =>
    s.replace(/[\s.,?!、。？！]/g, "").replace(/([이비히키시리치])이/g, "$1");
  for (const phrase of JA_PHRASES)
    expect
      .soft(plain(phrase.koreanReading), phrase.id + " " + phrase.reading)
      .toBe(plain(hangul(phrase.reading)));
});
