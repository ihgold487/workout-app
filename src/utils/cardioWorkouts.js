import { hasExerciseModality } from "./exerciseModalities.js";

export const CARDIO_WORKOUT_FORMATS = {
  hiit: "hiit",
  steady: "steady",
};

export const CARDIO_PHASE_DEFAULT_COLORS = {
  cooldown: "#3f5f9b",
  recovery: "#ea7a17",
  rest: "#7b8794",
  warmup: "#ca8a04",
  work: "#2f8a6a",
};

export function getCardioPhaseColor(phase, color) {
  return optionalText(color) || CARDIO_PHASE_DEFAULT_COLORS[phase] || "#3f5f9b";
}

export function getCardioWorkoutFormatLabel(format) {
  return format === CARDIO_WORKOUT_FORMATS.hiit ? "HIIT" : "Steady state";
}

export function getCardioExercises(exerciseLibrary = []) {
  return exerciseLibrary.filter(
    (exercise) =>
      exercise?.active !== "inactive" &&
      hasExerciseModality(exercise, "cardio")
  );
}

export function getExerciseEquipmentLabel(exercise) {
  const equipment = Array.isArray(exercise?.equipment)
    ? exercise.equipment.filter(Boolean)
    : [exercise?.equipment].filter(Boolean);

  return equipment.join(", ");
}

export function createCardioExerciseSnapshot(exercise) {
  return {
    equipment: getExerciseEquipmentLabel(exercise),
    exerciseId: exercise?.id ?? null,
    name: exercise?.name || "Cardio exercise",
  };
}

