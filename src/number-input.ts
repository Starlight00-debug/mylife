export function normalizeNumberText(
  text: string,
  integer = false,
  signed = false,
): string | null {
  // Integer fields drop everything after the point. The point stays in the
  // draft so that digits typed after it are not joined to the whole number.
  const draft = integer ? text.replace(/\.[\d.]*$/, ".") : text;
  if (!(signed ? /^-?\d*(\.\d*)?$/ : /^\d*(\.\d*)?$/).test(draft)) return null;
  return draft.replace(/^(-?)0+(?=\d)/, "$1").replace(/^(-?)\./, "$10.");
}
export const completedSetNeedsReps = (row: { done: boolean; reps: number }) =>
  row.done && !(row.reps > 0);
