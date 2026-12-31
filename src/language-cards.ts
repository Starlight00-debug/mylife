import { base, db, localDate, refresh, today, type Base } from "./data";
import { HIRAGANA_ITEMS, KATAKANA_ITEMS } from "./lang-data/ja-kana";
import { JA_WORDS } from "./lang-data/ja-words";
import type { JaSpeechEntry, KanaItem, JaPhrase } from "./lang-data/types";

export interface StudyItem extends JaSpeechEntry {
  lang: "ja" | "en";
  kind: "kana" | "word" | "phrase";
  itemKey: string;
}
export interface LangCard extends Base, StudyItem {
  step: number;
  dueDate: string;
}

const intervals = [1, 3, 7, 14, 30];
export function validateCard(card: LangCard) {
  if (
    !["ja", "en"].includes(card.lang) ||
    !["kana", "word", "phrase"].includes(card.kind) ||
    !card.itemKey?.trim() ||
    !card.text?.trim() ||
    !Number.isInteger(card.step) ||
    card.step < 0 ||
    card.step > intervals.length ||
    !/^\d{4}-\d{2}-\d{2}$/.test(card.dueDate) ||
    !Number.isFinite(Date.parse(card.dueDate)) ||
    new Date(card.dueDate).toISOString().slice(0, 10) !== card.dueDate
  )
    throw new Error("언어 카드 정보가 올바르지 않습니다.");
}

function kana(item: KanaItem): StudyItem {
  return {
    lang: "ja",
    kind: "kana",
    itemKey: item.id,
    text: item.char,
    reading: item.romaji,
    koreanReading: item.koreanReading,
    meaning:
      item.row + " · " + (item.script === "hiragana" ? "히라가나" : "가타카나"),
  };
}
export const decks = {
  히라가나: HIRAGANA_ITEMS.map(kana),
  단어: JA_WORDS.map(
    ({ id, text, reading, koreanReading, meaning }): StudyItem => ({
      lang: "ja",
      kind: "word",
      itemKey: id,
      text,
      reading,
      koreanReading,
      meaning,
    }),
  ),
  가타카나: KATAKANA_ITEMS.map(kana),
};
export function reviewQueue(rows: LangCard[], day: string) {
  return rows
    .filter((r) => !r.deletedAt && r.dueDate <= day)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
export function progress(rows: LangCard[], day: string) {
  const studied = new Set(
    rows.filter((r) => !r.deletedAt && r.lang === "ja").map((r) => r.itemKey),
  );
  const learned = rows.filter(
    (r) =>
      !r.deletedAt &&
      r.lang === "ja" &&
      localDate(new Date(r.createdAt)) === day,
  ).length;
  const remaining = (deck: keyof typeof decks) =>
    decks[deck].filter((c) => !studied.has(c.itemKey));
  return { learned, remaining, unlocked: remaining("히라가나").length === 0 };
}
export function schedule(step: number, known: boolean, day: string) {
  const next = known ? Math.min(step + 1, intervals.length) : 0;
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate() + intervals[Math.max(0, next - 1)]);
  return { step: next, dueDate: localDate(date) };
}
export async function grade(item: StudyItem, known: boolean) {
  const table = db.records("langCards");
  await db.transaction("rw", table, async () => {
    const previous = await table.get({
      lang: item.lang,
      kind: item.kind,
      itemKey: item.itemKey,
    });
    const day = today();
    if (previous && !previous.deletedAt && previous.dueDate > day) return;
    await table.put({
      ...item,
      ...(previous ?? base()),
      deletedAt: null,
      updatedAt: new Date().toISOString(),
      ...schedule(previous?.step ?? 0, known, day),
    });
  });
  refresh();
}

export const expressionKey = (text: string) =>
  text.trim().toLowerCase().replace(/\s+/g, " ");
// English expressions join the same review queue, due right away.
export async function saveExpression(text: string, meaning: string) {
  const table = db.records("langCards");
  await db.transaction("rw", table, async () => {
    const itemKey = expressionKey(text);
    const previous = await table.get({ lang: "en", kind: "phrase", itemKey });
    if (previous && !previous.deletedAt) return;
    await table.put({
      ...(previous ?? {
        ...base(),
        lang: "en",
        kind: "phrase",
        itemKey,
        text: text.trim(),
        reading: "",
        koreanReading: "",
        step: 0,
        dueDate: today(),
      }),
      meaning,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    });
  });
  refresh();
}

export function substitute(phrase: JaPhrase, values: Record<string, string>) {
  const { text, reading, koreanReading, meaning } = phrase;
  const result = { text, reading, koreanReading, meaning };
  for (const slot of phrase.slots ?? []) {
    const original = slot.options.find((o) => o.value === slot.defaultValue)!;
    const selected =
      slot.options.find((o) => o.value === values[slot.key]) ?? original;
    for (const field of [
      "text",
      "reading",
      "koreanReading",
      "meaning",
    ] as const)
      result[field] = result[field].replace(original[field], selected[field]);
  }
  return result;
}
