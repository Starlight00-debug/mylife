type QuotaKind = "day" | "minute" | "unknown";
export type GeminiQuota = { kind: QuotaKind; until?: number };
const STORAGE_KEY = "mylife.gemini.quota";
const pacificDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  dateStyle: "short",
});

function nextPacificMidnight(now: number) {
  const today = pacificDate.format(now);
  let low = Math.floor(now / 1000);
  let high = low + 26 * 60 * 60;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (pacificDate.format(middle * 1000) === today) low = middle;
    else high = middle;
  }
  return high * 1000;
}

export function readGeminiQuota(body: string, now = Date.now()): GeminiQuota {
  let details: unknown;
  try {
    details = JSON.parse(body)?.error?.details;
  } catch {
    return { kind: "unknown" };
  }
  if (!Array.isArray(details)) return { kind: "unknown" };
  const types = details
    .flatMap((detail) =>
      typeof detail?.["@type"] === "string" &&
      detail["@type"].endsWith("/google.rpc.QuotaFailure") &&
      Array.isArray(detail.violations)
        ? detail.violations.map(
            (violation: { quotaId?: unknown; quotaMetric?: unknown } | null) =>
              [violation?.quotaId, violation?.quotaMetric]
                .filter((value) => typeof value === "string")
                .join(" "),
          )
        : [],
    )
    .join(" ");
  const isDay = /per[_-]?day|daily|\brpd\b/i.test(types);
  const isMinute = /per[_-]?minute|\brpm\b|\btpm\b/i.test(types);
  if (isDay) return { kind: "day", until: nextPacificMidnight(now) };
  const retry = details.find(
    (detail) =>
      typeof detail?.["@type"] === "string" &&
      detail["@type"].endsWith("/google.rpc.RetryInfo"),
  );
  const delay =
    typeof retry?.retryDelay === "string" &&
    /^\d+(?:\.\d{1,9})?s$/.test(retry.retryDelay)
      ? Number(retry.retryDelay.slice(0, -1))
      : 0;
  const kind = isMinute ? "minute" : "unknown";
  const waitMs =
    delay > 0 ? Math.min(delay, 86400) * 1000 : isMinute ? 60000 : 0;
  return waitMs ? { kind, until: now + waitMs } : { kind };
}

function readQuotaStorage(): Record<string, GeminiQuota> {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (value && typeof value === "object" && !Array.isArray(value))
      return value;
  } catch {
    /* Storage may be unavailable. */
  }
  return {};
}

export function activeGeminiQuotas(now = Date.now()) {
  return Object.fromEntries(
    Object.entries(readQuotaStorage()).filter(
      ([, item]) =>
        typeof item?.until === "number" &&
        item.until > now &&
        ["day", "minute", "unknown"].includes(item.kind),
    ),
  );
}

export function saveGeminiQuota(model: string, quota: GeminiQuota) {
  if (!quota.until) return;
  const active = activeGeminiQuotas();
  if ((active[model]?.until ?? 0) >= quota.until) return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...active, [model]: quota }),
    );
  } catch {
    /* Storage may be unavailable. */
  }
}

export function clearGeminiQuotas() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* Storage may be unavailable. */
  }
}

export function describeGeminiQuota(model: string, quota: GeminiQuota) {
  const reason =
    quota.kind === "day"
      ? "하루 한도"
      : quota.kind === "minute"
        ? "분당 한도"
        : "사용 한도";
  const localReset = quota.until
    ? new Intl.DateTimeFormat("ko-KR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(quota.until)
    : "";
  return `${model} ${reason}${localReset ? ` · ${localReset}부터 다시 시도` : " · 다시 사용할 수 있는 시각 정보 없음"}`;
}
