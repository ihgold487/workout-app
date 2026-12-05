import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_AI_PLAN_REP_TOLERANCE,
  getImportedAiPlanMinimumReps,
} from "../src/utils/aiPlanRepPrescription.js";

test("AI draft imports materialize the documented repetition tolerance", () => {
  assert.equal(DEFAULT_AI_PLAN_REP_TOLERANCE, 2);
  assert.equal(getImportedAiPlanMinimumReps(undefined, 10), 8);
  assert.equal(getImportedAiPlanMinimumReps(null, 6), 4);
  assert.equal(getImportedAiPlanMinimumReps(undefined, 1), 1);
});

test("AI draft imports preserve explicit ranges and fixed prescriptions", () => {
  assert.equal(getImportedAiPlanMinimumReps(8, 10), 8);
  assert.equal(getImportedAiPlanMinimumReps(10, 10), 10);
  assert.equal(getImportedAiPlanMinimumReps(12, 10), 10);
  assert.equal(getImportedAiPlanMinimumReps(undefined, ""), null);
});
