import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createOutdoorWorkoutLog,
  estimateOutdoorElevation,
  getOutdoorPointDistanceMeters,
  summarizeOutdoorWorkout,
} from "../src/utils/outdoorWorkouts.js";
import {
  createCloudCardioResults,
  hydrateCardioCloudResults,
} from "../src/utils/cardioCloudSerialization.js";
import { createCardioWorkoutExport } from "../src/utils/cardioWorkouts.js";

const startedAt = "2026-12-21T14:00:00.000Z";
const routePoints = [
  { altitudeMeters: 200, horizontalAccuracyMeters: 6, latitude: 42.3314, longitude: -83.0458, sampledAt: startedAt, speedMetersPerSecond: 0 },
  { altitudeMeters: 204, horizontalAccuracyMeters: 5, latitude: 42.3319, longitude: -83.0458, sampledAt: "2026-12-21T14:01:00.000Z", speedMetersPerSecond: 1.1 },
  { altitudeMeters: 200, horizontalAccuracyMeters: 5, latitude: 42.3324, longitude: -83.0458, sampledAt: "2026-12-21T14:02:00.000Z", speedMetersPerSecond: 1.2 },
];

test("calculates GPS distance between outdoor route points", () => {
  const distance = getOutdoorPointDistanceMeters(routePoints[0], routePoints[1]);
  assert.ok(distance > 50 && distance < 60);
});

test("summarizes outdoor route samples while excluding paused time", () => {
  const summary = summarizeOutdoorWorkout({
    endAt: "2026-12-21T14:03:00.000Z",
    pauseIntervals: [{ startedAt: "2026-12-21T14:01:30.000Z", endedAt: "2026-12-21T14:02:00.000Z" }],
    routePoints,
    startedAt,
  });

  assert.equal(summary.durationSeconds, 180);
  assert.equal(summary.movingDurationSeconds, 150);
  assert.ok(summary.distanceMeters > 100);
  // A single up/down spike is not treated as real climbing.
  assert.equal(summary.elevationGainMeters, undefined);
  assert.equal(summary.elevationLossMeters, undefined);
  assert.equal(summary.elevationCalculation.method, "median3-hysteresis");
  assert.equal(summary.samples.length, 3);
  assert.ok(summary.averagePaceSecondsPerMile > 0);
});

test("creates selected half-mile splits from an outdoor route", () => {
  const summary = summarizeOutdoorWorkout({
    endAt: "2026-12-21T14:30:00.000Z",
    routePoints: [
      { horizontalAccuracyMeters: 5, latitude: 42.3314, longitude: -83.0458, sampledAt: startedAt, speedMetersPerSecond: 0 },
      { horizontalAccuracyMeters: 5, latitude: 42.3514, longitude: -83.0458, sampledAt: "2026-12-21T14:30:00.000Z", speedMetersPerSecond: 1.3 },
    ],
    splitDistanceMiles: 0.5,
    startedAt,
  });

  assert.ok(summary.splits.length >= 2);
  assert.equal(summary.splits[0].distanceMiles, 0.5);
  assert.ok(summary.splits[0].paceSecondsPerMile > 0);
  assert.ok(summary.mileSplits.length >= 1);
  assert.equal(summary.mileSplits[0].distanceMiles, 1);
  assert.ok(summary.mileSplits[0].paceSecondsPerMile > 0);
});

function pointAtDistance(distanceMeters, elapsedSeconds) {
  return {
    horizontalAccuracyMeters: 5,
    latitude: 0,
    longitude: distanceMeters / 6_371_000 * 180 / Math.PI,
    sampledAt: new Date(Date.parse(startedAt) + elapsedSeconds * 1000).toISOString(),
    speedMetersPerSecond: distanceMeters / Math.max(elapsedSeconds, 1),
  };
}

test("stores both selected and full-mile splits with final partials", () => {
  const distanceMeters = 1.25 * 1_609.344;
  const summary = summarizeOutdoorWorkout({
    endAt: new Date(Date.parse(startedAt) + 1_200_000).toISOString(),
    routePoints: [pointAtDistance(0, 0), pointAtDistance(distanceMeters, 1_200)],
    splitDistanceMiles: 0.5,
    startedAt,
  });

  assert.deepEqual(summary.splits.map((split) => split.isPartial || false), [false, false, true]);
  assert.equal(summary.splits.at(-1).targetDistanceMiles, 0.5);
  assert.ok(Math.abs(summary.splits.at(-1).distanceMiles - 0.25) < 0.001);
  assert.deepEqual(summary.mileSplits.map((split) => split.isPartial || false), [false, true]);
  assert.equal(summary.mileSplits.at(-1).targetDistanceMiles, 1);
  assert.ok(Math.abs(summary.mileSplits.at(-1).distanceMiles - 0.25) < 0.001);
  assert.ok(Math.abs(summary.splits.reduce((sum, split) => sum + split.distanceMiles, 0) - 1.25) < 0.001);
});

