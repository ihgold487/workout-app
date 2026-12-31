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

export const CARDIO_PROGRESSION_DEFAULTS = {
  inclineIncrementPercent: 0.5,
  minimumStageDurationSeconds: 30,
  speedIncrementMph: 0.1,
  targetStageDurationSeconds: 60,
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
      endGradePercent: optionalNonNegativeNumber(values[`${prefix}EndGradePercent`]),
      endSpeedMetersPerSecond: mphToMetersPerSecond(
        values[`${prefix}EndSpeedMph`]
      ),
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
      endTarget: compactObject({
        gradePercent: phase?.endGradePercent,
        speedMetersPerSecond: phase?.endSpeedMetersPerSecond,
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

function roundToIncrement(value, increment) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.round(number / increment) * increment
    : null;
}

function stageTarget(phase, fraction) {
  const target = { ...(phase.target || {}) };
  const startSpeedMph = metersPerSecondToMph(target.speedMetersPerSecond);
  const endSpeedMph = metersPerSecondToMph(
    phase.endTarget?.speedMetersPerSecond
  );
  const startIncline = Number(target.gradePercent);
  const endIncline = Number(phase.endTarget?.gradePercent);

  if (startSpeedMph !== "" && endSpeedMph !== "") {
    target.speedMetersPerSecond = mphToMetersPerSecond(
      roundToIncrement(
        Number(startSpeedMph) +
          (Number(endSpeedMph) - Number(startSpeedMph)) * fraction,
        CARDIO_PROGRESSION_DEFAULTS.speedIncrementMph
      )
    );
  }

  if (Number.isFinite(startIncline) && Number.isFinite(endIncline)) {
    target.gradePercent = roundToIncrement(
      startIncline + (endIncline - startIncline) * fraction,
      CARDIO_PROGRESSION_DEFAULTS.inclineIncrementPercent
    );
  }

  return compactObject(target);
}

export function areCardioWorkloadTargetsEqual(left = {}, right = {}) {
  const workloadValue = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };

  return (
    workloadValue(left.speedMetersPerSecond) ===
      workloadValue(right.speedMetersPerSecond) &&
    workloadValue(left.gradePercent) === workloadValue(right.gradePercent)
  );
}

function hasProgressiveWorkload(phase) {
  const startSpeed = metersPerSecondToMph(phase.target?.speedMetersPerSecond);
  const endSpeed = metersPerSecondToMph(phase.endTarget?.speedMetersPerSecond);
  const startIncline = Number(phase.target?.gradePercent);
  const endIncline = Number(phase.endTarget?.gradePercent);

  return (
    (startSpeed !== "" &&
      endSpeed !== "" &&
      Number(startSpeed) !== Number(endSpeed)) ||
    (Number.isFinite(startIncline) &&
      Number.isFinite(endIncline) &&
      startIncline !== endIncline)
  );
}

export function getCardioWorkoutStageSchedule(prescription = {}) {
  const stages = [];
  let elapsedSeconds = 0;

  getCardioWorkoutPhases(prescription).forEach((phase, parentPhaseIndex) => {
    const progressive = hasProgressiveWorkload(phase);
    const minimumDuration =
      CARDIO_PROGRESSION_DEFAULTS.minimumStageDurationSeconds * 2;
    const stageCount =
      progressive && phase.durationSeconds >= minimumDuration
        ? Math.max(
            2,
            Math.round(
              phase.durationSeconds /
                CARDIO_PROGRESSION_DEFAULTS.targetStageDurationSeconds
            )
          )
        : 1;

    for (let stageIndex = 0; stageIndex < stageCount; stageIndex += 1) {
      const phaseElapsedStartSeconds = Math.floor(
        (stageIndex * phase.durationSeconds) / stageCount
      );
      const phaseElapsedEndSeconds = Math.floor(
        ((stageIndex + 1) * phase.durationSeconds) / stageCount
      );
      const target = stageTarget(
        phase,
        stageCount === 1 ? 0 : stageIndex / (stageCount - 1)
      );
      const previous = stages.at(-1);

      stages.push({
        color: phase.color,
        elapsedEndSeconds: elapsedSeconds + phaseElapsedEndSeconds,
        elapsedStartSeconds: elapsedSeconds + phaseElapsedStartSeconds,
        parentPhaseIndex,
        parentPhaseKind: phase.kind,
        parentPhaseLabel: phase.label,
        phaseElapsedEndSeconds,
        phaseElapsedStartSeconds,
        position: stages.length,
        stageCount,
        stageIndex,
        target,
        workloadChanges:
          Boolean(previous) &&
          previous.parentPhaseIndex === parentPhaseIndex &&
          !areCardioWorkloadTargetsEqual(previous.target, target),
      });
    }

    elapsedSeconds += phase.durationSeconds;
  });

  return stages;
}

export function getNextMeaningfulCardioAdjustment(schedule = [], stage) {
  if (!stage) return null;

  return schedule.find(
    (candidate) =>
      candidate.parentPhaseIndex === stage.parentPhaseIndex &&
      candidate.position > stage.position &&
      !areCardioWorkloadTargetsEqual(candidate.target, stage.target)
  ) || null;
}

function normalizeTimerRunIntervals(intervals = []) {
  return (Array.isArray(intervals) ? intervals : [])
    .map((interval) => {
      const start = optionalNonNegativeNumber(interval?.activeElapsedStartSeconds);
      const end = optionalNonNegativeNumber(interval?.activeElapsedEndSeconds);
      const startedAt = optionalText(interval?.startedAt);
      const endedAt = optionalText(interval?.endedAt);

      if (
        start == null ||
        end == null ||
        end < start ||
        !Number.isFinite(Date.parse(startedAt || "")) ||
        !Number.isFinite(Date.parse(endedAt || ""))
      ) {
        return null;
      }

      return {
        activeElapsedEndSeconds: end,
        activeElapsedStartSeconds: start,
        endedAt,
        startedAt,
      };
    })
    .filter(Boolean);
}

export function createExecutedCardioStageTimeline(
  prescribedStageSchedule = [],
  actualPhaseExecutions = []
) {
  const phaseExecutions = new Map(
    (Array.isArray(actualPhaseExecutions) ? actualPhaseExecutions : [])
      .map((execution) => {
        const phaseIndex = Number(execution?.phaseIndex ?? execution?.position);
        const start = optionalNonNegativeNumber(
          execution?.actualElapsedStartSeconds ??
            execution?.results?.actualElapsedStartSeconds
        );
        const end = optionalNonNegativeNumber(
          execution?.actualElapsedEndSeconds ??
            execution?.results?.actualElapsedEndSeconds
        );
        return Number.isInteger(phaseIndex) && start != null && end != null && end >= start
          ? [phaseIndex, { end, start }]
          : null;
      })
      .filter(Boolean)
  );

  const stages = Array.isArray(prescribedStageSchedule)
    ? prescribedStageSchedule
    : [];

  return stages.flatMap((stage, index) => {
    const execution = phaseExecutions.get(Number(stage.parentPhaseIndex));
    if (!execution) return [];

    const activeElapsedStartSeconds = Math.max(
      execution.start,
      execution.start + Number(stage.phaseElapsedStartSeconds || 0)
    );
    const nextStage = stages[index + 1];
    const isFinalStage =
      !nextStage ||
      Number(nextStage.parentPhaseIndex) !== Number(stage.parentPhaseIndex);
    // Earlier stages preserve their prescribed workload-change boundaries.
    // When a parent phase runs long, its last target remains active until the
    // phase actually ends, preventing an unassigned gap before the next phase.
    const activeElapsedEndSeconds = isFinalStage
      ? execution.end
      : Math.min(
        execution.end,
        execution.start + Number(stage.phaseElapsedEndSeconds || 0)
      );

    if (activeElapsedEndSeconds <= activeElapsedStartSeconds) return [];

    return [{
      activeElapsedEndSeconds,
      activeElapsedStartSeconds,
      parentPhaseIndex: stage.parentPhaseIndex,
      position: stage.position,
      target: structuredClone(stage.target || {}),
    }];
    });
}

export function getCardioStageForTimestamp(
  sampledAt,
  executedStageTimeline = [],
  timerRunIntervals = []
) {
  const sampleMilliseconds = Date.parse(sampledAt || "");
  if (!Number.isFinite(sampleMilliseconds)) return null;

  const interval = normalizeTimerRunIntervals(timerRunIntervals).find((item) => {
    const startedAt = Date.parse(item.startedAt);
    const endedAt = Date.parse(item.endedAt);
    return sampleMilliseconds >= startedAt && sampleMilliseconds <= endedAt;
  });
  if (!interval) return null;

  const activeElapsedSeconds =
    interval.activeElapsedStartSeconds +
    (sampleMilliseconds - Date.parse(interval.startedAt)) / 1000;

  const timeline = Array.isArray(executedStageTimeline)
    ? executedStageTimeline
    : [];
  return timeline.find(
    (stage, index) =>
      activeElapsedSeconds >= stage.activeElapsedStartSeconds &&
      (activeElapsedSeconds < stage.activeElapsedEndSeconds ||
        (index === timeline.length - 1 &&
          activeElapsedSeconds <= stage.activeElapsedEndSeconds))
  ) || null;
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
  const stages = getCardioWorkoutStageSchedule(prescription);
  const movingStages = stages.filter(
    (stage) => stage.parentPhaseKind !== "rest"
  );
  const durationSeconds = calculateCardioWorkoutDuration(prescription);
  const movingDurationSeconds = movingStages.reduce(
    (total, stage) => total + stage.elapsedEndSeconds - stage.elapsedStartSeconds,
    0
  );
  const defaultDuration = secondsToMinutes(durationSeconds);
  const phaseSpeeds = movingStages.map((stage) =>
    Number(stage.target?.speedMetersPerSecond)
  );
  const hasSpeedForEveryPhase =
    movingStages.length > 0 && phaseSpeeds.every((speed) => Number.isFinite(speed) && speed > 0);
  const projectedDistanceMeters = hasSpeedForEveryPhase
    ? movingStages.reduce(
      (total, stage, index) =>
        total +
        (stage.elapsedEndSeconds - stage.elapsedStartSeconds) * phaseSpeeds[index],
      0
    )
    : null;
  const prescribedDistanceMeters = optionalPositiveNumber(prescription.plannedDistanceMeters);
  const averageSpeedMetersPerSecond =
    hasSpeedForEveryPhase && movingDurationSeconds
      ? projectedDistanceMeters / movingDurationSeconds
      : null;

  return {
    averageSpeedMph: metersPerSecondToMph(averageSpeedMetersPerSecond),
    caloriesKilocalories: "",
    cadenceRpm: completionValue(getUniformPhaseTarget(movingStages, "cadenceRpm")),
    distanceMiles: metersToMiles(prescribedDistanceMeters ?? projectedDistanceMeters),
    durationMinutes: defaultDuration,
    elevationGainFeet: "",
    elevationLossFeet: "",
    gradePercent: completionValue(getUniformPhaseTarget(movingStages, "gradePercent")),
    location: "",
    maxSpeedMph: hasSpeedForEveryPhase
      ? metersPerSecondToMph(Math.max(...phaseSpeeds))
      : "",
    minimumMovingSpeedMph: hasSpeedForEveryPhase
      ? metersPerSecondToMph(Math.min(...phaseSpeeds))
      : "",
    // Rest is deliberately passive. It belongs in the total workout duration
    // but never in the default moving duration.
    movingDurationMinutes: secondsToMinutes(movingDurationSeconds),
    powerWatts: completionValue(getUniformPhaseTarget(movingStages, "powerWatts")),
    resistance: completionValue(getUniformPhaseTarget(movingStages, "resistance")),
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

export function roundCardioDurationSeconds(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null;
}

export function deriveCardioPaceAndSpeed({
  averageSpeedMetersPerSecond = null,
  distanceMeters = null,
  durationSeconds = null,
  movingDurationSeconds = null,
} = {}) {
  const distance = optionalPositiveNumber(distanceMeters);
  const elapsedSeconds = optionalPositiveNumber(
    movingDurationSeconds ?? durationSeconds
  );
  const reportedSpeed = optionalPositiveNumber(averageSpeedMetersPerSecond);
  const derivedSpeed =
    distance != null && elapsedSeconds != null ? distance / elapsedSeconds : null;
  const averageSpeed = reportedSpeed ?? derivedSpeed;
  const averagePaceSecondsPerMile =
    averageSpeed != null ? Math.round(1609.344 / averageSpeed) : null;

  return compactObject({
    averagePaceSecondsPerMile,
    averageSpeedMetersPerSecond: averageSpeed,
  });
}

export function normalizeCardioResults(values = {}) {
  const distanceMeters = milesToMeters(values.distanceMiles);
  const durationSeconds = minutesToSeconds(values.durationMinutes);
  const movingDurationSeconds = minutesToSeconds(values.movingDurationMinutes);
  const paceAndSpeed = deriveCardioPaceAndSpeed({
    averageSpeedMetersPerSecond: mphToMetersPerSecond(values.averageSpeedMph),
    distanceMeters,
    durationSeconds,
    movingDurationSeconds,
  });

  return compactObject({
    ...paceAndSpeed,
    caloriesKilocalories: optionalNonNegativeNumber(values.caloriesKilocalories),
    caloriesEstimated: values.caloriesEstimated === true || null,
    calorieEstimateMethod: optionalText(values.calorieEstimateMethod),
    cadenceRpm: optionalNonNegativeNumber(values.cadenceRpm),
    distanceMeters,
    durationSeconds,
    elevationGainMeters: feetToMeters(values.elevationGainFeet),
    elevationLossMeters: feetToMeters(values.elevationLossFeet),
    gradePercent: optionalNonNegativeNumber(values.gradePercent),
    location: values.location || null,
    maxSpeedMetersPerSecond: mphToMetersPerSecond(values.maxSpeedMph),
    minimumMovingSpeedMetersPerSecond: mphToMetersPerSecond(
      values.minimumMovingSpeedMph
    ),
    movingDurationSeconds,
    powerWatts: optionalNonNegativeNumber(values.powerWatts),
    resistance: optionalNonNegativeNumber(values.resistance),
  });
}

const RECOVERY_POSTURES = new Set([
  "supine",
  "seated",
  "standing",
  "mixed",
  "unknown",
]);

function normalizeHalfPointRating(value) {
  const rating = optionalNonNegativeNumber(value);
  if (rating == null || rating > 10 || Math.round(rating * 2) !== rating * 2) {
    return null;
  }
  return rating;
}

export function normalizeCardioSubjectiveFeedback(values = {}) {
  const talkTest = [
    "normalConversation",
    "occasionalPauses",
    "shortSentences",
    "fewWordsOnly",
  ].includes(values.talkTest)
    ? values.talkTest
    : null;

  return compactObject({
    additionalComfortableDurationMinutes: optionalNonNegativeNumber(
      values.additionalComfortableDurationMinutes
    ),
    additionalDurationIsLowerBound:
      typeof values.additionalDurationIsLowerBound === "boolean"
        ? values.additionalDurationIsLowerBound
        : null,
    cardiovascularRpe: normalizeHalfPointRating(values.cardiovascularRpe),
    lowerBodyFatigue: normalizeHalfPointRating(values.lowerBodyFatigue),
    notes: optionalText(values.notes),
    talkTest,
  });
}

function normalizedActualPhaseExecutions(executions = []) {
  const executionByPosition = new Map();

  for (const execution of Array.isArray(executions) ? executions : []) {
    const position = Number(execution?.phaseIndex);
    const start = optionalNonNegativeNumber(execution?.actualElapsedStartSeconds);
    const end = optionalNonNegativeNumber(execution?.actualElapsedEndSeconds);

    if (!Number.isInteger(position) || position < 0 || start == null || end == null || end < start) {
      continue;
    }

    executionByPosition.set(position, {
      actualElapsedEndSeconds: Math.round(end * 1000) / 1000,
      actualElapsedStartSeconds: Math.round(start * 1000) / 1000,
      actualEndedAt: optionalText(execution.actualEndedAt),
      actualStartedAt: optionalText(execution.actualStartedAt),
    });
  }

  return executionByPosition;
}

export function getActualCardioMovingDurationSeconds(segments = []) {
  const duration = (Array.isArray(segments) ? segments : []).reduce(
    (total, segment) => {
      if (segment?.phaseKind === "rest") return total;

      const actualDuration = optionalNonNegativeNumber(
        segment?.results?.actualDurationSeconds
      );
      return total + (actualDuration ?? 0);
    },
    0
  );

  return Math.round(duration);
}

function inferHeartRateSource(samples = []) {
  const names = [...new Set(
    (Array.isArray(samples) ? samples : [])
      .map((sample) => optionalText(sample?.sourceName))
      .filter(Boolean)
  )];

  if (names.length !== 1) return null;

  const deviceName = names[0];
  const isCoros = /\bcoros\b/i.test(deviceName);

  return {
    collectionMethod: isCoros ? "bluetoothLE" : "healthKit",
    deviceName,
    sensorType: isCoros ? "armOptical" : "unknown",
  };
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
    ...(inferHeartRateSource(normalizedSamples)
      ? { source: inferHeartRateSource(normalizedSamples) }
      : {}),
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

export function getLatestBodyWeightMeasurement(entries = []) {
  const latest = [...entries]
    .filter((entry) => {
      const value = Number(entry?.weight ?? entry?.body_weight_value);
      return Boolean(entry?.date || entry?.measured_at) && Number.isFinite(value) && value > 0;
    })
    .sort((left, right) => {
      const leftTime = Date.parse(left.date || left.measured_at);
      const rightTime = Date.parse(right.date || right.measured_at);
      return rightTime - leftTime;
    })[0];

  if (!latest) return null;

  return {
    measuredOn: latest.date || latest.measured_at,
    measurementType: "bodyWeight",
    unit: latest.unit || latest.body_weight_unit || "lb",
    value: Number(latest.weight ?? latest.body_weight_value),
  };
}

export function estimateCardioCalories({
  activityType = "cardio",
  averageSpeedMetersPerSecond = null,
  bodyWeightEntries = [],
  durationSeconds = null,
  exercise = {},
  powerWatts = null,
} = {}) {
  const measurement = getLatestBodyWeightMeasurement(bodyWeightEntries);
  const durationMinutes = Number(durationSeconds) / 60;
  if (!measurement || !Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;

  const bodyWeightKilograms = measurement.unit === "kg"
    ? measurement.value
    : measurement.value * 0.45359237;
  if (!Number.isFinite(bodyWeightKilograms) || bodyWeightKilograms <= 0) return null;

  const exerciseName = `${exercise?.name || ""} ${exercise?.equipment || ""}`.toLowerCase();
  const speedMph = Number(averageSpeedMetersPerSecond) * 2.2369362920544;
  const watts = Number(powerWatts);
  let metabolicEquivalent;
  let method;

  if (activityType === "walk" || exerciseName.includes("walk")) {
    metabolicEquivalent = speedMph >= 4.5 ? 5 : speedMph >= 3.5 ? 4.3 : speedMph >= 2.5 ? 3.5 : 2.8;
    method = "walking speed and body weight";
  } else if (activityType === "run" || exerciseName.includes("run")) {
    metabolicEquivalent = speedMph >= 7 ? 11.5 : speedMph >= 6 ? 9.8 : speedMph >= 5 ? 8.3 : 6;
    method = "running speed and body weight";
  } else if (exerciseName.includes("bike") || exerciseName.includes("cycle")) {
    metabolicEquivalent = Number.isFinite(watts) && watts > 0
      ? Math.max(4, 2.5 + watts / 25)
      : 5.5;
    method = Number.isFinite(watts) && watts > 0
      ? "cycling power and body weight"
      : "cycling estimate and body weight";
  } else if (exerciseName.includes("treadmill") || Number.isFinite(speedMph) && speedMph > 0) {
    metabolicEquivalent = speedMph >= 6 ? 9.8 : speedMph >= 4.5 ? 6 : speedMph >= 3 ? 3.8 : 3;
    method = "machine speed and body weight";
  } else {
    metabolicEquivalent = 5;
    method = "general cardio estimate and body weight";
  }

  return {
    kilocalories: Math.round(metabolicEquivalent * 3.5 * bodyWeightKilograms / 200 * durationMinutes),
    metabolicEquivalent: Math.round(metabolicEquivalent * 10) / 10,
    method,
    metadata: {
      averageSpeedMetersPerSecond: Number.isFinite(Number(averageSpeedMetersPerSecond))
        ? Number(averageSpeedMetersPerSecond)
        : null,
      calculationVersion: 1,
      calorieClassification: "gross",
      durationSeconds: Number.isFinite(Number(durationSeconds))
        ? Number(durationSeconds)
        : null,
      elevationApplied: false,
      inclineApplied: false,
      metabolicEquivalent: Math.round(metabolicEquivalent * 10) / 10,
      method,
      bodyWeight: {
        ...(measurement.measuredOn ? { measuredOn: measurement.measuredOn } : {}),
        source: "bodyWeightLog",
        unit: measurement.unit,
        value: measurement.value,
      },
    },
  };
}

export function createCardioWorkoutExport(
  workout,
  exportedAt = new Date(),
  { latestBodyWeightMeasurement = null } = {}
) {
  return {
    exportedAt: exportedAt.toISOString(),
    format: "workout-app.completed-cardio-workout",
    // Version four adds prescribed progression schedules and execution timing.
    // Earlier records remain valid: their newer fields are simply absent.
    formatVersion: 4,
    ...(latestBodyWeightMeasurement
      ? {
          bodyMeasurements: {
            latestBodyWeight: latestBodyWeightMeasurement,
          },
        }
      : {}),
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
  {
    actualPhaseExecutions = [],
    coolDown = null,
    heartRateDiagnostics = null,
    endedAt = null,
    heartRateEndAt = null,
    movingDurationIsUserConfirmed = false,
    recoveryPosture = "unknown",
    subjectiveFeedback = null,
    timerRunIntervals = [],
  } = {}
) {
  const completedAt = new Date().toISOString();
  const recordedTimerDuration = optionalNonNegativeNumber(timerDurationSeconds);
  const normalizedResults = normalizeCardioResults(results);
  const actualEndedAt = optionalText(endedAt);
  const sampleWindowEndAt = heartRateEndAt || actualEndedAt || completedAt;
  const coolDownStartedAt = coolDown?.startedAt;
  const coolDownEndedAt = coolDown?.endedAt;
  const coolDownStartsAfterWorkout =
    Number.isFinite(Date.parse(coolDownStartedAt || "")) &&
    Date.parse(coolDownStartedAt) >= Date.parse(startedAt || "");
  const hasCompletedCoolDown =
    coolDownStartsAfterWorkout &&
    Number.isFinite(Date.parse(coolDownEndedAt || "")) &&
    Date.parse(coolDownEndedAt) >= Date.parse(coolDownStartedAt);
  const prescribedStageSchedule = getCardioWorkoutStageSchedule(
    template.prescription
  );
  const normalizedTimerRuns = normalizeTimerRunIntervals(timerRunIntervals);
  const coolDownHeartRate = hasCompletedCoolDown
    ? createCoolDownHeartRateSummary(heartRateSamples, {
        endedAt: coolDownEndedAt,
        startedAt: coolDownStartedAt,
      })
    : null;
  const segmentDuration = recordedTimerDuration ?? normalizedResults.durationSeconds ?? null;
  const segments = createCardioWorkoutSegments(template.prescription, segmentDuration, {
    actualPhaseExecutions,
    recoveryPosture,
  });
  const actualMovingDuration = getActualCardioMovingDurationSeconds(segments);
  const hasActualPhaseTiming = segments.some(
    (segment) => segment.results?.actualDurationSeconds != null
  );
  const executedStageTimeline = createExecutedCardioStageTimeline(
    prescribedStageSchedule,
    segments
  );
  const heartRateSummary = summarizeCardioHeartRateSamples(heartRateSamples, {
    endAt: hasCompletedCoolDown ? coolDownStartedAt : sampleWindowEndAt,
    startedAt,
  });
  const heartRate = heartRateSummary
    ? {
        ...heartRateSummary,
        samples: heartRateSummary.samples.map((sample) => {
          const stage = getCardioStageForTimestamp(
            sample.sampledAt,
            executedStageTimeline,
            normalizedTimerRuns
          );

          return stage
            ? {
                ...sample,
                prescriptionStage: {
                  parentPhaseIndex: stage.parentPhaseIndex,
                  position: stage.position,
                  target: structuredClone(stage.target),
                },
              }
            : sample;
        }),
      }
    : heartRateDiagnostics ? { samples: [] } : null;
  if (heartRate && heartRateDiagnostics) {
    heartRate.diagnostics = {
      ...structuredClone(heartRateDiagnostics),
      postNormalizationSampleCount: heartRateSummary?.samples.length || 0,
      finalStoredSampleCount: heartRate.samples.length,
    };
  }
  const normalizedFeedback = normalizeCardioSubjectiveFeedback(subjectiveFeedback || {});
  const completedDurationSeconds =
    recordedTimerDuration ?? normalizedResults.durationSeconds ?? null;
  const completedMovingDurationSeconds =
    hasActualPhaseTiming && !movingDurationIsUserConfirmed
      ? actualMovingDuration
      : normalizedResults.movingDurationSeconds ?? null;
  const paceAndSpeed = deriveCardioPaceAndSpeed({
    averageSpeedMetersPerSecond: normalizedResults.averageSpeedMetersPerSecond,
    distanceMeters: normalizedResults.distanceMeters,
    durationSeconds: completedDurationSeconds,
    movingDurationSeconds: completedMovingDurationSeconds,
  });

  return {
    completedAt,
    ...(actualEndedAt ? { endedAt: actualEndedAt } : {}),
    exercise: { ...template.exercise },
    format: template.format,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    notes: String(notes || "").trim(),
    prescription: structuredClone(template.prescription || {}),
    prescribedStageSchedule,
    results: {
      ...normalizedResults,
      ...paceAndSpeed,
      ...(recordedTimerDuration != null
        ? { durationSeconds: recordedTimerDuration }
        : {}),
      ...(hasActualPhaseTiming && !movingDurationIsUserConfirmed
        ? { movingDurationSeconds: actualMovingDuration }
        : {}),
      ...(Object.keys(normalizedFeedback).length > 0
        ? { subjectiveFeedback: normalizedFeedback }
        : {}),
      ...(heartRate ? { heartRate } : {}),
      ...(coolDownHeartRate ? { coolDownHeartRate } : {}),
    },
    segments,
    ...(executedStageTimeline.length > 0 ? { executedStageTimeline } : {}),
    startedAt: startedAt || null,
    ...(normalizedTimerRuns.length > 0
      ? { timerRunIntervals: normalizedTimerRuns }
      : {}),
    templateId: template.id,
    templateName: template.name,
  };
}

export function createCardioWorkoutSegments(
  prescription = {},
  durationSeconds = null,
  { actualPhaseExecutions = [], recoveryPosture = "unknown" } = {}
) {
  const recordedDuration = optionalPositiveNumber(durationSeconds);
  const executionsByPosition = normalizedActualPhaseExecutions(actualPhaseExecutions);
  const posture = RECOVERY_POSTURES.has(recoveryPosture)
    ? recoveryPosture
    : "unknown";
  let elapsedSeconds = 0;

  return getCardioWorkoutPhases(prescription).flatMap((phase, index) => {
    const phaseStartSeconds = elapsedSeconds;
    const phaseEndSeconds = phaseStartSeconds + phase.durationSeconds;
    elapsedSeconds = phaseEndSeconds;

    if (recordedDuration != null && phaseStartSeconds >= recordedDuration) {
      return [];
    }

    const execution = executionsByPosition.get(index);
    const actualDurationSeconds = execution
      ? Math.max(
        0,
        execution.actualElapsedEndSeconds - execution.actualElapsedStartSeconds
      )
      : null;
    const actualResults = execution
      ? compactObject({
        actualDurationSeconds,
        actualElapsedEndSeconds: execution.actualElapsedEndSeconds,
        actualElapsedStartSeconds: execution.actualElapsedStartSeconds,
        actualEndedAt: execution.actualEndedAt,
        actualStartedAt: execution.actualStartedAt,
        ...(phase.kind === "rest"
          ? { posture, recoveryType: "passive" }
          : {}),
      })
      : {};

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
      ...(Object.keys(actualResults).length > 0 ? { results: actualResults } : {}),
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
