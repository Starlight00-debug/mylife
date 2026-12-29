export function normalizeNumberText(
  text: string,
  integer = false,
  signed = false,
): string | null {
  if (
    !(
      integer
        ? signed
          ? /^-?\d*$/
          : /^\d*$/
        : signed
          ? /^-?\d*(\.\d*)?$/
          : /^\d*(\.\d*)?$/
    ).test(text)
  )
    return null;
  return text.replace(/^(-?)0+(?=\d)/, "$1").replace(/^(-?)\./, "$10.");
}
export const completedSetNeedsReps = (row: { done: boolean; reps: number }) =>
  row.done && !(row.reps > 0);
