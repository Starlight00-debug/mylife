import { describe, expect, it } from "vitest";
import { substitute } from "../src/language-cards";
import { EN_TOPICS } from "../src/lang-data/en-topics";
import {
  ALL_KANA_ITEMS,
  HIRAGANA_GROUPS,
  HIRAGANA_ITEMS,
  KATAKANA_GROUPS,
  KATAKANA_ITEMS,
} from "../src/lang-data/ja-kana";
import { JA_PHRASE_CATEGORIES, JA_PHRASES } from "../src/lang-data/ja-phrases";
import { JA_WORDS } from "../src/lang-data/ja-words";
import type { JaPhraseCategory, JaSpeechEntry } from "../src/lang-data/types";

const PURE_HIRAGANA_READING_RE = /^[\u3041-\u3096\s、。？！]+$/;
const KANJI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF々]/;
const KATAKANA_RE = /[\u30A0-\u30FF\uFF65-\uFF9F]/;
const HANGUL_RE = /[\uAC00-\uD7A3]/;
const JAPANESE_OR_LATIN_RE =
  /[\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFFA-Za-z]/;
const POLITE_ENDING_RE =
  /(です。|ですか？|ます。|ますか？|ません。|ました。|でした。|ください。)$/;

function assertNonEmptyTrimmed(value: string, label: string) {
  expect(value.trim(), `${label} must not be empty`).not.toBe("");
  expect(value, `${label} must not have leading/trailing whitespace`).toBe(
    value.trim(),
  );
  expect(value, `${label} must not contain double spaces`).not.toMatch(
    /\s{2,}/,
  );
}

