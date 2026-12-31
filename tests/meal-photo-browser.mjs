import { chromium } from "@playwright/test";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({ server: { host: "127.0.0.1", port: 4347 } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(90000);
  const requests = [];
  await page.route(
    "https://generativelanguage.googleapis.com/**",
    async (route) => {
      requests.push(route.request());
      if (requests.length === 1)
        return route.fulfill({ status: 429, json: {} });
      const text = JSON.stringify({
        isFood: true,
        items: [
          {
            name: "밥",
            amount: "반 공기",
            kcal: 150,
            protein: 3,
            carbs: 30,
            fat: 1,
            confidence: "보통",
          },
        ],
      });
      await route.fulfill({
        json: { candidates: [{ content: { parts: [{ text }] } }] },
      });
    },
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(server.resolvedUrls.local[0]);
  await button("식단").click();
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1600;
      c.height = 800;
      return c.toDataURL("image/jpeg").split(",")[1];
    }),
    "base64",
  );
  // TIFF orientation 6: rotate 90 degrees clockwise.
  const exif = Buffer.from(
    "ffe1002245786966000049492a0008000000010012010300010000000600000000000000",
    "hex",
  );
  await page
    .locator('input[aria-label="앨범 사진"]')
    .setInputFiles({
      name: "meal.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]),
    });
  const description = page.getByPlaceholder("밥 반 공기만 먹음");
  await description.fill("반 공기");
  await button("Gemini 설정 바로가기").click();
  await page.locator("input[type=password]:visible").fill("test-only");
  await button("키 저장").click();
  await button("식단 사진 전송에 동의").click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(
      (b) => b.textContent === "사진 분석" && !b.disabled,
    ),
  );
  assert.equal(requests.length, 0);
  await button("사진 분석").click();
  await button("다시 시도").waitFor();
  assert.equal(requests.length, 1);
  assert.equal(await description.inputValue(), "반 공기");
  const req = requests[0];
  assert.equal(req.headers()["x-goog-api-key"], "test-only");
  assert(!req.url().includes("test-only"));
  const image = req.postDataJSON().contents[0].parts[1].inlineData;
  assert.equal(image.mimeType, "image/jpeg");
  assert(!Buffer.from(image.data, "base64").includes("Exif"));
  assert.deepEqual(
    await page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/jpeg;base64," + data;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, image.data),
    [640, 1280],
  );
  const records = (store) =>
    page.evaluate(
      (store) =>
        new Promise((resolve) => {
          const open = indexedDB.open("mylife");
          open.onsuccess = () => {
            const db = open.result;
            const rows = db.transaction(store).objectStore(store).getAll();
            rows.onsuccess = () => {
              db.close();
              resolve(rows.result);
            };
          };
        }),
      store,
    );
  await button("다시 시도").click();
  await page.getByLabel("음식 1 이름", { exact: true }).fill("현미밥");
  assert.equal(requests.length, 2);
  assert.equal((await records("meals")).length, 0);
  assert.equal((await records("mealPhotos")).length, 0);
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await button("식단 저장").click();
  await button("사진만 삭제").waitFor();
  assert.equal((await records("meals"))[0].items[0].name, "현미밥");
  assert.equal(
    await page.getByAltText("식단 사진").evaluate(async (img) => {
      await img.decode();
      return img.naturalHeight;
    }),
    640,
  );
  await button("사진만 삭제").click();
  await button("사진만 삭제").waitFor({ state: "detached" });
  assert.equal((await records("meals")).length, 1);
  console.log("Chromium meal photo flow passed");
} finally {
  await browser.close();
  await server.close();
}
