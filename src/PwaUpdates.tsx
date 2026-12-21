import { useEffect, useRef, useState } from "react";

export default function PwaUpdates() {
  const [pending, setPending] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const applying = useRef(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let disposed = false;
    let installing: ServiceWorker | null = null;
    const changed = () => {
      if (!disposed) setPending(!!registration.current?.waiting);
    };
    const found = () => {
      installing?.removeEventListener("statechange", changed);
      installing = registration.current?.installing ?? null;
      installing?.addEventListener("statechange", changed);
      changed();
    };
    const check = () => {
      if (navigator.onLine && document.visibilityState === "visible")
        void registration.current?.update().catch(() => {});
    };
    const controlled = () => {
      if (applying.current) window.location.reload();
    };
    void navigator.serviceWorker.ready.then((reg) => {
      if (disposed) return;
      registration.current = reg;
      reg.addEventListener("updatefound", found);
      changed();
      check();
    });
    document.addEventListener("visibilitychange", check);
    navigator.serviceWorker.addEventListener("controllerchange", controlled);
    return () => {
      disposed = true;
      registration.current?.removeEventListener("updatefound", found);
      installing?.removeEventListener("statechange", changed);
      document.removeEventListener("visibilitychange", check);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        controlled,
      );
    };
  }, []);
  if (!pending) return null;
  return (
    <section className="notice" role="status">
      <p>새 버전이 준비됐어요. 작성 중인 기록을 저장한 뒤 업데이트하세요.</p>
      <button
        onClick={() => {
          if (
            registration.current?.waiting &&
            confirm(
              "저장하지 않은 입력은 사라집니다. 새 버전으로 업데이트할까요?",
            )
          ) {
            applying.current = true;
            registration.current.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        }}
      >
        앱 업데이트
      </button>
    </section>
  );
}
