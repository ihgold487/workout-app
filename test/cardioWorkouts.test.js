import assert from "node:assert/strict";
import test from "node:test";
import {
  CARDIO_WORKOUT_FORMATS,
  createCardioWorkoutExport,
  calculateCardioWorkoutDuration,
  createCardioCompletionDefaults,
  createCardioWorkoutLog,
  getCardioWorkoutExportFilename,
  getLatestBodyWeightMeasurement,
  createCardioWorkoutSegments,
  getCardioExercises,
  getCardioIntervalTimerState,
  getCardioWorkoutPhases,
  normalizeCardioPrescription,
  normalizeCardioResults,
  normalizeCardioSubjectiveFeedback,
  summarizeCardioHeartRateSamples,
} from "../src/utils/cardioWorkouts.js";

test("only offers active cardio exercises", () => {
  assert.deepEqual(
    getCardioExercises([
      { id: 1, name: "Bench", trainingModalities: ["strength"] },
      { id: 2, name: "Bike", trainingModalities: ["cardio"] },
      {
        active: "inactive",
        id: 3,
        name: "Treadmill",
        trainingModalities: ["cardio"],
      },
    ]).map((exercise) => exercise.name),
    ["Bike"]
  );
});

test("stores a steady-state phase in canonical units", () => {
  assert.deepEqual(
    normalizeCardioPrescription({
      format: CARDIO_WORKOUT_FORMATS.steady,
      values: {
        plannedDistanceMiles: "3.1",
        plannedDurationMinutes: "30",
        speedMph: "6.5",
      },
    }),
    {
      plannedDistanceMeters: 4988.9664,
      plannedDurationSeconds: 1800,
      rounds: 1,
      work: {
        durationSeconds: 1800,
        speedMetersPerSecond: 2.90576,
      },
    }
  );
});

test("calculates HIIT duration using complete work and recovery pairs", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      cooldownDurationSeconds: "300",
      recoveryDurationSeconds: "180",
      recoveryLabel: "Walk",
      rounds: "4",
      warmupDurationSeconds: "300",
      workDurationSeconds: "240",
      workGradePercent: "12",
      workLabel: "Hard climb",
    },
  });

  assert.equal(calculateCardioWorkoutDuration(prescription), 2280);
  assert.equal(prescription.plannedDurationSeconds, 2280);
  assert.deepEqual(
    getCardioWorkoutPhases(prescription).map((phase) => phase.label),
    [
      "Warm-up",
      "Hard climb",
      "Walk",
      "Hard climb",
      "Walk",
      "Hard climb",
      "Walk",
      "Hard climb",
      "Walk",
      "Cool-down",
    ]
  );
});

test("advances the interval timer through every HIIT work and recovery pair", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      cooldownDurationSeconds: "20",
      recoveryDurationSeconds: "15",
      rounds: "2",
      warmupDurationSeconds: "10",
      workDurationSeconds: "30",
    },
  });

  const warmup = getCardioIntervalTimerState(prescription, 0);
  assert.equal(warmup.phase.label, "Warm-up");
  assert.equal(warmup.remainingSeconds, 10);

  const firstWork = getCardioIntervalTimerState(prescription, 10);
  assert.equal(firstWork.phase.kind, "work");
  assert.equal(firstWork.phase.index, 1);
  assert.equal(firstWork.remainingSeconds, 30);

  const firstRecovery = getCardioIntervalTimerState(prescription, 40);
  assert.equal(firstRecovery.phase.kind, "recovery");
  assert.equal(firstRecovery.phase.index, 1);
  assert.equal(firstRecovery.remainingSeconds, 15);

  const secondWork = getCardioIntervalTimerState(prescription, 55);
  assert.equal(secondWork.phase.kind, "work");
  assert.equal(secondWork.phase.index, 2);

  const completed = getCardioIntervalTimerState(prescription, 120);
  assert.equal(completed.completed, true);
  assert.equal(completed.remainingSeconds, 0);
});

test("persists the selected color for each cardio phase", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      cooldownColor: "#3f5f9b",
      recoveryColor: "#ea7a17",
      rounds: "1",
      warmupColor: "#ca8a04",
      workColor: "#2f8a6a",
    },
  });

  assert.equal(prescription.warmup.color, "#ca8a04");
  assert.equal(prescription.work.color, "#2f8a6a");
  assert.equal(prescription.recovery.color, "#ea7a17");
  assert.equal(prescription.cooldown.color, "#3f5f9b");
});