test("does not create a partial split for an exact split boundary", () => {
  const distanceMeters = 1_609.344;
  const summary = summarizeOutdoorWorkout({
    endAt: new Date(Date.parse(startedAt) + 1_000_000).toISOString(),
    routePoints: [pointAtDistance(0, 0), pointAtDistance(distanceMeters, 1_000)],
    splitDistanceMiles: 1,
    startedAt,
  });

  assert.equal(summary.splits.length, 1);
  assert.equal(summary.splits[0].isPartial, undefined);
  assert.equal(summary.mileSplits.length, 1);
});

test("partial splits use moving time and exclude a paused interval", () => {
  const distanceMeters = 0.75 * 1_609.344;
  const summary = summarizeOutdoorWorkout({
    endAt: new Date(Date.parse(startedAt) + 1_200_000).toISOString(),
    pauseIntervals: [{
      startedAt: new Date(Date.parse(startedAt) + 450_000).toISOString(),
      endedAt: new Date(Date.parse(startedAt) + 750_000).toISOString(),
    }],
    routePoints: [pointAtDistance(0, 0), pointAtDistance(distanceMeters, 1_200)],
    splitDistanceMiles: 1,
    startedAt,
  });

  assert.equal(summary.movingDurationSeconds, 900);
  assert.equal(summary.splits.length, 1);
  assert.equal(summary.splits[0].isPartial, true);
  assert.equal(summary.splits[0].elapsedSeconds, 900);
  assert.ok(Math.abs(summary.splits[0].paceSecondsPerMile - 1_200) <= 1);
});

test("elevation estimator captures sustained grades while suppressing jitter and isolated spikes", () => {
  const elevation = (values) => estimateOutdoorElevation(values.map((altitudeMeters, index) => ({
    altitudeMeters,
    sampledAt: new Date(Date.parse(startedAt) + index * 10_000).toISOString(),
    verticalAccuracyMeters: 3,
  })));

  assert.equal(elevation([100, 101, 102, 103, 104, 105, 106]).elevationGainMeters, 5);
  assert.equal(elevation([106, 105, 104, 103, 102, 101, 100]).elevationLossMeters, 5);
  assert.equal(elevation([100, 101, 99, 102, 98, 101, 100]).elevationGainMeters, null);
  assert.equal(elevation([100, 100, 130, 100, 100]).elevationGainMeters, null);
});

