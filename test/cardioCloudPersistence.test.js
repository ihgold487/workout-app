import assert from "node:assert/strict";
import test from "node:test";
import { describeCardioCloudUploadFailure } from "../src/utils/cardioCloudPersistence.js";

test("explains an outdoor database constraint failure without discarding the workout", () => {
  assert.match(
    describeCardioCloudUploadFailure({
      message: 'new row violates check constraint "cardio_workout_logs_workout_format_check"',
    }),
    /outdoor cardio workouts/i
  );
});

test("identifies missing cardio metric migrations from a cloud failure", () => {
  assert.match(
    describeCardioCloudUploadFailure({
      message: "Could not find the 'calories_kilocalories' column of 'cardio_workout_logs' in the schema cache",
    }),
    /cardio summary fields/i
  );
});
