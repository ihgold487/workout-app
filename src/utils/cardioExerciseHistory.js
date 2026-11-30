import { exercisesMatch } from "./workoutHistoryLookup.js";

function completedAtMilliseconds(log) {
  const milliseconds = new Date(log?.completedAt || log?.completed_at || 0).getTime();
  return Number.isFinite(milliseconds) ? milliseconds : 0;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

export function getCardioExerciseHistory(exercise, history = []) {
  return [...history]
    .filter((log) => exercisesMatch(log?.exercise, exercise))
    .sort((left, right) => completedAtMilliseconds(right) - completedAtMilliseconds(left));
}

export function filterCardioExerciseHistory(history = [], format = "all") {
  return format === "all"
    ? history
    : history.filter((log) => log?.format === format);
}

export function summarizeRecentCardioExerciseHistory(
  history = [],
  referenceDate = new Date()
) {
  const referenceMilliseconds = new Date(referenceDate).getTime();
  const cutoffMilliseconds = Number.isFinite(referenceMilliseconds)
    ? referenceMilliseconds - 30 * 24 * 60 * 60 * 1000
    : Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentLogs = history.filter(
    (log) => completedAtMilliseconds(log) >= cutoffMilliseconds
  );

  return recentLogs.reduce(
    (summary, log) => ({
      distanceMeters:
        summary.distanceMeters + positiveNumber(log?.results?.distanceMeters),
      durationSeconds:
        summary.durationSeconds + positiveNumber(log?.results?.durationSeconds),
      sessions: summary.sessions + 1,
    }),
    { distanceMeters: 0, durationSeconds: 0, sessions: 0 }
  );
}