test("December 27 route retains raw data and produces a non-spike elevation estimate", async (t) => {
  let exported;
  try {
    exported = JSON.parse(await readFile("/Users/ira/Downloads/2026-12-27-outdoor-walk.json", "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      t.skip("December 27 validation export is not present in this development environment");
      return;
    }
    throw error;
  }
  const workout = exported.workout;
  const route = workout.outdoor.routePoints;
  const estimate = estimateOutdoorElevation(route);
  const rawPositiveChanges = route.slice(1).reduce((total, point, index) => {
    const previous = Number(route[index].altitudeMeters);
    const current = Number(point.altitudeMeters);
    return Number.isFinite(previous) && Number.isFinite(current)
      ? total + Math.max(0, current - previous)
      : total;
  }, 0);

  assert.equal(route.length, 112);
  assert.equal(estimate.metadata.method, "median3-hysteresis");
  assert.ok(estimate.elevationGainMeters > 10);
  assert.ok(estimate.elevationGainMeters < rawPositiveChanges);
  assert.equal(route[0].altitudeMeters, workout.outdoor.routePoints[0].altitudeMeters);
});

test("does not turn stationary GPS drift into distance or average speed", () => {
  const stationaryDrift = [
    { horizontalAccuracyMeters: 5, latitude: 42.3314, longitude: -83.0458, sampledAt: startedAt, speedMetersPerSecond: 0.72 },
    { horizontalAccuracyMeters: 5, latitude: 42.33155, longitude: -83.0458, sampledAt: "2026-12-21T14:00:20.000Z", speedMetersPerSecond: 0.77 },
  ];
  const summary = summarizeOutdoorWorkout({
    endAt: "2026-12-21T14:00:30.000Z",
    routePoints: stationaryDrift,
    startedAt,
  });

  assert.equal(summary.distanceMeters, undefined);
  assert.equal(summary.averageSpeedMetersPerSecond, undefined);
  assert.equal(summary.samples.length, 1);
});

test("creates a portable outdoor cardio log with route and heart-rate series", () => {
  const log = createOutdoorWorkoutLog({
    activityType: "walk",
    bodyWeightEntries: [{ date: "2026-12-21", unit: "lb", weight: 180 }],
    endAt: "2026-12-21T14:03:00.000Z",
    heartRateSamples: [{ beatsPerMinute: 118, sampledAt: "2026-12-21T14:01:00.000Z", sourceName: "COROS HR31" }],
    routePoints,
    startedAt,
  });

  assert.equal(log.format, "outdoor");
  assert.equal(log.templateName, "Outdoor Walk");
  assert.equal(log.outdoor.routePoints.length, 3);
  assert.equal(log.results.heartRate.samples[0].beatsPerMinute, 118);
  assert.equal(log.results.heartRate.samples[0].sourceName, "COROS HR31");
  assert.equal(log.results.caloriesEstimated, true);
  assert.ok(log.results.caloriesKilocalories > 0);
  assert.equal(log.results.calorieEstimateMetadata.calorieClassification, "gross");
  assert.equal(log.results.calorieEstimateMetadata.bodyWeight.source, "bodyWeightLog");
});

test("keeps outdoor route data in the cardio cloud results envelope", () => {
  const log = createOutdoorWorkoutLog({
    activityType: "run",
    bodyWeightEntries: [{ date: "2026-12-21", unit: "lb", weight: 180 }],
    endAt: "2026-12-21T14:03:00.000Z",
    routePoints,
    startedAt,
  });
  const cloudResults = createCloudCardioResults(log);
  const hydrated = hydrateCardioCloudResults({ results: cloudResults });

  assert.equal(cloudResults._outdoor.routePoints.length, 3);
  assert.equal(hydrated.outdoor.routePoints[1].latitude, routePoints[1].latitude);
  assert.equal(
    hydrated.results.averagePaceSecondsPerMile,
    log.results.averagePaceSecondsPerMile
  );
  assert.equal(
    hydrated.results.caloriesKilocalories,
    log.results.caloriesKilocalories
  );
  assert.equal(hydrated.results.caloriesEstimated, true);
  assert.equal(hydrated.results._outdoor, undefined);
});

test("outdoor metadata survives local export and repeated cloud serialization", () => {
  const log = createOutdoorWorkoutLog({
    activityType: "walk",
    bodyWeightEntries: [{ date: "2026-12-21", unit: "lb", weight: 180 }],
    endAt: "2026-12-21T14:03:00.000Z",
    heartRateDiagnostics: {
      lifecycleEvents: [{ at: "2026-12-21T14:01:00.000Z", type: "appForegrounded" }],
      native: { bufferedSamples: 2 },
      signalInterruptions: [],
      version: 1,
    },
    heartRateMetadata: { collectionMethod: "bluetoothLE", deviceName: "COROS Heart Rate", sensorType: "armOptical" },
    heartRateSamples: [
      { beatsPerMinute: 110, sampledAt: "2026-12-21T14:01:00.000Z", sourceName: "COROS Heart Rate" },
      { beatsPerMinute: 112, sampledAt: "2026-12-21T14:02:00.000Z", sourceName: "COROS Heart Rate" },
    ],
    routePoints,
    splitDistanceMiles: 0.5,
    startedAt,
  });
  const fromExport = JSON.parse(JSON.stringify(createCardioWorkoutExport(log))).workout;
  const firstCloudResults = createCloudCardioResults(fromExport);
  const firstHydrated = hydrateCardioCloudResults({ results: firstCloudResults });
  const restored = { ...fromExport, outdoor: firstHydrated.outdoor, results: firstHydrated.results };
  const secondCloudResults = createCloudCardioResults(restored);
  const secondHydrated = hydrateCardioCloudResults({ results: secondCloudResults });

  assert.equal(secondHydrated.outdoor.splitDistanceMiles, 0.5);
  assert.equal(secondHydrated.results.splits.at(-1).isPartial, true);
  assert.equal(secondHydrated.results.heartRate.source.sensorType, "armOptical");
  assert.equal(secondHydrated.results.heartRate.diagnostics.native.bufferedSamples, 2);
  assert.deepEqual(secondHydrated.results.calorieEstimateMetadata, log.results.calorieEstimateMetadata);
});
