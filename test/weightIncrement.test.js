import test from "node:test";
import assert from "node:assert/strict";

import {
  getAvailableMinimumWeightIncrements,
  getExerciseWeightIncrement,
} from "../src/utils/weightIncrement.js";

test("a saved minimum increment overrides an exercise's equipment default", () => {
  assert.equal(
    getExerciseWeightIncrement({
      equipment: ["Barbell"],
      minimumWeightIncrement: 5,
    }),
    5
  );
});

test("minimum-increment choices use usable pairs of the relevant plates", () => {
  assert.deepEqual(
    getAvailableMinimumWeightIncrements(
      { equipment: ["Dumbbells"] },
      {
        oneInch: [
          { count: 2, weight: 1.25 },
          { count: 1, weight: 2.5 },
          { count: 4, weight: 5 },
        ],
        twoInch: [{ count: 2, weight: 0.5 }],
      }
    ),
    [2.5, 10]
  );
});

test("cable exercises can use individual available plate sizes", () => {
  assert.deepEqual(
    getAvailableMinimumWeightIncrements(
      { equipment: ["Cable"] },
      {
        oneInch: [{ count: 1, weight: 1.25 }],
        twoInch: [
          { count: 1, weight: 2.5 },
          { count: 1, weight: 5 },
        ],
      }
    ),
    [1.25, 2.5, 5]
  );
});