function optionalNumber(value) {
  if (value === "" || value == null) return null;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalPositiveNumber(value) {
  const parsed = optionalNumber(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function optionalNonNegativeNumber(value) {
  const parsed = optionalNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
}

export function milesToMeters(value) {
  const miles = optionalPositiveNumber(value);
  return miles == null ? null : miles * 1609.344;
}

export function metersToMiles(value) {
  const meters = optionalPositiveNumber(value);
  return meters == null ? "" : (meters / 1609.344).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function feetToMeters(value) {
  const feet = optionalNonNegativeNumber(value);
  return feet == null ? null : Math.round(feet * 0.3048 * 1000) / 1000;
}

export function metersToFeet(value) {
  const meters = optionalNonNegativeNumber(value);
  return meters == null
    ? ""
    : (meters / 0.3048).toFixed(1).replace(/\.0$/, "");
}

export function mphToMetersPerSecond(value) {
  const mph = optionalPositiveNumber(value);
  return mph == null ? null : mph * 0.44704;
}

export function metersPerSecondToMph(value) {
  const metersPerSecond = optionalPositiveNumber(value);
  return metersPerSecond == null
    ? ""
    : (metersPerSecond / 0.44704).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function minutesToSeconds(value) {
  const minutes = optionalPositiveNumber(value);
  return minutes == null ? null : Math.round(minutes * 60);
}

export function secondsToMinutes(value) {
  const seconds = optionalPositiveNumber(value);
  return seconds == null ? "" : (seconds / 60).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function optionalText(value) {
  const text = String(value || "").trim();
  return text || null;
}

function compactObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item != null && item !== "")
  );
}

export function normalizeCardioPrescription({ format, values = {} }) {
  const phase = (name) => {
    const prefix = name;
    const speedValue = values[`${prefix}SpeedMph`] ??
      (name === "work" ? values.speedMph : undefined);
    const gradeValue = values[`${prefix}GradePercent`] ??
      (name === "work" ? values.gradePercent : undefined);
    const resistanceValue = values[`${prefix}Resistance`] ??
      (name === "work" ? values.resistance : undefined);
    const cadenceValue = values[`${prefix}CadenceRpm`];
    const powerValue = values[`${prefix}PowerWatts`];
    const durationValue = values[`${name}DurationSeconds`];

    return compactObject({
      cadenceRpm: optionalNonNegativeNumber(cadenceValue),
      color: optionalText(values[`${name}Color`]),
      durationSeconds: optionalPositiveNumber(durationValue),
      gradePercent: optionalNonNegativeNumber(gradeValue),
      label: optionalText(values[`${name}Label`]),
      powerWatts: optionalNonNegativeNumber(powerValue),
      resistance: optionalNonNegativeNumber(resistanceValue),
      speedMetersPerSecond: mphToMetersPerSecond(speedValue),
    });
  };

  const warmup = phase("warmup");
  const work = phase("work");
  const recovery = phase("recovery");
  const cooldown = phase("cooldown");
  const rest = phase("rest");
  const rounds = optionalPositiveNumber(values.rounds);

  // Existing templates stored a steady-state duration and targets at the
  // prescription root. New templates store every timed portion as a phase.
  // Keep accepting the older editor values so old saves remain valid.
  if (format === CARDIO_WORKOUT_FORMATS.steady) {
    const legacyDuration = minutesToSeconds(values.plannedDurationMinutes);
    if (work.durationSeconds == null && legacyDuration != null) {
      work.durationSeconds = legacyDuration;
    }
  }

  const normalizedRounds =
    format === CARDIO_WORKOUT_FORMATS.steady
      ? 1
      : rounds;
  const plannedDurationSeconds = calculateCardioWorkoutDuration({
    cooldown,
    format,
    recovery,
    rest,
    rounds: normalizedRounds,
    warmup,
    work,
  });

  return compactObject({
    ...(Object.keys(warmup).length > 0 ? { warmup } : {}),
    ...(Object.keys(work).length > 0 ? { work } : {}),
    ...(Object.keys(recovery).length > 0 ? { recovery } : {}),
    ...(Object.keys(cooldown).length > 0 ? { cooldown } : {}),
    ...(Object.keys(rest).length > 0 ? { rest } : {}),
    plannedDistanceMeters: milesToMeters(values.plannedDistanceMiles),
    plannedDurationSeconds,
    rounds: normalizedRounds,
  });
}

function phaseDuration(phase) {
  return optionalPositiveNumber(phase?.durationSeconds) || 0;
}

export function calculateCardioWorkoutDuration(prescription = {}) {
  const rounds = optionalPositiveNumber(prescription.rounds) || 0;
  const workDuration = phaseDuration(prescription.work) ||
    optionalPositiveNumber(prescription.workDurationSeconds) || 0;
  const recoveryDuration = phaseDuration(prescription.recovery) ||
    optionalPositiveNumber(prescription.recoveryDurationSeconds) || 0;
  const warmupDuration = phaseDuration(prescription.warmup) ||
    optionalPositiveNumber(prescription.warmupDurationSeconds) || 0;
  const cooldownDuration = phaseDuration(prescription.cooldown) ||
    optionalPositiveNumber(prescription.cooldownDurationSeconds) || 0;
  const restDuration = phaseDuration(prescription.rest) || 0;
  const legacySteadyDuration = optionalPositiveNumber(
    prescription.plannedDurationSeconds
  ) || 0;
  const effectiveRounds = rounds || (workDuration || legacySteadyDuration ? 1 : 0);
  const effectiveWorkDuration = workDuration ||
    (effectiveRounds === 1 ? legacySteadyDuration : 0);

  return warmupDuration +
    effectiveRounds * effectiveWorkDuration +
    effectiveRounds * recoveryDuration +
    cooldownDuration +
    restDuration || null;
}

export function getCardioWorkoutPhases(prescription = {}) {
  const rounds = optionalPositiveNumber(prescription.rounds) || 0;
  const legacySteadyDuration = optionalPositiveNumber(
    prescription.plannedDurationSeconds
  ) || 0;
  const work = prescription.work || {};
  const recovery = prescription.recovery || {};
  const warmup = prescription.warmup || {};
  const cooldown = prescription.cooldown || {};
  const rest = prescription.rest || {};
  const workDuration = phaseDuration(work) ||
    optionalPositiveNumber(prescription.workDurationSeconds) ||
    (rounds <= 1 ? legacySteadyDuration : 0);
  const recoveryDuration = phaseDuration(recovery) ||
    optionalPositiveNumber(prescription.recoveryDurationSeconds) || 0;
  const effectiveRounds = rounds || (workDuration ? 1 : 0);
  const phases = [];

  const addPhase = (kind, phase, durationSeconds, index = null) => {
    if (!durationSeconds) return;
    phases.push({
      color: getCardioPhaseColor(kind, phase?.color),
      durationSeconds,
      index,
      kind,
      label: optionalText(phase?.label) ||
        (kind === "warmup"
          ? "Warm-up"
          : kind === "cooldown"
            ? "Cool-down"
            : kind === "rest"
            ? "Rest"
            : kind === "recovery"
              ? "Recovery"
              : "Working"),
      target: compactObject({
        cadenceRpm: phase?.cadenceRpm,
        gradePercent: phase?.gradePercent,
        powerWatts: phase?.powerWatts,
        resistance: phase?.resistance,
        speedMetersPerSecond: phase?.speedMetersPerSecond,
      }),
    });
  };

  addPhase("warmup", warmup, phaseDuration(warmup));
  for (let round = 0; round < effectiveRounds; round += 1) {
    addPhase("work", work, workDuration, round + 1);
    addPhase("recovery", recovery, recoveryDuration, round + 1);
  }
  addPhase("cooldown", cooldown, phaseDuration(cooldown) || optionalPositiveNumber(prescription.cooldownDurationSeconds));
  addPhase("rest", rest, phaseDuration(rest));

  return phases;
}

function completionValue(value) {
  if (value == null || value === "") return "";

  const number = Number(value);
  if (!Number.isFinite(number)) return "";

  return String(Math.round(number * 100) / 100);
}

function getUniformPhaseTarget(phases, key) {
  if (phases.length === 0) return null;

  const values = phases.map((phase) => Number(phase.target?.[key]));
  if (!values.every(Number.isFinite)) return null;

  return values.every((value) => value === values[0]) ? values[0] : null;
}

// These are planned values, not sensor measurements. They make logging a
// completed workout faster while keeping every field editable before saving.
export function createCardioCompletionDefaults(prescription = {}) {
  const phases = getCardioWorkoutPhases(prescription);
  const durationSeconds = calculateCardioWorkoutDuration(prescription);
  const defaultDuration = secondsToMinutes(durationSeconds);
  const phaseSpeeds = phases.map((phase) => Number(phase.target?.speedMetersPerSecond));
  const hasSpeedForEveryPhase =
    phases.length > 0 && phaseSpeeds.every((speed) => Number.isFinite(speed) && speed > 0);
  const projectedDistanceMeters = hasSpeedForEveryPhase
    ? phases.reduce(
      (total, phase, index) => total + phase.durationSeconds * phaseSpeeds[index],
      0
    )
    : null;
  const prescribedDistanceMeters = optionalPositiveNumber(prescription.plannedDistanceMeters);
  const averageSpeedMetersPerSecond =
    hasSpeedForEveryPhase && durationSeconds
      ? projectedDistanceMeters / durationSeconds
      : null;

  return {
    averageSpeedMph: metersPerSecondToMph(averageSpeedMetersPerSecond),
    caloriesKilocalories: "",
    cadenceRpm: completionValue(getUniformPhaseTarget(phases, "cadenceRpm")),
    distanceMiles: metersToMiles(prescribedDistanceMeters ?? projectedDistanceMeters),
    durationMinutes: defaultDuration,
    elevationGainFeet: "",
    elevationLossFeet: "",
    gradePercent: completionValue(getUniformPhaseTarget(phases, "gradePercent")),
    location: "",
    maxSpeedMph: hasSpeedForEveryPhase
      ? metersPerSecondToMph(Math.max(...phaseSpeeds))
      : "",
    minimumMovingSpeedMph: hasSpeedForEveryPhase
      ? metersPerSecondToMph(Math.min(...phaseSpeeds))
      : "",
    movingDurationMinutes: defaultDuration,
    powerWatts: completionValue(getUniformPhaseTarget(phases, "powerWatts")),
    resistance: completionValue(getUniformPhaseTarget(phases, "resistance")),
  };
}

export function getCardioIntervalTimerState(
  prescription = {},
  elapsedSeconds = 0
) {
  const phases = getCardioWorkoutPhases(prescription);
  const elapsed = Math.max(0, Math.floor(Number(elapsedSeconds) || 0));
  let phaseEndSeconds = 0;

  for (let phaseIndex = 0; phaseIndex < phases.length; phaseIndex += 1) {
    const phase = phases[phaseIndex];
    phaseEndSeconds += phase.durationSeconds;

    if (elapsed < phaseEndSeconds) {
      return {
        completed: false,
        phase,
        phaseEndSeconds,
        phaseIndex,
        remainingSeconds: phaseEndSeconds - elapsed,
      };
    }
  }

  return {
    completed: phases.length > 0,
    phase: null,
    phaseEndSeconds,
    phaseIndex: phases.length,
    remainingSeconds: 0,
  };
}

export function normalizeCardioResults(values = {}) {
  return compactObject({
    averageSpeedMetersPerSecond: mphToMetersPerSecond(values.averageSpeedMph),
    caloriesKilocalories: optionalNonNegativeNumber(values.caloriesKilocalories),
    cadenceRpm: optionalNonNegativeNumber(values.cadenceRpm),
    distanceMeters: milesToMeters(values.distanceMiles),
    durationSeconds: minutesToSeconds(values.durationMinutes),
    elevationGainMeters: feetToMeters(values.elevationGainFeet),
    elevationLossMeters: feetToMeters(values.elevationLossFeet),
    gradePercent: optionalNonNegativeNumber(values.gradePercent),
    location: values.location || null,
    maxSpeedMetersPerSecond: mphToMetersPerSecond(values.maxSpeedMph),
    minimumMovingSpeedMetersPerSecond: mphToMetersPerSecond(
      values.minimumMovingSpeedMph
    ),
    movingDurationSeconds: minutesToSeconds(values.movingDurationMinutes),
    powerWatts: optionalNonNegativeNumber(values.powerWatts),
    resistance: optionalNonNegativeNumber(values.resistance),
  });
}

export function summarizeCardioHeartRateSamples(
  samples = [],
  { endAt = null, startedAt = null } = {}
) {
  const startMilliseconds = Date.parse(startedAt || "");
  const endMilliseconds = Date.parse(endAt || "");
  const hasStart = Number.isFinite(startMilliseconds);
  const hasEnd = Number.isFinite(endMilliseconds);
  const readingsByTimestamp = new Map();

  for (const sample of Array.isArray(samples) ? samples : []) {
    const beatsPerMinute = Number(sample?.beatsPerMinute);
    const sampledAtMilliseconds = Date.parse(sample?.sampledAt || "");

    if (
      !Number.isFinite(beatsPerMinute) ||
      beatsPerMinute <= 0 ||
      !Number.isFinite(sampledAtMilliseconds) ||
      (hasStart && sampledAtMilliseconds < startMilliseconds) ||
      (hasEnd && sampledAtMilliseconds > endMilliseconds)
    ) {
      continue;
    }

    const sourceName = typeof sample?.sourceName === "string"
      ? sample.sourceName.trim()
      : "";

    readingsByTimestamp.set(new Date(sampledAtMilliseconds).toISOString(), {
      beatsPerMinute: Math.round(beatsPerMinute * 10) / 10,
      sampledAt: new Date(sampledAtMilliseconds).toISOString(),
      ...(sourceName ? { sourceName } : {}),
    });
  }

  const normalizedSamples = [...readingsByTimestamp.values()].sort(
    (left, right) => left.sampledAt.localeCompare(right.sampledAt)
  );

  if (normalizedSamples.length === 0) return null;

  const values = normalizedSamples.map((sample) => sample.beatsPerMinute);
  return {
    averageBeatsPerMinute:
      Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10,
    maximumBeatsPerMinute: Math.max(...values),
    minimumBeatsPerMinute: Math.min(...values),
    samples: normalizedSamples,
  };
}

function createCoolDownHeartRateSummary(samples, { endedAt, startedAt }) {
  const heartRate = summarizeCardioHeartRateSamples(samples, {
    endAt: endedAt,
    startedAt,
  });
  if (!heartRate) return null;

  const startMilliseconds = Date.parse(startedAt || "");
  const endMilliseconds = Date.parse(endedAt || "");
  const firstSample = heartRate.samples.at(0);
  const lastSample = heartRate.samples.at(-1);

  return {
    ...heartRate,
    durationSeconds:
      Number.isFinite(startMilliseconds) && Number.isFinite(endMilliseconds)
        ? Math.max(0, Math.round((endMilliseconds - startMilliseconds) / 1000))
        : null,
    endedAt,
    heartRateChangeBeatsPerMinute:
      firstSample && lastSample
        ? Math.round((lastSample.beatsPerMinute - firstSample.beatsPerMinute) * 10) / 10
        : null,
    startedAt,
  };
}

export function getDefaultCardioWorkoutName(exercise, format) {
  return `${exercise?.name || "Cardio"} ${getCardioWorkoutFormatLabel(format)}`;
}

export function createCardioWorkoutExport(workout, exportedAt = new Date()) {
  return {
    exportedAt: exportedAt.toISOString(),
    format: "workout-app.completed-cardio-workout",
    formatVersion: 1,
    workout: structuredClone(workout),
  };
}

export function getCardioWorkoutExportFilename(workout) {
  const completedAt = new Date(workout?.completedAt || workout?.completed_at);
  const date = Number.isFinite(completedAt.getTime())
    ? completedAt.toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const name = String(workout?.templateName || workout?.exercise?.name || "cardio-workout")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "cardio-workout";

  return `${date}-${name}.json`;
}

export function createCardioWorkoutLog(
  template,
  results,
  notes,
  startedAt,
  timerDurationSeconds = null,
  heartRateSamples = [],
  { coolDown = null, heartRateEndAt = null } = {}
) {
  const completedAt = new Date().toISOString();
  const recordedTimerDuration = optionalPositiveNumber(timerDurationSeconds);
  const normalizedResults = normalizeCardioResults(results);
  const sampleWindowEndAt = heartRateEndAt || completedAt;
  const coolDownStartedAt = coolDown?.startedAt;
  const coolDownEndedAt = coolDown?.endedAt;
  const coolDownStartsAfterWorkout =
    Number.isFinite(Date.parse(coolDownStartedAt || "")) &&
    Date.parse(coolDownStartedAt) >= Date.parse(startedAt || "");
  const hasCompletedCoolDown =
    coolDownStartsAfterWorkout &&
    Number.isFinite(Date.parse(coolDownEndedAt || "")) &&
    Date.parse(coolDownEndedAt) >= Date.parse(coolDownStartedAt);
  const heartRate = summarizeCardioHeartRateSamples(heartRateSamples, {
    endAt: hasCompletedCoolDown ? coolDownStartedAt : sampleWindowEndAt,
    startedAt,
  });
  const coolDownHeartRate = hasCompletedCoolDown
    ? createCoolDownHeartRateSummary(heartRateSamples, {
        endedAt: coolDownEndedAt,
        startedAt: coolDownStartedAt,
      })
    : null;
  const segmentDuration =
    recordedTimerDuration ?? normalizedResults.durationSeconds ?? null;

  return {
    completedAt,
    exercise: { ...template.exercise },
    format: template.format,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    notes: String(notes || "").trim(),
    prescription: structuredClone(template.prescription || {}),
    results: {
      ...normalizedResults,
      ...(recordedTimerDuration != null
        ? { durationSeconds: recordedTimerDuration }
        : {}),
      ...(heartRate ? { heartRate } : {}),
      ...(coolDownHeartRate ? { coolDownHeartRate } : {}),
    },
    segments: createCardioWorkoutSegments(template.prescription, segmentDuration),
    startedAt: startedAt || null,
    templateId: template.id,
    templateName: template.name,
  };
}

export function createCardioWorkoutSegments(
  prescription = {},
  durationSeconds = null
) {
  const recordedDuration = optionalPositiveNumber(durationSeconds);
  let elapsedSeconds = 0;

  return getCardioWorkoutPhases(prescription).flatMap((phase, index) => {
    const phaseStartSeconds = elapsedSeconds;
    const phaseEndSeconds = phaseStartSeconds + phase.durationSeconds;
    elapsedSeconds = phaseEndSeconds;

    if (recordedDuration != null && phaseStartSeconds >= recordedDuration) {
      return [];
    }

    return [{
      elapsedEndSeconds:
        recordedDuration == null
          ? phaseEndSeconds
          : Math.min(phaseEndSeconds, recordedDuration),
      elapsedStartSeconds: phaseStartSeconds,
      kind: "phase",
      label: phase.label,
      phaseKind: phase.kind,
      position: index,
      target: structuredClone(phase.target || {}),
    }];
  });
}

export function formatCardioDuration(seconds) {
  const duration = optionalPositiveNumber(seconds);
  if (duration == null) return null;

  const totalSeconds = Math.round(duration);
  const minutes = Math.floor(totalSeconds / 60);
  const remainder = totalSeconds % 60;

  return minutes > 0
    ? `${minutes}m${remainder ? ` ${remainder}s` : ""}`
    : `${remainder}s`;
}

export function getCardioWorkoutSummary(workout) {
  const prescription = workout?.prescription || {};
  const duration = formatCardioDuration(
    calculateCardioWorkoutDuration(prescription)
  );
  const phases = getCardioWorkoutPhases(prescription);
  const work = phases.find((phase) => phase.kind === "work");
  const recovery = phases.find((phase) => phase.kind === "recovery");
  const roundCount = prescription.rounds || (work ? 1 : null);
  const structure = [
    roundCount && work
      ? `${roundCount} × ${formatCardioDuration(work.durationSeconds)} ${work.label.toLowerCase()}`
      : null,
    recovery ? `${formatCardioDuration(recovery.durationSeconds)} ${recovery.label.toLowerCase()}` : null,
  ].filter(Boolean);

  return [duration ? `${duration} total` : null, ...structure].join(" · ") ||
    "Add phase times to see the workout structure";
}
