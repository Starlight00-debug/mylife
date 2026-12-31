import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children as ReactElement<{ id: string }>, { id })}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Chart({
  data,
  label,
  digits = 1,
}: {
  data: [string, number][];
  label: string;
  digits?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d[1]));
  return (
    <div className="chart" role="img" aria-label={label}>
      {data.length ? (
        data.map(([x, y]) => (
          <div className="bar-row" key={x}>
            <span>{x}</span>
            <div>
              <i style={{ width: `${Math.max((y / max) * 100, 1)}%` }} />
            </div>
            <b>{Math.round(y * 10 ** digits) / 10 ** digits}</b>
          </div>
        ))
      ) : (
        <Empty>기록을 쌓으면 추이를 보여드려요.</Empty>
      )}
    </div>
  );
}
export function Delete({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="text-button danger"
      onClick={() => {
        if (confirm("이 기록을 삭제할까요?")) onClick();
      }}
    >
      삭제
    </button>
  );
}
