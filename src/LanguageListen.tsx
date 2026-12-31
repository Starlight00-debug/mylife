import { useEffect, useState } from "react";
import type { JaSpeechEntry } from "./lang-data/types";

export function Listen({
  text,
  lang = "ja",
}: {
  text: string;
  lang?: "ja" | "en";
}) {
  const [error, setError] = useState("");
  useEffect(() => () => window.speechSynthesis?.cancel(), [text]);
  function speak(rate: number) {
    const synth = window.speechSynthesis;
    const locale = lang === "ja" ? "ja-JP" : "en-US";
    const voice = synth
      ?.getVoices()
      .find(
        (v) =>
          v.localService &&
          v.lang.replace("_", "-").toLowerCase() === locale.toLowerCase(),
      );
    if (!voice || !window.SpeechSynthesisUtterance) {
      setError(
        "기기에서 " +
          (lang === "ja" ? "일본어" : "미국 영어") +
          " 음성을 찾지 못했어요. 기기 설정에서 음성을 다운로드한 뒤 다시 시도하세요.",
      );
      return;
    }
    synth.cancel();
    setError("");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = locale;
    utterance.rate = rate;
    utterance.onerror = (e) => {
      if (!["canceled", "interrupted"].includes(e.error))
        setError("재생하지 못했어요. 기기 음성 설정을 확인하세요.");
    };
    synth.speak(utterance);
  }
  return (
    <>
      <div className="split">
        <button onClick={() => speak(1)}>▶ 듣기</button>
        <button className="quiet" onClick={() => speak(0.7)}>
          느리게 듣기
        </button>
      </div>
      {error && <p role="status">{error}</p>}
    </>
  );
}

export function Translation({
  entry,
  hide,
}: {
  entry: JaSpeechEntry;
  hide: boolean;
}) {
  return (
    <>
      {!hide && <p className="pronunciation">{entry.koreanReading}</p>}
      <p lang="ja">{entry.reading}</p>
      <strong lang="ja">{entry.text}</strong>
      <p>{entry.meaning}</p>
    </>
  );
}
