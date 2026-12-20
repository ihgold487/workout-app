import assert from "node:assert/strict";
import test from "node:test";
import { getCardioCompanionSyncDomains } from "../src/companion/cardioCompanionSync.js";

test("Cardio Companion allows only the cardio sync domain", () => {
  assert.deepEqual(
    getCardioCompanionSyncDomains([
      "cardio",
      "exercisePreferences",
      "history",
      "plans",
      "plateInventory",
      "workouts",
    ]),
    ["cardio"]
  );
});

test("Cardio Companion does not queue a sync for non-cardio changes", () => {
  assert.deepEqual(
    getCardioCompanionSyncDomains(["history", "plans", "workouts"]),
    []
  );
});
