import { chromium, webkit } from "@playwright/test";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({
  server: { host: "127.0.0.1", port: 4347 },
});
await server.listen();
const engine = process.env.MEAL_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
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
      if (requests.length === 2)
        return route.fulfill({
          status: 413,
          json: { error: { status: "INVALID_ARGUMENT" } },
        });
      if (requests.length === 3)
        return route.fulfill({
          status: 503,
          json: { error: { status: "UNAVAILABLE" } },
        });
      const text = JSON.stringify({
        isFood: true,
        items: [
          {
            name: "밥",
            amount: "반 공기",
            kcal: 150.9,
            protein: 3,
            carbs: 30,
            fat: 1,
            confidence: "보통",
          },
        ],
      });
      const split = Math.floor(text.length / 2);
      const frames = [text.slice(0, split), text.slice(split)].map(
        (piece, i) =>
          "data: " +
          JSON.stringify({
            candidates: [
              {
                finishReason: i ? "STOP" : undefined,
                content: { parts: [{ text: piece }] },
              },
            ],
          }) +
          "\n\n",
      );
      await route.fulfill({
        contentType: "text/event-stream",
        body: frames.join(""),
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
  await page.locator('input[aria-label="앨범 사진"]').setInputFiles({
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
    [512, 1024],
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
  const storeNames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open("mylife");
          open.onsuccess = () => {
            resolve([...open.result.objectStoreNames]);
            open.result.close();
          };
        }),
    );
  const twice = (el) => {
    el.click();
    el.click();
  };
  await button("다시 시도").evaluate(twice);
  await page.getByLabel("음식 1 이름", { exact: true }).fill("현미밥");
  const counts = { analysis: requests.length - 1 };
  const reduced = requests[2].postDataJSON().contents[0].parts[1].inlineData;
  assert.deepEqual(
    await page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/jpeg;base64," + data;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, reduced.data),
    [384, 768],
  );
  assert.equal(
    requests[3].postDataJSON().contents[0].parts[1].inlineData.data,
    reduced.data,
  );
  assert.equal((await records("meals")).length, 0);
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await button("식단 저장").evaluate(twice);
  await button("식단 저장").waitFor({ state: "detached" });
  assert.equal((await records("meals"))[0].items[0].name, "현미밥");
  // The photo is gone from the screen and there is no store left to keep it.
  assert.equal(await page.getByAltText("식단 사진").count(), 0);
  assert(!(await storeNames()).includes("mealPhotos"));
  assert.equal((await records("meals"))[0].items[0].kcal, 151);
  assert.equal((await records("meals")).length, 1);
  await page
    .locator('input[aria-label="앨범 사진"]')
    .setInputFiles({ name: "meal.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await button("직접 입력으로 전환").click();
  await page.getByLabel("음식 1 이름", { exact: true }).fill("사과");
  await page
    .getByLabel("음식 1 칼로리 (kcal, 어림값)", { exact: true })
    .fill("123.9");
  await page.getByAltText("식단 사진").waitFor();
  await button("식단 저장").evaluate(twice);
  await button("식단 저장").waitFor({ state: "detached" });
  assert.deepEqual(counts, { analysis: 3 });
  const saved = await records("meals");
  assert.equal(saved.length, 2);
  const apple = saved.find((row) => row.items[0].name === "사과");
  assert.equal(apple.photoId, null);
  assert.equal(apple.items[0].kcal, 123);
  console.log(`${engine.name()} meal photo SSE flow passed`);
} finally {
  await browser.close();
  await server.close();
}