test("uses the default phase palette in workout previews", () => {
  const phases = getCardioWorkoutPhases(
    normalizeCardioPrescription({
      format: CARDIO_WORKOUT_FORMATS.hiit,
      values: {
        cooldownDurationSeconds: "60",
        recoveryDurationSeconds: "60",
        rounds: "1",
        warmupDurationSeconds: "60",
        workDurationSeconds: "60",
      },
    })
  );

  assert.deepEqual(
    phases.map((phase) => phase.color),
    ["#ca8a04", "#2f8a6a", "#ea7a17", "#3f5f9b"]
  );
});

test("adds an optional final Rest phase after the planned Cool-down", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.steady,
    values: {
      cooldownDurationSeconds: "30",
      restDurationSeconds: "45",
      workDurationSeconds: "120",
    },
  });

  assert.equal(calculateCardioWorkoutDuration(prescription), 195);
  assert.deepEqual(
    getCardioWorkoutPhases(prescription).map((phase) => ({
      durationSeconds: phase.durationSeconds,
      kind: phase.kind,
      label: phase.label,
    })),
    [
      { durationSeconds: 120, kind: "work", label: "Working" },
      { durationSeconds: 30, kind: "cooldown", label: "Cool-down" },
      { durationSeconds: 45, kind: "rest", label: "Rest" },
    ]
  );
});

test("continues to read the original flat HIIT prescription shape", () => {
  const legacyPrescription = {
    recoveryDurationSeconds: 90,
    rounds: 3,
    workDurationSeconds: 60,
  };

  assert.equal(calculateCardioWorkoutDuration(legacyPrescription), 450);
  assert.deepEqual(
    getCardioWorkoutPhases(legacyPrescription).map((phase) => phase.kind),
    ["work", "recovery", "work", "recovery", "work", "recovery"]
  );
});

test("prefills completion details from a fully targeted prescription", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      plannedDistanceMiles: "3.1",
      rounds: "2",
      warmupCadenceRpm: "90",
      warmupDurationSeconds: "60",
      warmupGradePercent: "2",
      warmupPowerWatts: "175",
      warmupResistance: "8",
      warmupSpeedMph: "5",
      workCadenceRpm: "90",
      workDurationSeconds: "120",
      workGradePercent: "2",
      workPowerWatts: "175",
      workResistance: "8",
      workSpeedMph: "7",
    },
  });

  assert.deepEqual(createCardioCompletionDefaults(prescription), {
    averageSpeedMph: "6.6",
    caloriesKilocalories: "",
    cadenceRpm: "90",
    distanceMiles: "3.1",
    durationMinutes: "5",
    elevationGainFeet: "",
    elevationLossFeet: "",
    gradePercent: "2",
    location: "",
    maxSpeedMph: "7",
    minimumMovingSpeedMph: "5",
    movingDurationMinutes: "5",
    powerWatts: "175",
    resistance: "8",
  });
});

test("leaves nonuniform or incomplete phase targets out of completion defaults", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      recoveryDurationSeconds: "30",
      recoverySpeedMph: "3",
      rounds: "2",
      workDurationSeconds: "60",
      workGradePercent: "4",
      workSpeedMph: "8",
    },
  });

  const defaults = createCardioCompletionDefaults(prescription);
  assert.equal(defaults.averageSpeedMph, "6.33");
  assert.equal(defaults.gradePercent, "");
  assert.equal(defaults.distanceMiles, "0.32");
});

test("snapshots a template when recording a completed cardio workout", () => {
  const log = createCardioWorkoutLog(
    {
      exercise: { name: "Treadmill" },
      format: "steady",
      id: "template-1",
      name: "Treadmill easy",
      prescription: { plannedDurationSeconds: 1800 },
    },
    { durationMinutes: "28", distanceMiles: "3" },
    "Felt good",
    "2026-11-25T10:00:00.000Z"
  );

  assert.deepEqual(log.exercise, { name: "Treadmill" });
  assert.equal(log.notes, "Felt good");
  assert.deepEqual(log.results, {
    distanceMeters: 4828.032,
    durationSeconds: 1680,
  });
  assert.equal(log.startedAt, "2026-11-25T10:00:00.000Z");
  assert.equal(log.templateId, "template-1");
  assert.notEqual(log.prescription, undefined);
});

