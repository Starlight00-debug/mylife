import { useState } from "react";
import {
  base,
  db,
  refresh,
  remove,
  save,
  useRows,
  useSetting,
  type Device,
} from "./data";
import { shortcutUrl } from "./logic";
import { Card, Delete, Field } from "./ui";
export function DeviceFavorites() {
  const devices = useRows("deviceButtons");
  const stored = useSetting("favoriteDeviceIds");
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(stored);
    if (Array.isArray(parsed))
      ids = parsed.filter((id) => typeof id === "string");
  } catch {
    /* Older backups use the original labels. */
  }
  const favorites = ids.length
    ? ids.map((id) => devices.find((d) => d.id === id))
    : ["청소 시작", "충전대 복귀", "TV 켜기", "TV 끄기"].map((label) =>
        devices.find((d) => d.label === label),
      );
  return (
    <div className="device-grid">
      {favorites
        .filter((d): d is Device => !!d)
        .map((d) => (
          <button key={d.id} onClick={() => runDevice(d)}>
            <i>{d.icon}</i>
            {d.label}
          </button>
        ))}
    </div>
  );
}
function runDevice(d: Device) {
  window.location.href = shortcutUrl(
    d.shortcutName,
    window.location.href.split("#")[0],
  );
}
export default function Devices() {
  const devices = useRows("deviceButtons").sort((a, b) => a.order - b.order),
    [draft, setDraft] = useState<Device | null>(null),
    [editing, setEditing] = useState(false),
    [error, setError] = useState("");
  const move = async (id: string, dir: number) => {
    try {
      await db.transaction("rw", db.records("deviceButtons"), async () => {
        const current = (await db.records("deviceButtons").toArray())
          .filter((d) => !d.deletedAt)
          .sort((a, b) => a.order - b.order);
        const index = current.findIndex((d) => d.id === id),
          other = current[index + dir];
        if (index < 0 || !other) return;
        [current[index], current[index + dir]] = [
          current[index + dir],
          current[index],
        ];
        for (const [order, device] of current.entries())
          await db
            .records("deviceButtons")
            .update(device.id, { order, updatedAt: new Date().toISOString() });
      });
      refresh();
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <>
      <p className="eyebrow">A LITTLE HELP AT HOME</p>
      <h1>
        편안한 우리 집<span className="accent">.</span>
      </h1>
      <p className="subtitle">한 번의 터치로, 나를 위한 여유.</p>
      <div className="section-head">
        <h2>나의 기기</h2>
        <button className="text-button" onClick={() => setEditing(!editing)}>
          {editing ? "편집 완료" : "버튼 편집"}
        </button>
      </div>
      <p className="muted">
        아이폰 단축어로 실행합니다. 기기 상태는 표시하지 않습니다.
      </p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="device-grid">
        {devices.map((d) => (
          <button
            key={d.id}
            onClick={() => (editing ? setDraft({ ...d }) : runDevice(d))}
          >
            <i>{d.icon}</i>
            <strong>{d.label}</strong>
            <small>{editing ? "편집 →" : d.group}</small>
          </button>
        ))}
      </div>
      {editing && (
        <>
          <Card>
            <h3>버튼 순서</h3>
            {devices.map((d, i) => (
              <div className="section-head" key={d.id}>
                <span>{d.label}</span>
                <div>
                  <button
                    aria-label={`${d.label} 위로`}
                    className="text-button"
                    disabled={i === 0}
                    onClick={() => void move(d.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`${d.label} 아래로`}
                    className="text-button"
                    disabled={i === devices.length - 1}
                    onClick={() => void move(d.id, 1)}
                  >
                    ↓
                  </button>
                  <Delete onClick={() => void remove("deviceButtons", d)} />
                </div>
              </div>
            ))}
          </Card>
          <button
            className="text-button"
            onClick={() =>
              setDraft({
                ...base(),
                label: "",
                icon: "◉",
                group: "기타",
                shortcutName: "",
                order: devices.length,
              })
            }
          >
            ＋ 버튼 추가
          </button>
        </>
      )}
      {draft && (
        <Card>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await save("deviceButtons", {
                  ...draft,
                  label: draft.label.trim(),
                  shortcutName: draft.shortcutName.trim(),
                });
                setDraft(null);
              } catch (err) {
                setError(String(err));
              }
            }}
          >
            <h3>단축어 버튼 편집</h3>
            <Field label="버튼 이름">
              <input
                required
                maxLength={80}
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              />
            </Field>
            <Field label="아이콘">
              <input
                required
                maxLength={10}
                value={draft.icon}
                onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
              />
            </Field>
            <Field label="분류">
              <select
                value={draft.group}
                onChange={(e) => setDraft({ ...draft, group: e.target.value })}
              >
                {["청소기", "TV", "기타"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="연결할 단축어 이름 (완전히 같게)">
              <input
                required
                value={draft.shortcutName}
                onChange={(e) =>
                  setDraft({ ...draft, shortcutName: e.target.value })
                }
              />
            </Field>
            <div className="row">
              <button
                disabled={!draft.label.trim() || !draft.shortcutName.trim()}
              >
                버튼 저장
              </button>
              <button
                className="text-button"
                type="button"
                onClick={() => setDraft(null)}
              >
                취소
              </button>
            </div>
          </form>
        </Card>
      )}
      <Card>
        <details>
          <summary>단축어 설정 방법</summary>
          <p>
            1. 스마트싱스 앱에서 청소 시작, 충전대 복귀, TV 켜기 등 동작마다
            장면을 만드세요.
          </p>
          <p>
            2. 아이폰 단축어 앱에서 새 단축어를 만드세요. 스마트싱스가 제공하는
            장면 실행 동작을 추가하고 해당 장면을 선택하세요.
          </p>
          <p>
            3. 단축어 이름을 이 앱의 ‘연결할 단축어 이름’과 글자·공백까지 똑같이
            맞추세요.
          </p>
          <p>
            4. 단축어 앱에서 한 번 직접 실행하여 권한을 허용한 뒤, mylife 버튼을
            눌러 확인하세요. 앱 주소가 x-success로 전달됩니다. 자동 복귀가 되지
            않으면 마지막에 ‘URL 열기’로 mylife 주소를 추가하세요.
          </p>
          <p>
            기기 및 스마트싱스 버전에 따라 장면 동작 제공 여부가 다를 수
            있습니다. 단축어를 실행하는 동안 앱 전환이 일어납니다.
          </p>
        </details>
      </Card>
    </>
  );
}
