import { useState, useEffect, useRef } from "react";
import { liveQuery } from "dexie";
import {
  GeminiError,
  grantAiConsent,
  useAiConsent,
  useGeminiApiKey,
} from "./ai";
import { db, type MealItem } from "./data";
import GeminiSettings from "./GeminiSettings";
import { preparePhoto, analyzePhoto } from "./meal-photo";

export function Preview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return url ? (
    <img
      src={url}
      alt="식단 사진"
      style={{
        width: "100%",
        maxHeight: 200,
        objectFit: "contain",
        borderRadius: 12,
      }}
    />
  ) : null;
}
export function SavedPhoto({ id }: { id: string }) {
  const [blob, setBlob] = useState<Blob>();
  useEffect(() => {
    const sub = liveQuery(() => db.mealPhotosTable().get(id)).subscribe((row) =>
      setBlob(row?.blob),
    );
    return () => sub.unsubscribe();
  }, [id]);
  return blob ? (
    <div>
      <Preview blob={blob} />
      <button
        type="button"
        className="text-button"
        onClick={() => void db.mealPhotosTable().delete(id)}
      >
        사진만 삭제
      </button>
    </div>
  ) : null;
}
export default function MealPhoto({
  review,
}: {
  review: (items: MealItem[], memo: string, blob: Blob) => void;
}) {
  const camera = useRef<HTMLInputElement>(null),
    album = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] =
    useState<Awaited<ReturnType<typeof preparePhoto>>>();
  const [memo, setMemo] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [settings, setSettings] = useState(false);
  const consent = useAiConsent("meal"),
    key = useGeminiApiKey();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    setPhoto(undefined);
    try {
      setPhoto(await preparePhoto(file));
    } catch {
      setError(
        "사진을 읽지 못했습니다. 다른 사진을 고르거나 직접 입력해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  const analyzingRef = useRef(false);
  async function analyze() {
    if (!photo || busy || analyzingRef.current) return;
    analyzingRef.current = true;
    setBusy(true);
    try {
      const items = await analyzePhoto(photo.upload, memo);
      if (!active.current) return;
      if (items.length) review(items, memo, photo.thumbnail);
      else
        setError(
          "음식을 찾지 못했습니다. 다른 사진을 선택하거나 직접 입력해 주세요.",
        );
    } catch (e) {
      setError(
        e instanceof GeminiError
          ? e.message
          : "분석할 수 없습니다. 다시 시도해 주세요.",
      );
    } finally {
      analyzingRef.current = false;
      setBusy(false);
    }
  }
  return (
    <div>
      <input
        hidden
        ref={camera}
        aria-label="카메라 촬영"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void pick(e.currentTarget)}
      />
      <input
        hidden
        ref={album}
        aria-label="앨범 사진"
        type="file"
        accept="image/*"
        onChange={(e) => void pick(e.currentTarget)}
      />
      <div className="split">
        <button
          disabled={busy}
          type="button"
          onClick={() => camera.current?.click()}
        >
          사진 찍기
        </button>
        <button
          disabled={busy}
          type="button"
          onClick={() => album.current?.click()}
        >
          앨범 선택
        </button>
      </div>
      {busy && <p role="status">사진 처리 중…</p>}
      {error && <p role="alert">{error}</p>}
      {photo && (
        <>
          <Preview blob={photo.thumbnail} />
          <label>
            사진 설명 (선택)
            <input
              disabled={busy}
              value={memo}
              maxLength={200}
              placeholder="밥 반 공기만 먹음"
              onChange={(e) => setMemo(e.target.value)}
            />
          </label>
          {!key && (
            <p>
              Gemini API 키가 없습니다. 설정에서 키를 저장하거나 직접 입력해
              주세요.
            </p>
          )}
          <button
            className="text-button"
            type="button"
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            Gemini 설정 {settings ? "닫기" : "바로가기"}
          </button>
          {settings && <GeminiSettings />}
          {!consent && (
            <>
              <p>
                분석할 때 식단 사진과 설명이 Google로 전송됩니다. 무료 사용 시
                Google 제품 개선에 쓰일 수 있습니다.
              </p>
              <button
                type="button"
                onClick={() =>
                  void grantAiConsent("meal").catch(() =>
                    setError("동의를 저장하지 못했습니다."),
                  )
                }
              >
                식단 사진 전송에 동의
              </button>
            </>
          )}
          <p className="muted">
            저장한 사진은 이 기기에만 최근 60장까지 남습니다.
          </p>
          <div className="row">
            <button
              type="button"
              disabled={!consent || !key || busy}
              onClick={() => void analyze()}
            >
              {error ? "다시 시도" : "사진 분석"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => review([], memo, photo.thumbnail)}
            >
              직접 입력으로 전환
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPhoto(undefined);
                setMemo("");
                setError("");
              }}
            >
              사진 취소
            </button>
          </div>
        </>
      )}
    </div>
  );
}
