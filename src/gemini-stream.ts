export type GeminiChunk = {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
  promptFeedback?: { blockReason?: string };
};

export class IncompleteGeminiStream extends Error {}
export class InvalidGeminiStream extends Error {}

export async function readGeminiStream(
  body: ReadableStream<Uint8Array>,
  onChunk: (chunk: GeminiChunk) => void,
  onBytes: () => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let frame: string[] = [];
  let finished = false;
  const emit = () => {
    if (!frame.length) return;
    const data = frame.join("\n");
    frame = [];
    if (data === "[DONE]") return;
    let chunk: GeminiChunk;
    try {
      chunk = JSON.parse(data);
      if (!chunk || typeof chunk !== "object" || Array.isArray(chunk))
        throw new Error();
    } catch {
      throw new InvalidGeminiStream();
    }
    onChunk(chunk);
    finished ||= Boolean(
      chunk.candidates?.[0]?.finishReason || chunk.promptFeedback?.blockReason,
    );
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (value?.byteLength) onBytes();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      if (done && pending) lines.push(pending);
      for (const raw of lines) {
        const line = raw.replace(/\r$/, "");
        if (!line) emit();
        else if (line.startsWith("data:"))
          frame.push(line.slice(5).replace(/^ /, ""));
      }
      if (done) break;
    }
    emit();
    if (!finished) throw new IncompleteGeminiStream();
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
