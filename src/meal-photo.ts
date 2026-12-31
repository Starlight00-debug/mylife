import { GeminiError, sendGeminiRequest } from "./ai";
import { db, refresh, type Meal, type MealItem } from "./data";

// Decode with the browser's EXIF orientation, then encode only the drawn pixels.
export async function preparePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const jpeg = async (limit: number) => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(
        1,
        limit / Math.max(img.naturalWidth, img.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob?.type === "image/jpeg" ? resolve(blob) : reject(Error()),
          "image/jpeg",
          0.85,
        ),
      );
    };
    return { upload: await jpeg(1280), thumbnail: await jpeg(640) };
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
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (
    typeof data?.isFood !== "boolean" ||
    !Array.isArray(data.items) ||
    data.items.length > 40 ||
    data.isFood !== data.items.length > 0
  )
    return invalid();
  const number = (n: unknown, max: number) =>
    typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max
      ? n
      : invalid();
  return data.items.map((item: MealItem) => {
    if (
      typeof item?.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 120 ||
      typeof item.amount !== "string" ||
      !item.amount.trim() ||
      item.amount.length > 80 ||
      !confidence.includes(item.confidence ?? "")
    )
      return invalid();
    return {
      name: item.name.trim(),
      amount: item.amount.trim(),
      confidence: item.confidence,
      kcal: Math.round(number(item.kcal, 20000)),
      protein: number(item.protein, 1000),
      carbs: number(item.carbs, 2000),
      fat: number(item.fat, 1000),
    };
  });
}
export async function analyzePhoto(blob: Blob, description: string) {
  return parseMealPhoto(
    await sendGeminiRequest({
      feature: "meal",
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
export async function savePhotoMeal(meal: Meal, blob: Blob, database = db) {
  const photos = database.mealPhotosTable(),
    meals = database.records("meals");
  await database.transaction("rw", photos, meals, async () => {
    const id = crypto.randomUUID();
    await photos.add({ id, blob, createdAt: Date.now() });
    await photos.orderBy("createdAt").reverse().offset(60).delete();
    await meals.put({
      ...meal,
      photoId: id,
      updatedAt: new Date().toISOString(),
    });
  });
  if (database === db) refresh();
}
