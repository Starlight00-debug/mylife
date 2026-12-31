import { useState } from "react";
import { Card, Field } from "./ui";
import {
  clearGeminiApiKey,
  GEMINI_KEY_PAGE_URL,
  GEMINI_MODEL_PRESETS,
  saveGeminiApiKey,
  setGeminiModel,
  useGeminiApiKey,
  useGeminiModel,
  verifyGeminiApiKey,
} from "./ai";
export default function GeminiSettings() {
  const savedModel = useGeminiModel(),
    savedGeminiKey = useGeminiApiKey();
  const presetIds: string[] = GEMINI_MODEL_PRESETS.map((p) => p.id);
  const [geminiKeyInput, setGeminiKeyInput] = useState(""),
    [customModelMode, setCustomModelMode] = useState(false),
    [customModelInput, setCustomModelInput] = useState(""),
    [geminiMessage, setGeminiMessage] = useState(""),
    [geminiBusy, setGeminiBusy] = useState(false);
  const isPresetModel = presetIds.includes(savedModel);
  const showCustomModel = customModelMode || !isPresetModel;
  return (
    <Card>
      <h2>Gemini 설정</h2>
      <p>
        식단 사진, 피아노 녹음, 언어 연습은 같은 Gemini API 키를 사용하며 전송
        동의는 각각 받습니다. API 키는 이 기기에만 보관되며 백업과 내보내기에 포함되지
        않습니다.
      </p>
      <p className="muted">
        {savedGeminiKey
          ? "✓ API 키가 이 기기에 저장되어 있습니다."
          : "아직 API 키가 저장되지 않았습니다."}
      </p>
      <Field label="Gemini API 키">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            savedGeminiKey
              ? "저장됨 (새 키로 바꾸려면 입력)"
              : "API 키 붙여넣기"
          }
          value={geminiKeyInput}
          onChange={(e) => setGeminiKeyInput(e.target.value)}
        />
      </Field>
      <div className="row">
        <button
          type="button"
          disabled={geminiBusy || !geminiKeyInput.trim()}
          onClick={() => {
            const value = geminiKeyInput.trim();
            if (!value) return;
            setGeminiBusy(true);
            setGeminiMessage("");
            void saveGeminiApiKey(value)
              .then(() => {
                setGeminiKeyInput("");
                setGeminiMessage("API 키를 이 기기에 저장했습니다.");
              })
              .catch(() => setGeminiMessage("API 키를 저장하지 못했습니다."))
              .finally(() => setGeminiBusy(false));
          }}
        >
          키 저장
        </button>
        <button
          type="button"
          className="text-button"
          disabled={geminiBusy || (!geminiKeyInput.trim() && !savedGeminiKey)}
          onClick={() => {
            const keyToTest = geminiKeyInput.trim() || savedGeminiKey;
            setGeminiBusy(true);
            setGeminiMessage("");
            void verifyGeminiApiKey(keyToTest)
              .then(() => setGeminiMessage("✓ Gemini 연결을 확인했습니다."))
              .catch((e) =>
                setGeminiMessage(
                  e instanceof Error
                    ? e.message
                    : "Gemini 연결을 확인하지 못했습니다.",
                ),
              )
              .finally(() => setGeminiBusy(false));
          }}
        >
          연결 확인
        </button>
        {savedGeminiKey && (
          <button
            type="button"
            className="text-button danger"
            disabled={geminiBusy}
            onClick={() => {
              setGeminiBusy(true);
              setGeminiMessage("");
              void clearGeminiApiKey()
                .then(() => {
                  setGeminiKeyInput("");
                  setGeminiMessage("저장된 API 키를 삭제했습니다.");
                })
                .catch(() => setGeminiMessage("API 키를 삭제하지 못했습니다."))
                .finally(() => setGeminiBusy(false));
            }}
          >
            키 삭제
          </button>
        )}
      </div>
      <p className="muted">
        <a href={GEMINI_KEY_PAGE_URL} target="_blank" rel="noopener noreferrer">
          Google AI Studio에서 API 키 발급받기 ↗
        </a>
      </p>
      <Field label="Gemini 모델">
        <select
          value={showCustomModel ? "__custom__" : savedModel}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "__custom__") {
              setCustomModelMode(true);
              setCustomModelInput(isPresetModel ? "" : savedModel);
            } else {
              setCustomModelMode(false);
              void setGeminiModel(v);
              setGeminiMessage(`모델을 ${v}(으)로 변경했습니다.`);
            }
          }}
        >
          {GEMINI_MODEL_PRESETS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
          <option value="__custom__">직접 입력</option>
        </select>
      </Field>
      {showCustomModel && (
        <div className="row">
          <Field label="모델 ID 직접 입력">
            <input
              placeholder="예: gemini-helium"
              value={customModelInput || (!isPresetModel ? savedModel : "")}
              onChange={(e) => setCustomModelInput(e.target.value)}
            />
          </Field>
          <button
            type="button"
            disabled={!customModelInput.trim()}
            onClick={() => {
              const next = customModelInput.trim();
              if (!next) return;
              void setGeminiModel(next);
              setGeminiMessage(`모델을 ${next}(으)로 저장했습니다.`);
            }}
          >
            모델 저장
          </button>
        </div>
      )}
      {geminiMessage && (
        <p role="status" className="notice">
          {geminiMessage}
        </p>
      )}
    </Card>
  );
}
