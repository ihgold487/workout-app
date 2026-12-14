export const SYSTOLIC_RANGE = { min: 50, max: 250 };
export const DIASTOLIC_RANGE = { min: 30, max: 150 };
export const PULSE_RANGE = { min: 30, max: 240 };

export function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function normalizeBloodPressureReadings(readings = []) {
  return readings
    .map((reading) => ({
      diastolic: Number(reading?.diastolic),
      pulse: Number(reading?.pulse),
      systolic: Number(reading?.systolic),
    }))
    .filter(
      ({ diastolic, pulse, systolic }) =>
        Number.isInteger(systolic) &&
        Number.isInteger(diastolic) &&
        Number.isInteger(pulse) &&
        systolic >= SYSTOLIC_RANGE.min &&
        systolic <= SYSTOLIC_RANGE.max &&
        diastolic >= DIASTOLIC_RANGE.min &&
        diastolic <= DIASTOLIC_RANGE.max &&
        pulse >= PULSE_RANGE.min &&
        pulse <= PULSE_RANGE.max &&
        systolic > diastolic
    );
}

export function getBloodPressureAverage(readings = []) {
  const normalized = normalizeBloodPressureReadings(readings);

  if (normalized.length === 0) return null;

  return {
    diastolic: Math.round(
      normalized.reduce((sum, reading) => sum + reading.diastolic, 0) /
        normalized.length
    ),
    pulse: Math.round(
      normalized.reduce((sum, reading) => sum + reading.pulse, 0) /
        normalized.length
    ),
    systolic: Math.round(
      normalized.reduce((sum, reading) => sum + reading.systolic, 0) /
        normalized.length
    ),
  };
}

export function formatBloodPressure(reading) {
  if (!reading) return "—";

  return `${reading.systolic}/${reading.diastolic} mm Hg`;
}

export function formatBloodPressureReading(reading) {
  if (!reading) return "—";

  const pulse = Number(reading.pulse);
  return `${formatBloodPressure(reading)}${Number.isFinite(pulse) ? ` · ${pulse} bpm` : ""}`;
}

export function getBloodPressureSessionDate(session) {
  if (session?.date) return session.date;

  const recordedAt = new Date(session?.recordedAt || "");
  return Number.isFinite(recordedAt.getTime()) ? getLocalDateKey(recordedAt) : "";
}

export function getLatestBloodPressureSession(sessions = []) {
  return [...sessions]
    .filter((session) => getBloodPressureAverage(session?.readings))
    .sort(
      (left, right) =>
        Date.parse(right.recordedAt || right.date || "") -
        Date.parse(left.recordedAt || left.date || "")
    )[0] || null;
}
