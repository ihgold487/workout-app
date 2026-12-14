import assert from "node:assert/strict";
import test from "node:test";
import {
  getBloodPressureAverage,
  getLatestBloodPressureSession,
  normalizeBloodPressureReadings,
} from "../src/utils/bloodPressure.js";

test("blood-pressure sessions retain valid individual readings and calculate their average", () => {
  const readings = normalizeBloodPressureReadings([
    { systolic: 124, diastolic: 78, pulse: 72 },
    { systolic: 120, diastolic: 80, pulse: 68 },
    { systolic: 118, diastolic: 76, pulse: 70 },
  ]);

  assert.equal(readings.length, 3);
  assert.deepEqual(getBloodPressureAverage(readings), {
    systolic: 121,
    diastolic: 78,
    pulse: 70,
  });
});

test("blood-pressure validation rejects invalid and inverted readings", () => {
  assert.deepEqual(
    normalizeBloodPressureReadings([
      { systolic: 120, diastolic: 80, pulse: 70 },
      { systolic: 80, diastolic: 120, pulse: 70 },
      { systolic: 260, diastolic: 85, pulse: 70 },
      { systolic: 120, diastolic: 80, pulse: 250 },
    ]),
    [{ systolic: 120, diastolic: 80, pulse: 70 }]
  );
});

test("latest blood-pressure session is selected by timestamp", () => {
  const latest = getLatestBloodPressureSession([
    {
      id: "morning",
      recordedAt: "2026-12-10T08:00:00.000Z",
      readings: [{ systolic: 120, diastolic: 80, pulse: 70 }],
    },
    {
      id: "evening",
      recordedAt: "2026-12-10T20:00:00.000Z",
      readings: [{ systolic: 118, diastolic: 76, pulse: 68 }],
    },
  ]);

  assert.equal(latest.id, "evening");
});
