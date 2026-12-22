import test from "node:test";
import assert from "node:assert/strict";
import {
  createOutdoorWorkoutLog,
  getOutdoorPointDistanceMeters,
  summarizeOutdoorWorkout,
} from "../src/utils/outdoorWorkouts.js";
import {
  createCloudCardioResults,
  hydrateCardioCloudResults,
} from "../src/utils/cardioCloudSerialization.js";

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
  assert.equal(summary.elevationGainMeters, 4);
  assert.equal(summary.elevationLossMeters, 4);
  assert.equal(summary.samples.length, 3);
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
    endAt: "2026-12-21T14:03:00.000Z",
    heartRateSamples: [{ beatsPerMinute: 118, sampledAt: "2026-12-21T14:01:00.000Z", sourceName: "Apple Watch" }],
    routePoints,
    startedAt,
  });

  assert.equal(log.format, "outdoor");
  assert.equal(log.templateName, "Outdoor Walk");
  assert.equal(log.outdoor.routePoints.length, 3);
  assert.equal(log.results.heartRate.samples[0].beatsPerMinute, 118);
});

test("keeps outdoor route data in the cardio cloud results envelope", () => {
  const log = createOutdoorWorkoutLog({
    activityType: "run",
    endAt: "2026-12-21T14:03:00.000Z",
    routePoints,
    startedAt,
  });
  const cloudResults = createCloudCardioResults(log);
  const hydrated = hydrateCardioCloudResults({ results: cloudResults });

  assert.equal(cloudResults._outdoor.routePoints.length, 3);
  assert.equal(hydrated.outdoor.routePoints[1].latitude, routePoints[1].latitude);
  assert.equal(hydrated.results._outdoor, undefined);
});
