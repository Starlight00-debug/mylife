import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { normalizeNumberText } from "./number-input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value"> & {
  value: number | string;
  emptyZero?: boolean;
  restoreEmpty?: boolean;
  signed?: boolean;
};
export default function NumberInput({
  value,
  emptyZero = false,
  restoreEmpty = false,
  signed = false,
  step,
  min,
  max,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: Props) {
  const [raw, setRaw] = useState(() =>
    emptyZero && Number(value) === 0 ? "" : String(value),
  );
  const input = useRef<HTMLInputElement>(null);
  const previousValue = useRef(value);
  const firstTap = useRef(false),
    frame = useRef(0);
  const replaceOnEdit = useRef(false);
  const cancel = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  };
  const select = (element: HTMLInputElement) => {
    cancel();
    replaceOnEdit.current = true;
    element.select();
    const text = element.value;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (document.activeElement === element && element.value === text)
        element.select();
    });
  };
  useEffect(() => {
    if (Object.is(previousValue.current, value)) return;
    previousValue.current = value;
    // Async setting writes can echo older digits while typing. Keep the active
    // text draft until blur; synchronize external values while not editing.
    if (document.activeElement !== input.current) setRaw(String(value));
  }, [value]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    const n = Number(raw);
    const error =
      raw === ""
        ? ""
        : !Number.isFinite(n)
          ? "숫자를 입력하세요"
          : min !== undefined && n < Number(min)
            ? `${min} 이상 입력하세요`
            : max !== undefined && n > Number(max)
              ? `${max} 이하 입력하세요`
              : "";
    input.current?.setCustomValidity(error);
  }, [raw, min, max]);
  return (
    <input
      {...props}
      ref={input}
      type="text"
      inputMode={step === "any" ? "decimal" : "numeric"}
      placeholder={props.placeholder ?? "0"}
      value={raw}
      onPointerDown={(event) => {
        cancel();
        firstTap.current = document.activeElement !== event.currentTarget;
        replaceOnEdit.current = firstTap.current;
      }}
      onPointerCancel={() => {
        firstTap.current = false;
        replaceOnEdit.current = false;
        cancel();
      }}
      onFocus={(event) => {
        select(event.currentTarget);
        onFocus?.(event);
      }}
      onClick={(event) => {
        if (firstTap.current) {
          firstTap.current = false;
          select(event.currentTarget);
        }
      }}
      onChange={(event) => {
        cancel();
        firstTap.current = false;
        replaceOnEdit.current = false;
        const integer = step !== "any";
        const next = normalizeNumberText(event.target.value, integer, signed);
        if (next === null) return;
        setRaw(next);
        event.target.value = integer ? next.replace(/\.$/, "") : next;
        onChange?.(event);
      }}
      onKeyDown={(event) => {
        if (replaceOnEdit.current) event.currentTarget.select();
        replaceOnEdit.current = false;
        cancel();
        onKeyDown?.(event);
      }}
      onBeforeInput={(event) => {
        // Mobile first input can arrive without keydown after touch selection.
        if (replaceOnEdit.current) {
          event.currentTarget.select();
          replaceOnEdit.current = false;
          cancel();
        }
      }}
      onBlur={(event) => {
        cancel();
        firstTap.current = false;
        replaceOnEdit.current = false;
        if (restoreEmpty && raw === "") setRaw(String(value));
        else if (step !== "any") setRaw(raw.replace(/\.$/, ""));
        onBlur?.(event);
      }}
    />
  );
}
