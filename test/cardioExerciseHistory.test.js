import assert from "node:assert/strict";
import test from "node:test";
import {
  filterCardioExerciseHistory,
  getCardioExerciseHistory,
  summarizeRecentCardioExerciseHistory,
} from "../src/utils/cardioExerciseHistory.js";

const treadmill = { equipment: "Treadmill", id: 7, name: "Treadmill" };

test("groups cardio history by exercise and orders it newest first", () => {
  const history = getCardioExerciseHistory(treadmill, [
    { completedAt: "2026-11-10T10:00:00.000Z", exercise: { equipment: "Treadmill", exerciseId: 7, name: "Treadmill" }, id: "older" },
    { completedAt: "2026-11-20T10:00:00.000Z", exercise: { equipment: "Road", exerciseId: 8, name: "Bike" }, id: "bike" },
    { completedAt: "2026-11-25T10:00:00.000Z", exercise: { equipment: "Treadmill", exerciseId: 7, name: "Treadmill" }, id: "newer" },
  ]);

  assert.deepEqual(history.map((log) => log.id), ["newer", "older"]);
  assert.deepEqual(filterCardioExerciseHistory(history, "hiit"), []);
});

test("summarizes only the last thirty days of cardio activity", () => {
  const summary = summarizeRecentCardioExerciseHistory([
    { completedAt: "2026-10-26T12:00:00.000Z", results: { distanceMeters: 5000, durationSeconds: 1800 } },
    { completedAt: "2026-11-01T12:00:00.000Z", results: { distanceMeters: 3200, durationSeconds: 1500 } },
    { completedAt: "2026-11-29T12:00:00.000Z", results: { distanceMeters: 1000, durationSeconds: 600 } },
  ], "2026-11-30T12:00:00.000Z");

  assert.deepEqual(summary, { distanceMeters: 4200, durationSeconds: 2100, sessions: 2 });
});
