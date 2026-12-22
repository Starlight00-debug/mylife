import { exportBackup, importBackup, parseBackup } from "./backup";
import { setSetting, setting, today } from "./data";
export const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
  string | undefined;
const scope = "https://www.googleapis.com/auth/drive.appdata";
type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  error?: string;
};
type TokenClient = {
  requestAccessToken: (options: { prompt: string }) => void;
};
type GIS = {
  accounts: {
    oauth2: {
      initTokenClient: (options: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback: (r: TokenResponse) => void;
        error_callback: (e: { type: string }) => void;
      }) => TokenClient;
      revoke: (token: string, done: () => void) => void;
    };
  };
};
declare global {
  interface Window {
    google?: GIS;
  }
}
let accessToken = "",
  expiresAt = 0,
  loading: Promise<void> | null = null;
export function connected() {
  return !!accessToken && Date.now() < expiresAt;
}
function loadGIS() {
  if (window.google) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    const timeout = setTimeout(
      () =>
        reject(
          new Error(
            "Google 연결 시간이 초과되었습니다. 네트워크를 확인하세요.",
          ),
        ),
      15000,
    );
    s.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    s.onerror = () => {
      clearTimeout(timeout);
      reject(
        new Error(
          "Google 인증을 불러오지 못했습니다. 인터넷 연결을 확인하세요.",
        ),
      );
    };
    document.head.append(s);
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
export async function prepareGoogle() {
  if (clientId) await loadGIS();
}
export async function connect(silent = false) {
  if (!clientId) throw new Error("구글 클라이언트 ID가 설정되지 않음");
  await loadGIS();
  await new Promise<void>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope,
      include_granted_scopes: false,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new Error(r.error ?? "인증 실패"));
          return;
        }
        accessToken = r.access_token;
        expiresAt = Date.now() + (r.expires_in ?? 3600) * 1000 - 60000;
        resolve();
      },
      error_callback: (e) =>
        reject(
          new Error(
            `Google 연결을 완료하지 못했습니다 (${e.type}). 연결 버튼으로 다시 시도하세요.`,
          ),
        ),
    });
    client.requestAccessToken({ prompt: silent ? "" : "consent" });
  });
  await setSetting("driveConnected", "true");
}
export async function disconnect() {
  if (accessToken) window.google?.accounts.oauth2.revoke(accessToken, () => {});
  accessToken = "";
  expiresAt = 0;
  await setSetting("driveConnected", "false");
}
async function request(path: string, options: RequestInit = {}) {
  if (!connected())
    throw new Error("Google 연결이 만료되었습니다. 다시 연결해 주세요.");
  const response = await fetch(path, {
    ...options,
    headers: { Authorization: `Bearer ${accessToken}`, ...options.headers },
  });
  if (!response.ok) {
    if (response.status === 401) {
      accessToken = "";
      expiresAt = 0;
    }
    throw new Error(
      `Drive 요청 실패 (${response.status}). 다시 연결하거나 인터넷 상태를 확인하세요.`,
    );
  }
  return response;
}
export interface DriveFile {
  id: string;
  name: string;
  createdTime: string;
}
export async function listBackups() {
  const files: DriveFile[] = [];
  let page = "";
  do {
    const params = new URLSearchParams({
      spaces: "appDataFolder",
      q: "trashed = false and name contains 'mylife-backup-'",
      fields: "nextPageToken,files(id,name,createdTime)",
      orderBy: "createdTime desc",
      pageSize: "100",
    });
    if (page) params.set("pageToken", page);
    const result = await (
      await request(`https://www.googleapis.com/drive/v3/files?${params}`)
    ).json();
    files.push(...result.files);
    page = result.nextPageToken ?? "";
  } while (page);
  return files
    .filter((f) => /^mylife-backup-\d{8}-\d{4}\.json$/.test(f.name))
    .sort((a, b) => b.createdTime.localeCompare(a.createdTime));
}
export async function backupDrive() {
  const backup = await exportBackup(),
    d = new Date(),
    pad = (n: number) => String(n).padStart(2, "0"),
    name = `mylife-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`,
    boundary = `mylife_${crypto.randomUUID()}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify({ name, parents: ["appDataFolder"] }),
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`,
    JSON.stringify(backup),
    `\r\n--${boundary}--`,
  ]);
  await request(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    },
  );
  await setSetting("lastBackup", d.toISOString());
  await setSetting("lastDriveBackup", d.toISOString());
  for (const file of (await listBackups()).slice(10))
    await request(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`,
      { method: "DELETE" },
    );
  return name;
}
export async function restoreDrive(id: string) {
  const text = await (
    await request(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
    )
  ).text();
  parseBackup(text);
  await backupDrive();
  await importBackup(text);
}
let autoPending: Promise<boolean> | null = null;
export function autoBackup() {
  autoPending ??= performAutoBackup().finally(() => {
    autoPending = null;
  });
  return autoPending;
}
async function performAutoBackup() {
  if ((await setting("autoBackup")) !== "true") return false;
  const last = await setting("lastDriveBackup");
  if (
    last &&
    new Date(last).toLocaleDateString("en-CA") ===
      new Date().toLocaleDateString("en-CA")
  )
    return false;
  if (!connected()) await connect(true);
  await backupDrive();
  await setSetting("autoBackupDay", today());
  return true;
}
