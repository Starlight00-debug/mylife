import {
  GeminiError,
  parseLenientJsonObject,
  sendGeminiRequest,
} from "./ai";
import type { MealItem } from "./data";

// Decode with the browser's EXIF orientation, then encode only the drawn pixels.
export async function preparePhoto(file: Blob, maxSide = 1024) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      maxSide / Math.max(img.naturalWidth, img.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob?.type === "image/jpeg" ? resolve(blob) : reject(Error()),
        "image/jpeg",
        0.85,
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
const confidence = ["높음", "보통", "낮음"];
const properties = {
  name: { type: "STRING" },
  amount: { type: "STRING" },
  kcal: { type: "INTEGER" },
  protein: { type: "NUMBER" },
  carbs: { type: "NUMBER" },
  fat: { type: "NUMBER" },
  confidence: { type: "STRING", enum: confidence },
};
export function parseMealPhoto(text: string): MealItem[] {
  const invalid = (): never => {
    throw new GeminiError("malformed");
  };
  const data = parseLenientJsonObject(text);
  if (!data) return invalid();

  const rawItems =
    data.items === undefined && data.isFood === false ? [] : data.items;
  if (!Array.isArray(rawItems) || rawItems.length > 40) return invalid();
  const isFood =
    typeof data.isFood === "boolean" ? data.isFood : rawItems.length > 0;
  if (isFood !== rawItems.length > 0) return invalid();

  const number = (n: unknown, max: number) =>
    typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max
      ? n
      : invalid();
  return rawItems.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      return invalid();
    const item = entry as Record<string, unknown>;
    if (
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 120
    )
      return invalid();
    const amount =
      item.amount === undefined
        ? "1인분"
        : typeof item.amount === "string" &&
            item.amount.trim() &&
            item.amount.length <= 80
          ? item.amount.trim()
          : invalid();
    const conf =
      item.confidence === undefined
        ? "보통"
        : typeof item.confidence === "string" &&
            confidence.includes(item.confidence)
          ? item.confidence
          : invalid();
    const result: MealItem = {
      name: item.name.trim(),
      amount,
      confidence: conf,
      kcal: Math.round(number(item.kcal, 20000)),
      protein: number(item.protein, 1000),
    };
    if (item.carbs !== undefined) result.carbs = number(item.carbs, 2000);
    if (item.fat !== undefined) result.fat = number(item.fat, 1000);
    return result;
  });
}
async function analyzePhotoOnce(
  blob: Blob,
  description: string,
  attemptedModels: Set<string>,
) {
  return parseMealPhoto(
    await sendGeminiRequest({
      feature: "meal",
      options: { attemptedModels },
      media: { blob, mimeType: "image/jpeg" },
      systemInstruction:
        "보이는 음식만 한국어 음식 이름과 양으로 적고 가려진 재료는 이름에 (추측)이라고 표시하세요. 설명은 섭취량 참고용입니다. 음식별 열량(kcal), 단백질·탄수화물·지방(g)을 추정하고 확신 정도를 표시하세요. 음식이 아니면 isFood=false, items=[]로 답하세요.",
      contents: [
        {
          role: "user",
          parts: [{ text: "식단 사진 분석. 설명: " + description }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          required: ["isFood", "items"],
          properties: {
            isFood: { type: "BOOLEAN" },
            items: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties,
                required: Object.keys(properties),
              },
            },
          },
        },
      },
    }),
  );
}

export async function analyzePhoto(blob: Blob, description: string) {
  const attemptedModels = new Set<string>();
  try {
    return await analyzePhotoOnce(blob, description, attemptedModels);
  } catch (error) {
    if (!(error instanceof GeminiError) || error.code !== "size") throw error;
    return analyzePhotoOnce(
      await preparePhoto(blob, 768),
      description,
      attemptedModels,
    );
  }
}
