import "fake-indexeddb/auto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { base, db, names, setSetting } from "../src/data";
import { exportBackup } from "../src/backup";
let drive: typeof import("../src/drive");
let requestedScope = "";
let includeGrantedScopes: boolean | undefined;
beforeAll(async () => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "unit-test-placeholder");
  drive = await import("../src/drive");
});
beforeEach(async () => {
  for (const n of names) await db.table(n).clear();
  vi.stubGlobal("window", {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (options: {
            scope: string;
            include_granted_scopes?: boolean;
            callback: (r: unknown) => void;
          }) => {
            requestedScope = options.scope;
            includeGrantedScopes = options.include_granted_scopes;
            return {
              requestAccessToken: () =>
                options.callback({
                  access_token: "memory-only-test-token",
                  expires_in: 3600,
                }),
            };
          },
          revoke: (_token: string, done: () => void) => done(),
        },
      },
    },
  });
  await drive.connect();
});
afterAll(async () => {
  await drive.disconnect();
  db.close();
  await db.delete();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
describe("Google Drive adapter with mocked GIS and HTTP (no real authentication)", () => {
  it("explicitly disables cumulative grants and requests only Drive appdata", () => {
    expect(includeGrantedScopes).toBe(false);
    expect(requestedScope.split(/\s+/)).toEqual([
      "https://www.googleapis.com/auth/drive.appdata",
    ]);
  });
  it("requests only appdata scope and never persists the access token", async () => {
    expect(requestedScope).toBe(
      "https://www.googleapis.com/auth/drive.appdata",
    );
    expect(drive.connected()).toBe(true);
    expect(JSON.stringify(await exportBackup())).not.toContain(
      "memory-only-test-token",
    );
  });
  it("paginates backups using appDataFolder and ignores unrelated files", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          files: [
            {
              id: "1",
              name: "mylife-backup-20261221-0800.json",
              createdTime: "2026-12-21T08:00:00Z",
            },
          ],
          nextPageToken: "second-page",
        }),
      )
      .mockResolvedValueOnce(
        json({
          files: [
            {
              id: "2",
              name: "other-file.json",
              createdTime: "2026-12-21T07:00:00Z",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect((await drive.listBackups()).map((f) => f.id)).toEqual(["1"]);
    expect(fetchMock.mock.calls[0][0]).toContain("spaces=appDataFolder");
    expect(fetchMock.mock.calls[1][0]).toContain("pageToken=second-page");
  });
  it("uploads multipart/related JSON and retains the newest ten backups", async () => {
    const files = Array.from({ length: 12 }, (_, i) => ({
      id: `file-${i}`,
      name: `mylife-backup-20261221-${String(1200 - i).padStart(4, "0")}.json`,
      createdTime: new Date(
        Date.UTC(2026, 11, 21, 12, 0) - i * 60000,
      ).toISOString(),
    }));
    const calls: { url: string; options: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        calls.push({ url, options });
        return url.includes("uploadType")
          ? json({ id: "new" })
          : options.method === "DELETE"
            ? new Response(null, { status: 204 })
            : json({ files });
      }),
    );
    await drive.backupDrive();
    const upload = calls.find((c) => c.options.method === "POST")!;
    expect(
      (upload.options.headers as Record<string, string>)["Content-Type"],
    ).toMatch(/^multipart\/related; boundary=mylife_/);
    const body = await (upload.options.body as Blob).text();
    expect(body).toContain('"parents":["appDataFolder"]');
    expect(body).toContain('"schemaVersion":3');
    expect(body).not.toContain("memory-only-test-token");
    expect(
      calls
        .filter((c) => c.options.method === "DELETE")
        .map((c) => c.url.split("/").pop()),
    ).toEqual(["file-10", "file-11"]);
  });
  it("downloads first, uploads the current safety backup, then restores all records", async () => {
    const first = {
      ...base(),
      title: "보존할 곡",
      composer: "",
      status: "연습 중",
      targetBpm: 80,
    };
    await db.records("pianoPieces").add(first);
    const remote = await exportBackup();
    await db.records("pianoPieces").add({
      ...base(),
      title: "복원 전 추가 곡",
      composer: "",
      status: "연습 중",
      targetBpm: 90,
    });
    const calls: { url: string; options: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        calls.push({ url, options });
        return url.includes("alt=media")
          ? json(remote)
          : url.includes("uploadType")
            ? json({ id: "safety" })
            : json({ files: [] });
      }),
    );
    await drive.restoreDrive("chosen");
    expect(calls[0].url).toContain("chosen?alt=media");
    expect(calls[1].options.method).toBe("POST");
    expect(await (calls[1].options.body as Blob).text()).toContain(
      "복원 전 추가 곡",
    );
    expect(await db.records("pianoPieces").toArray()).toEqual([first]);
  });
  it("deduplicates simultaneous daily backups and skips another backup that day", async () => {
    await setSetting("autoBackup", "true");
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("uploadType") ? json({ id: "new" }) : json({ files: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await Promise.all([drive.autoBackup(), drive.autoBackup()])).toEqual(
      [true, true],
    );
    expect(await drive.autoBackup()).toBe(false);
    expect(
      fetchMock.mock.calls.filter(([url]) => url.includes("uploadType")),
    ).toHaveLength(1);
  });
  it("handles expired authorization without changing local records", async () => {
    const before = (await exportBackup()).tables;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    await expect(drive.backupDrive()).rejects.toThrow("401");
    expect(drive.connected()).toBe(false);
    expect((await exportBackup()).tables).toEqual(before);
  });
});
