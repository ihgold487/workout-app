export const DEFAULT_DELOAD_RIR = "5";
export const DEFAULT_DELOAD_SETS = "2";

export function isCustomDeloadPrescription(week) {
  return Boolean(
    week?.isDeload &&
      (String(week.sets) !== DEFAULT_DELOAD_SETS ||
        String(week.rir) !== DEFAULT_DELOAD_RIR)
  );
}