test("uses the recorded timer duration over a manual duration override", () => {
  const log = createCardioWorkoutLog(
    {
      exercise: { name: "Treadmill" },
      format: "steady",
      id: "template-1",
      name: "Treadmill easy",
      prescription: {},
    },
    { durationMinutes: "28" },
    "",
    "2026-11-25T10:00:00.000Z",
    1687
  );

  assert.equal(log.results.durationSeconds, 1687);
});

test("stores normalized heart-rate samples and a summary with a cardio log", () => {
  const samples = [
    { beatsPerMinute: 142.24, sampledAt: "2026-11-25T10:01:00.000Z" },
    { beatsPerMinute: 121, sampledAt: "2026-11-25T10:00:00.000Z" },
    { beatsPerMinute: 130, sampledAt: "not-a-date" },
    { beatsPerMinute: 141.7, sampledAt: "2026-11-25T10:01:00.000Z" },
  ];
  const summary = summarizeCardioHeartRateSamples(samples, {
    endAt: "2026-11-25T10:02:00.000Z",
    startedAt: "2026-11-25T10:00:00.000Z",
  });

  assert.deepEqual(summary, {
    averageBeatsPerMinute: 131.4,
    maximumBeatsPerMinute: 141.7,
    minimumBeatsPerMinute: 121,
    samples: [
      { beatsPerMinute: 121, sampledAt: "2026-11-25T10:00:00.000Z" },
      { beatsPerMinute: 141.7, sampledAt: "2026-11-25T10:01:00.000Z" },
    ],
  });

  const log = createCardioWorkoutLog(
    { exercise: { name: "Bike" }, format: "steady", id: "bike", name: "Bike" },
    {},
    "",
    "2026-11-25T10:00:00.000Z",
    null,
    samples
  );

  assert.deepEqual(log.results.heartRate.samples, summary.samples);
  assert.equal(log.results.heartRate.averageBeatsPerMinute, 131.4);
});

test("retains an external monitor name with saved heart-rate samples", () => {
  const log = createCardioWorkoutLog(
    { exercise: { name: "Bike" }, format: "steady", id: "bike", name: "Bike" },
    {},
    "",
    "2026-11-25T10:00:00.000Z",
    60,
    [
      {
        beatsPerMinute: 128,
        sampledAt: "2026-11-25T10:00:10.000Z",
        sourceName: "COROS HEART RATE A8226C",
      },
    ]
  );

  assert.deepEqual(log.results.heartRate.samples, [
    {
      beatsPerMinute: 128,
      sampledAt: "2026-11-25T10:00:10.000Z",
      sourceName: "COROS HEART RATE A8226C",
    },
  ]);
  assert.deepEqual(log.results.heartRate.source, {
    collectionMethod: "bluetoothLE",
    deviceName: "COROS HEART RATE A8226C",
    sensorType: "armOptical",
  });
});

test("keeps optional cool-down heart rate separate from workout heart rate", () => {
  const samples = [
    { beatsPerMinute: 150, sampledAt: "2026-11-25T10:00:00.000Z" },
    { beatsPerMinute: 145, sampledAt: "2026-11-25T10:01:00.000Z" },
    { beatsPerMinute: 132, sampledAt: "2026-11-25T10:02:30.000Z" },
    { beatsPerMinute: 116, sampledAt: "2026-11-25T10:04:00.000Z" },
  ];
  const log = createCardioWorkoutLog(
    { exercise: { name: "Bike" }, format: "steady", id: "bike", name: "Bike" },
    {},
    "",
    "2026-11-25T10:00:00.000Z",
    120,
    samples,
    {
      coolDown: {
        endedAt: "2026-11-25T10:04:00.000Z",
        startedAt: "2026-11-25T10:02:00.000Z",
        workoutTimerDurationSeconds: 120,
      },
      heartRateEndAt: "2026-11-25T10:04:00.000Z",
    }
  );

  assert.deepEqual(
    log.results.heartRate.samples.map((sample) => sample.beatsPerMinute),
    [150, 145]
  );
  assert.deepEqual(
    log.results.coolDownHeartRate.samples.map((sample) => sample.beatsPerMinute),
    [132, 116]
  );
  assert.equal(log.results.coolDownHeartRate.durationSeconds, 120);
  assert.equal(log.results.coolDownHeartRate.heartRateChangeBeatsPerMinute, -16);
  assert.equal(log.results.durationSeconds, 120);
});

