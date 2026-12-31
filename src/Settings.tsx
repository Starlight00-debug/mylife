import GeminiSettings from "./GeminiSettings";
import NumberInput from "./NumberInput";
import Dexie from "dexie";
import { useEffect, useState } from "react";
import { db, setSetting, today, useSetting } from "./data";
import { download, exportBackup, importBackup, parseBackup } from "./backup";
import {
  autoBackup,
  prepareGoogle,
  backupDrive,
  clientId,
  connect,
  connected,
  disconnect,
  listBackups,
  restoreDrive,
  type DriveFile,
} from "./drive";
import { Card, Field } from "./ui";
import MealGoalSettings from "./MealGoalSettings";
export default function Settings() {
  const unit = useSetting("unit", "kg"),
    rest = useSetting("rest", "90"),
    week = useSetting("week", "1"),
    auto = useSetting("autoBackup", "false"),
    last = useSetting("lastBackup");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [online, setOnline] = useState(connected()),
    [files, setFiles] = useState<DriveFile[]>([]),
    [recovery, setRecovery] = useState<
      { id: number; createdAt: string; json: string }[]
    >([]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setOnline(connected());
    }
  };
  useEffect(() => {
    let active = true;
    void prepareGoogle().catch(() => {});
    const attempt = async () => {
      if (document.visibilityState !== "visible") return;
      if (
        clientId &&
        (await db
          .records("settings")
          .where("key")
          .equals("autoBackup")
          .first()
          .then((s) => s?.value === "true"))
      ) {
        try {
          await autoBackup();
          if (active) {
            setOnline(connected());
            setFiles(await listBackups());
            setMessage("자동 백업 확인을 마쳤습니다.");
          }
        } catch {
          if (active)
            setMessage(
              "자동 백업에 Google 재연결이 필요합니다. 연결 후 다시 시도하세요.",
            );
        }
      }
    };
    const onVisible = () => {
      void attempt();
    };
    void attempt();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      active = false;
    };
  }, []);
  const recoveries = async () => {
    const d = new Dexie(`${db.name}-recovery`);
    d.version(1).stores({ snapshots: "++id,createdAt" });
    try {
      setRecovery(await d.table("snapshots").reverse().toArray());
    } finally {
      d.close();
    }
  };
  return (
    <>
      <p className="eyebrow">MAKE IT YOURS</p>
      <h1>
        설정과 백업<span className="accent">.</span>
      </h1>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <Card>
        <h2>내 기록, 안전하게</h2>
        <p>기록은 이 기기에 저장됩니다. 정기적으로 백업해 주세요.</p>
        <p className="muted">
          마지막 백업:{" "}
          {last ? new Date(last).toLocaleString("ko-KR") : "아직 없음"}
        </p>
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const b = await exportBackup();
              download(JSON.stringify(b, null, 2), `mylife-${today()}.json`);
              await setSetting("lastBackup", new Date().toISOString());
              setMessage(
                "JSON 파일을 만들었습니다. 다운로드한 파일을 안전한 곳에 보관해 주세요.",
              );
            })
          }
        >
          JSON 내보내기
        </button>
        <Field label="JSON 가져오기 (현재 기록 덮어쓰기)">
          <input
            disabled={busy}
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              void run(async () => {
                const text = await f.text();
                parseBackup(text);
                if (
                  confirm(
                    "현재 기록을 안전 백업한 뒤 파일 내용으로 덮어쓸까요?",
                  )
                ) {
                  await importBackup(text);
                  setMessage(
                    "파일에서 복원했습니다. 이전 기록은 복원 전 안전 백업에 보관했습니다.",
                  );
                }
              });
            }}
          />
        </Field>
        <details>
          <summary onClick={() => void recoveries()}>복원 전 안전 백업</summary>
          <p className="muted">
            이 브라우저에만 보관됩니다. 전체 사이트 데이터를 지우면 함께
            삭제됩니다.
          </p>
          {recovery.length === 0 && (
            <p className="muted">안전 백업이 아직 없습니다.</p>
          )}
          {recovery.map((r) => (
            <div key={r.id}>
              <p>{new Date(r.createdAt).toLocaleString("ko-KR")}</p>
              <button
                className="text-button"
                onClick={() => download(r.json, `mylife-recovery-${r.id}.json`)}
              >
                파일로 받기
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (confirm("이 안전 백업으로 현재 기록을 덮어쓸까요?")) {
                      await importBackup(r.json);
                      await recoveries();
                      setMessage("안전 백업에서 복원했습니다.");
                    }
                  })
                }
              >
                복원
              </button>
            </div>
          ))}
        </details>
      </Card>
      <Card>
        <h2>구글 드라이브</h2>
        {!clientId ? (
          <>
            <p className="notice">구글 클라이언트 ID가 설정되지 않음</p>
            <p>
              오너가 OAuth 웹 클라이언트를 만들고, 빌드 환경의
              VITE_GOOGLE_CLIENT_ID를 설정해야 사용할 수 있어요. JSON 백업과
              나머지 기록 기능은 그대로 사용할 수 있습니다.
            </p>
          </>
        ) : (
          <>
            <p>{online ? "✓ Google에 연결됨" : "Google 연결이 필요합니다"}</p>
            <div className="row">
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await connect();
                    setFiles(await listBackups());
                    await autoBackup();
                    setMessage("Google에 연결했습니다.");
                  })
                }
              >
                {online ? "다시 연결" : "Google 연결"}
              </button>
              {online && (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await disconnect();
                      setFiles([]);
                      setMessage("연결을 해제했습니다.");
                    })
                  }
                >
                  연결 해제
                </button>
              )}
            </div>
            <button
              className="text-button"
              disabled={busy || !online}
              onClick={() =>
                void run(async () => {
                  await backupDrive();
                  setFiles(await listBackups());
                  setMessage("Drive 백업을 완료했습니다.");
                })
              }
            >
              지금 백업
            </button>
            <button
              className="text-button"
              disabled={busy || !online}
              onClick={() =>
                void run(async () => setFiles(await listBackups()))
              }
            >
              백업 목록 새로고침
            </button>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={auto === "true"}
                onChange={(e) =>
                  void setSetting("autoBackup", String(e.target.checked))
                }
              />
              앱 열 때 하루 한 번 자동 백업
            </label>
            <p className="muted">
              앱을 열 때 Google 연결을 시도합니다. 브라우저 인증 정책이나 토큰
              만료로 재연결이 필요하면 안내합니다. 인증 토큰은 메모리에만
              보관합니다.
            </p>
            {files.map((f) => (
              <div className="timeline" key={f.id}>
                <p>
                  {f.name}
                  <br />
                  {new Date(f.createdTime).toLocaleString("ko-KR")}
                </p>
                <button
                  disabled={busy}
                  className="text-button"
                  onClick={() =>
                    void run(async () => {
                      if (
                        confirm(
                          "현재 기록을 Drive에 먼저 백업한 뒤 선택한 백업으로 덮어쓸까요?",
                        )
                      ) {
                        await restoreDrive(f.id);
                        setFiles(await listBackups());
                        setMessage("Drive에서 복원했습니다.");
                      }
                    })
                  }
                >
                  이 백업으로 복원
                </button>
              </div>
            ))}
          </>
        )}
      </Card>
      <Card>
        <h2>기록 설정</h2>
        <Field label="무게 단위">
          <select
            value={unit}
            onChange={(e) => void setSetting("unit", e.target.value)}
          >
            <option>kg</option>
            <option>lb</option>
          </select>
        </Field>
        <Field label="기본 휴식 (초)">
          <NumberInput
            restoreEmpty

            min="1"
            max="3600"
            value={rest}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n <= 3600) void setSetting("rest", e.target.value);
            }}
          />
        </Field>
        <Field label="한 주의 시작">
          <select
            value={week}
            onChange={(e) => void setSetting("week", e.target.value)}
          >
            <option value="1">월요일</option>
            <option value="0">일요일</option>
          </select>
        </Field>
      </Card>
      <MealGoalSettings />
      <GeminiSettings />
      <Card>
        <h2>아이폰에 설치하기</h2>
        <p>
          HTTPS 주소를 Safari에서 연 뒤 공유 → ‘홈 화면에 추가’를 선택하세요. 한
          번 온라인으로 연 뒤에는 오프라인에서도 기록할 수 있습니다.
        </p>
        <p className="muted">
          저장 공간 확보나 앱 삭제로 기록이 지워질 수 있습니다. JSON과 Drive
          백업을 함께 활용하세요.
        </p>
      </Card>
      <footer className="settings-credit" aria-label="제작 정보">
        <p>Crafted in Orca, with Claude</p>
        <p>mylife · since December 2026</p>
      </footer>
    </>
  );
}