function assertSpeechEntry(entry: JaSpeechEntry, label: string) {
  assertNonEmptyTrimmed(entry.text, `${label}.text`);
  assertNonEmptyTrimmed(entry.reading, `${label}.reading`);
  assertNonEmptyTrimmed(entry.koreanReading, `${label}.koreanReading`);
  assertNonEmptyTrimmed(entry.meaning, `${label}.meaning`);

  expect(
    KANJI_RE.test(entry.reading),
    `${label}.reading must not contain kanji: ${entry.reading}`,
  ).toBe(false);
  expect(
    KATAKANA_RE.test(entry.reading),
    `${label}.reading must not contain katakana: ${entry.reading}`,
  ).toBe(false);
  expect(
    PURE_HIRAGANA_READING_RE.test(entry.reading),
    `${label}.reading must be pure hiragana: ${entry.reading}`,
  ).toBe(true);

  expect(
    HANGUL_RE.test(entry.koreanReading),
    `${label}.koreanReading must contain Hangul: ${entry.koreanReading}`,
  ).toBe(true);
  expect(
    JAPANESE_OR_LATIN_RE.test(entry.koreanReading),
    `${label}.koreanReading must not contain kana/kanji/latin: ${entry.koreanReading}`,
  ).toBe(false);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

describe("lang-data offline datasets", () => {
  it("keeps all IDs globally unique across every dataset", () => {
    const ids: string[] = [
      ...JA_PHRASE_CATEGORIES.map((c) => `cat:${c.id}`),
      ...JA_PHRASES.map((p) => p.id),
      ...JA_PHRASES.flatMap((p) => p.replies.map((r) => r.id)),
      ...HIRAGANA_GROUPS.map((g) => g.id),
      ...KATAKANA_GROUPS.map((g) => g.id),
      ...ALL_KANA_ITEMS.map((k) => k.id),
      ...JA_WORDS.map((w) => w.id),
      ...EN_TOPICS.map((t) => t.id),
    ];

    expect(new Set(ids).size).toBe(ids.length);
  });

  describe("ja-phrases", () => {
    it("combines coffee type and quantity in all four fields", () => {
      const coffee = JA_PHRASES.find((p) => p.id === "convenience-06")!;
      expect(substitute(coffee, { drink: "latte", count: "2" })).toEqual({
        text: "カフェラテのレギュラーを2つください。",
        reading: "かふぇらての れぎゅらあを ふたつ ください。",
        koreanReading: "카페라테노 레규라오 후타츠 쿠다사이.",
        meaning: "카페라테 레귤러 2잔 주세요.",
      });
    });

    it("renders the Cartesian product of every phrase's slot options", () => {
      for (const phrase of JA_PHRASES) {
        const slots = phrase.slots ?? [];
        const combinations = slots.reduce<Record<string, string>[]>(
          (sets, slot) =>
            sets.flatMap((set) =>
              slot.options.map((opt) => ({ ...set, [slot.key]: opt.value })),
            ),
          [{}],
        );
        for (const values of combinations) {
          const label = phrase.id + JSON.stringify(values);
          const result = substitute(phrase, values);
          assertSpeechEntry(result, label);
          for (const field of [
            "text",
            "reading",
            "koreanReading",
            "meaning",
          ] as const) {
            expect(result[field], label).not.toMatch(
              /[{}<>[\]_□〇]|…|\.\.\.|undefined|null|%[ds]|\$\d/,
            );
            // Locate each slot in the original, never in a previous replacement.
            const spans = slots
              .map((slot) => {
                const original = slot.options.find(
                  (o) => o.value === slot.defaultValue,
                )![field];
                const selected = slot.options.find(
                  (o) => o.value === values[slot.key],
                )![field];
                const start = phrase[field].indexOf(original);
                return { start, end: start + original.length, selected, slot };
              })
              .sort((a, b) => b.start - a.start);
            let expected = phrase[field];
            for (const { start, end, selected, slot } of spans) {
              expected =
                expected.slice(0, start) + selected + expected.slice(end);
              if (field !== "meaning") continue;
              // Particles may be part of the option or attached by the template.
              const boundary = start + selected.length;
              const pairs = ["은는", "이가", "을를", "과와"];
              const embedded = pairs.find((pair) =>
                slot.options.every((o) => pair.includes(o.meaning.slice(-1))),
              );
              const pos = embedded ? boundary - 1 : boundary;
              const particle = expected[pos];
              const stem = expected.charCodeAt(pos - 1) - 0xac00;
              if (
                stem < 0 ||
                stem > 11171 ||
                !/[\s.?!]/.test(expected[pos + 1])
              )
                continue;
              const pair = pairs.find((p) => p.includes(particle));
              if (pair)
                expect(particle, label + " " + expected).toBe(
                  pair[stem % 28 ? 0 : 1],
                );
            }
            expect(result[field], label).toBe(expected);
          }
        }
      }
    });
    it.each([
      ["directions-01", "exit", "실례합니다. 출구는 어느 쪽입니까?"],
      ["directions-01", "toilet", "실례합니다. 화장실은 어느 쪽입니까?"],
      ["emergency-03", "throat", "목이 아픕니다."],
      ["emergency-03", "stomach", "배가 아픕니다."],
      ["convenience-04", "3", "젓가락을 3벌 주세요."],
    ])("renders Korean for %s / %s", (id, value, expected) => {
      const phrase = JA_PHRASES.find((p) => p.id === id)!;
      const slot = phrase.slots![0];
      const meaning = (key: string) =>
        slot.options.find((o) => o.value === key)!.meaning;
      expect(
        phrase.meaning.replace(meaning(slot.defaultValue), meaning(value)),
      ).toBe(expected);
    });

    it.each([
      ["1泊", "いっぱく", "잇파쿠"],
      ["3泊", "さんぱく", "삼파쿠"],
      ["1人", "ひとり", "히토리"],
      ["2人", "ふたり", "후타리"],
      ["4人", "よにん", "요닌"],
      ["3000円", "さんぜんえん", "산젠엔"],
      ["3つ", "みっつ", "밋츠"],
      ["1杯", "いっぱい", "잇파이"],
      ["3杯", "さんばい", "삼바이"],
      ["4枚", "よんまい", "욤마이"],
    ])(
      "checks every occurrence of %s in slots",
      (text, reading, koreanReading) => {
        const matches = JA_PHRASES.flatMap((p) => p.slots ?? [])
          .flatMap((s) => s.options)
          .filter((o) => o.text === text);
        expect(matches.length).toBeGreaterThan(0);
        for (const option of matches) {
          expect(option).toMatchObject({ reading, koreanReading });
        }
      },
    );

    it("matches the polite taxi reminder to its written form", () => {
      const reply = JA_PHRASES.find((p) => p.id === "transit-09")!.replies[0];
      expect(reply.text).toContain("お気をつけください");
      expect(reply.reading).toContain("おきを つけ ください");
      expect(reply.koreanReading).toContain("오키오 츠케 쿠다사이");
    });

    const requiredCategories: readonly JaPhraseCategory[] = [
      "airport",
      "transit",
      "hotel",
      "restaurant",
      "shopping",
      "directions",
      "convenience",
      "emergency",
    ];

    it("covers all 8 travel categories with at least 8 phrases each", () => {
      expect(JA_PHRASE_CATEGORIES.map((c) => c.id)).toEqual(requiredCategories);
      for (const category of JA_PHRASE_CATEGORIES) {
        assertNonEmptyTrimmed(category.label, `category.${category.id}.label`);
        assertNonEmptyTrimmed(
          category.description,
          `category.${category.id}.description`,
        );
        const count = JA_PHRASES.filter(
          (p) => p.category === category.id,
        ).length;
        expect(
          count,
          `category ${category.id} needs >= 8 phrases`,
        ).toBeGreaterThanOrEqual(8);
      }
    });

    it("validates fields, polite form, pure hiragana reading, slots, and staff replies", () => {
      for (const phrase of JA_PHRASES) {
        assertNonEmptyTrimmed(phrase.id, "phrase.id");
        assertSpeechEntry(phrase, `phrase[${phrase.id}]`);
        expect(
          POLITE_ENDING_RE.test(phrase.text),
          `phrase[${phrase.id}] must use polite です・ます form: ${phrase.text}`,
        ).toBe(true);

        expect(
          phrase.replies.length,
          `phrase[${phrase.id}] must have 1-2 replies`,
        ).toBeGreaterThanOrEqual(1);
        expect(
          phrase.replies.length,
          `phrase[${phrase.id}] must have 1-2 replies`,
        ).toBeLessThanOrEqual(2);

        for (const reply of phrase.replies) {
          assertNonEmptyTrimmed(reply.id, `reply.id in ${phrase.id}`);
          assertSpeechEntry(reply, `reply[${reply.id}]`);
        }

        if (phrase.slots) {
          expect(phrase.slots.length).toBeGreaterThanOrEqual(1);
          const slotKeys = new Set<string>();
          for (const slot of phrase.slots) {
            assertNonEmptyTrimmed(slot.key, `slot.key in ${phrase.id}`);
            assertNonEmptyTrimmed(slot.label, `slot.label in ${phrase.id}`);
            expect(slotKeys.has(slot.key)).toBe(false);
            slotKeys.add(slot.key);
            expect(slot.options.length).toBeGreaterThanOrEqual(2);

            const optionValues = new Set<string>();
            for (const opt of slot.options) {
              assertNonEmptyTrimmed(opt.value, `slot[${slot.key}].value`);
              expect(optionValues.has(opt.value)).toBe(false);
              optionValues.add(opt.value);
              assertSpeechEntry(
                opt,
                `phrase[${phrase.id}].slot[${slot.key}].opt[${opt.value}]`,
              );
            }

            const defaultOpt = slot.options.find(
              (opt) => opt.value === slot.defaultValue,
            );
            expect(
              defaultOpt,
              `phrase[${phrase.id}].slot[${slot.key}] defaultValue must match an option`,
            ).toBeDefined();

            if (defaultOpt) {
              expect(
                countOccurrences(phrase.text, defaultOpt.text),
                `default slot text "${defaultOpt.text}" must appear once in "${phrase.text}"`,
              ).toBe(1);
              expect(
                countOccurrences(phrase.reading, defaultOpt.reading),
                `default slot reading "${defaultOpt.reading}" must appear once in "${phrase.reading}"`,
              ).toBe(1);
              expect(
                countOccurrences(
                  phrase.koreanReading,
                  defaultOpt.koreanReading,
                ),
                `default slot koreanReading "${defaultOpt.koreanReading}" must appear once in "${phrase.koreanReading}"`,
              ).toBe(1);
              expect(
                countOccurrences(phrase.meaning, defaultOpt.meaning),
                `default slot meaning "${defaultOpt.meaning}" must appear once in "${phrase.meaning}"`,
              ).toBe(1);
            }
          }
        }
      }
    });
  });

  describe("ja-kana", () => {
    it("contains 46 hiragana and 46 katakana characters in <=5-char row groups", () => {
      expect(HIRAGANA_ITEMS).toHaveLength(46);
      expect(KATAKANA_ITEMS).toHaveLength(46);
      expect(ALL_KANA_ITEMS).toHaveLength(92);

      expect(new Set(HIRAGANA_ITEMS.map((k) => k.char)).size).toBe(46);
      expect(new Set(KATAKANA_ITEMS.map((k) => k.char)).size).toBe(46);

      expect(HIRAGANA_GROUPS).toHaveLength(10);
      expect(KATAKANA_GROUPS).toHaveLength(10);

      for (const group of [...HIRAGANA_GROUPS, ...KATAKANA_GROUPS]) {
        assertNonEmptyTrimmed(group.id, "kanaGroup.id");
        assertNonEmptyTrimmed(group.label, `kanaGroup[${group.id}].label`);
        expect(group.items.length).toBeGreaterThanOrEqual(1);
        expect(group.items.length).toBeLessThanOrEqual(5);
        for (const item of group.items) {
          expect(item.script).toBe(group.script);
          assertNonEmptyTrimmed(item.id, "kana.id");
          assertNonEmptyTrimmed(item.char, `kana[${item.id}].char`);
          assertNonEmptyTrimmed(item.romaji, `kana[${item.id}].romaji`);
          assertNonEmptyTrimmed(
            item.koreanReading,
            `kana[${item.id}].koreanReading`,
          );
          assertNonEmptyTrimmed(item.row, `kana[${item.id}].row`);
          expect(HANGUL_RE.test(item.koreanReading)).toBe(true);
          expect(JAPANESE_OR_LATIN_RE.test(item.koreanReading)).toBe(false);
          if (item.script === "hiragana") {
            expect(item.char).toMatch(/^[\u3041-\u3096]$/);
          } else {
            expect(item.char).toMatch(/^[\u30A1-\u30FA]$/);
          }
        }
      }

      // Corresponding hiragana and katakana entries share the same order and pronunciation
      for (let i = 0; i < 46; i++) {
        expect(HIRAGANA_ITEMS[i].romaji).toBe(KATAKANA_ITEMS[i].romaji);
        expect(HIRAGANA_ITEMS[i].koreanReading).toBe(
          KATAKANA_ITEMS[i].koreanReading,
        );
      }
    });
  });

  describe("ja-words", () => {
    it("contains at least 60 unique travel words with pure hiragana readings", () => {
      expect(JA_WORDS.length).toBeGreaterThanOrEqual(60);
      expect(new Set(JA_WORDS.map((w) => w.text)).size).toBe(JA_WORDS.length);

      for (const word of JA_WORDS) {
        assertNonEmptyTrimmed(word.id, "word.id");
        assertSpeechEntry(word, `word[${word.id}]`);
      }
    });
  });

  describe("en-topics", () => {
    it("contains at least 30 everyday topics, each with 2 starter sentences and Korean meanings", () => {
      expect(EN_TOPICS.length).toBeGreaterThanOrEqual(30);
      expect(new Set(EN_TOPICS.map((t) => t.titleEn)).size).toBe(
        EN_TOPICS.length,
      );

      for (const topic of EN_TOPICS) {
        assertNonEmptyTrimmed(topic.id, "topic.id");
        assertNonEmptyTrimmed(topic.titleEn, `topic[${topic.id}].titleEn`);
        assertNonEmptyTrimmed(topic.titleKo, `topic[${topic.id}].titleKo`);
        assertNonEmptyTrimmed(topic.promptEn, `topic[${topic.id}].promptEn`);
        assertNonEmptyTrimmed(topic.promptKo, `topic[${topic.id}].promptKo`);
        expect(topic.starters).toHaveLength(2);
        for (const [idx, starter] of topic.starters.entries()) {
          assertNonEmptyTrimmed(
            starter.en,
            `topic[${topic.id}].starters[${idx}].en`,
          );
          assertNonEmptyTrimmed(
            starter.ko,
            `topic[${topic.id}].starters[${idx}].ko`,
          );
          expect(HANGUL_RE.test(starter.ko)).toBe(true);
        }
      }
    });
  });
});