test("creates a portable JSON export envelope for a completed cardio workout", () => {
  const workout = {
    completedAt: "2026-12-01T16:00:00.000Z",
    exercise: { name: "Treadmill" },
    id: "log-1",
    results: { heartRate: { averageBeatsPerMinute: 128 } },
    templateName: "Interval run",
  };
  const exported = createCardioWorkoutExport(
    workout,
    new Date("2026-12-01T18:00:00.000Z")
  );

  assert.deepEqual(exported, {
    exportedAt: "2026-12-01T18:00:00.000Z",
    format: "workout-app.completed-cardio-workout",
    formatVersion: 3,
    workout,
  });
  assert.equal(getCardioWorkoutExportFilename(workout), "2026-12-01-interval-run.json");
});

test("adds the latest available body-weight measurement to a cardio export", () => {
  const latestBodyWeightMeasurement = getLatestBodyWeightMeasurement([
    { date: "2026-11-28", unit: "lb", weight: 169.4 },
    { date: "2026-12-01", unit: "lb", weight: 168.8 },
  ]);
  const exported = createCardioWorkoutExport(
    { id: "log-2" },
    new Date("2026-12-01T18:00:00.000Z"),
    { latestBodyWeightMeasurement }
  );

  assert.deepEqual(exported.bodyMeasurements, {
    latestBodyWeight: {
      measuredOn: "2026-12-01",
      measurementType: "bodyWeight",
      unit: "lb",
      value: 168.8,
    },
  });
});

test("persists cardio summary metrics in canonical units and creates phase segments", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      recoveryDurationSeconds: "30",
      rounds: "2",
      workDurationSeconds: "60",
      workSpeedMph: "7.5",
    },
  });
  const log = createCardioWorkoutLog(
    {
      exercise: { name: "Treadmill" },
      format: CARDIO_WORKOUT_FORMATS.hiit,
      id: "treadmill",
      name: "Intervals",
      prescription,
    },
    {
      elevationGainFeet: "120",
      elevationLossFeet: "35",
      minimumMovingSpeedMph: "3.2",
      movingDurationMinutes: "2.5",
    },
    "",
    "2026-11-25T10:00:00.000Z",
    135
  );

  assert.equal(log.results.movingDurationSeconds, 150);
  assert.equal(log.results.minimumMovingSpeedMetersPerSecond, 1.430528);
  assert.equal(log.results.elevationGainMeters, 36.576);
  assert.equal(log.results.elevationLossMeters, 10.668);
  assert.deepEqual(log.segments.map((segment) => ({
    elapsedEndSeconds: segment.elapsedEndSeconds,
    elapsedStartSeconds: segment.elapsedStartSeconds,
    phaseKind: segment.phaseKind,
  })), [
    { elapsedEndSeconds: 60, elapsedStartSeconds: 0, phaseKind: "work" },
    { elapsedEndSeconds: 90, elapsedStartSeconds: 60, phaseKind: "recovery" },
    { elapsedEndSeconds: 135, elapsedStartSeconds: 90, phaseKind: "work" },
  ]);
  assert.deepEqual(createCardioWorkoutSegments(prescription, 0).map((segment) => segment.phaseKind), [
    "work",
    "recovery",
    "work",
    "recovery",
  ]);
});

test("omits empty optional completion values", () => {
  assert.deepEqual(normalizeCardioResults({ durationMinutes: "" }), {});
});

test("excludes passive Rest from the default moving duration", () => {
  const defaults = createCardioCompletionDefaults(
    normalizeCardioPrescription({
      format: CARDIO_WORKOUT_FORMATS.steady,
      values: {
        cooldownDurationSeconds: "30",
        restDurationSeconds: "300",
        workDurationSeconds: "120",
      },
    })
  );

  assert.equal(defaults.durationMinutes, "7.5");
  assert.equal(defaults.movingDurationMinutes, "2.5");
});

