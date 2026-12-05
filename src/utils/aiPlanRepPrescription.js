export const DEFAULT_AI_PLAN_REP_TOLERANCE = 2;

// AI drafts from before explicit lower bounds were required relied on this
// documented fallback. Materialize it at import time so downstream storage
// cannot mistake an omitted lower bound for an intentionally fixed target.
export function getImportedAiPlanMinimumReps(value, upperReps) {
  const maximumReps = Number(upperReps);

  if (!Number.isFinite(maximumReps) || maximumReps < 1) {
    return null;
  }

  const minimumReps = Number(value);

  if (Number.isFinite(minimumReps) && minimumReps >= 1) {
    return Math.min(minimumReps, maximumReps);
  }

  return Math.max(1, maximumReps - DEFAULT_AI_PLAN_REP_TOLERANCE);
}