test("does not let passive Rest blank prescribed completion defaults", () => {
  const defaults = createCardioCompletionDefaults(
    normalizeCardioPrescription({
      format: CARDIO_WORKOUT_FORMATS.steady,
      values: {
        cooldownCadenceRpm: "90",
        cooldownDurationSeconds: "30",
        cooldownGradePercent: "3",
        cooldownPowerWatts: "175",
        cooldownResistance: "8",
        cooldownSpeedMph: "5",
        restDurationSeconds: "300",
        workCadenceRpm: "90",
        workDurationSeconds: "120",
        workGradePercent: "3",
        workPowerWatts: "175",
        workResistance: "8",
        workSpeedMph: "5",
      },
    })
  );

  assert.equal(defaults.averageSpeedMph, "5");
  assert.equal(defaults.cadenceRpm, "90");
  assert.equal(defaults.gradePercent, "3");
  assert.equal(defaults.maxSpeedMph, "5");
  assert.equal(defaults.minimumMovingSpeedMph, "5");
  assert.equal(defaults.powerWatts, "175");
  assert.equal(defaults.resistance, "8");
});

test("records actual phase timing, skipped phases, pauses, and passive recovery separately", () => {
  const prescription = normalizeCardioPrescription({
    format: CARDIO_WORKOUT_FORMATS.hiit,
    values: {
      recoveryDurationSeconds: "60",
      restDurationSeconds: "300",
      rounds: "1",
      warmupDurationSeconds: "60",
      workDurationSeconds: "120",
    },
  });
  const log = createCardioWorkoutLog(
    {
      exercise: { name: "Treadmill" },
      format: CARDIO_WORKOUT_FORMATS.hiit,
      id: "timing-test",
      name: "Timing test",
      prescription,
    },
    {},
    "",
    "2026-12-03T10:00:00.000Z",
    525,
    [],
    {
      actualPhaseExecutions: [
        {
          actualElapsedEndSeconds: 45,
          actualElapsedStartSeconds: 0,
          actualEndedAt: "2026-12-03T10:00:45.000Z",
          actualStartedAt: "2026-12-03T10:00:00.000Z",
          phaseIndex: 0,
        },
        {
          // This phase was extended to 180 active seconds, including a
          // three-minute pause that advances wall time but not active elapsed.
          actualElapsedEndSeconds: 225,
          actualElapsedStartSeconds: 45,
          actualEndedAt: "2026-12-03T10:06:45.000Z",
          actualStartedAt: "2026-12-03T10:00:45.000Z",
          phaseIndex: 1,
        },
        {
          actualElapsedEndSeconds: 225,
          actualElapsedStartSeconds: 225,
          actualEndedAt: "2026-12-03T10:06:45.000Z",
          actualStartedAt: "2026-12-03T10:06:45.000Z",
          phaseIndex: 2,
        },
        {
          actualElapsedEndSeconds: 525,
          actualElapsedStartSeconds: 225,
          actualEndedAt: "2026-12-03T10:11:45.000Z",
          actualStartedAt: "2026-12-03T10:06:45.000Z",
          phaseIndex: 3,
        },
      ],
      endedAt: "2026-12-03T10:11:45.000Z",
      recoveryPosture: "seated",
      subjectiveFeedback: {
        cardiovascularRpe: "2.5",
        lowerBodyFatigue: "1",
        notes: "Comfortable throughout.",
        talkTest: "normalConversation",
      },
    }
  );

  assert.equal(log.endedAt, "2026-12-03T10:11:45.000Z");
  assert.equal(log.results.durationSeconds, 525);
  assert.equal(log.results.movingDurationSeconds, 225);
  assert.deepEqual(log.segments.map((segment) => segment.results.actualDurationSeconds), [45, 180, 0, 300]);
  assert.deepEqual(log.segments[2].results, {
    actualDurationSeconds: 0,
    actualElapsedEndSeconds: 225,
    actualElapsedStartSeconds: 225,
    actualEndedAt: "2026-12-03T10:06:45.000Z",
    actualStartedAt: "2026-12-03T10:06:45.000Z",
  });
  assert.equal(log.segments[3].results.recoveryType, "passive");
  assert.equal(log.segments[3].results.posture, "seated");
  assert.deepEqual(log.results.subjectiveFeedback, {
    cardiovascularRpe: 2.5,
    lowerBodyFatigue: 1,
    notes: "Comfortable throughout.",
    talkTest: "normalConversation",
  });
});

test("keeps only valid optional subjective feedback values", () => {
  assert.deepEqual(
    normalizeCardioSubjectiveFeedback({
      cardiovascularRpe: "2.25",
      lowerBodyFatigue: "11",
      notes: "",
      talkTest: "not-an-option",
    }),
    {}
  );
});
