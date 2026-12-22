import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_DELOAD_RIR,
  DEFAULT_DELOAD_SETS,
  isCustomDeloadPrescription,
} from "../src/utils/deloadPrescription.js";

test("the default deload prescription is two sets at five RIR", () => {
  assert.equal(DEFAULT_DELOAD_SETS, "2");
  assert.equal(DEFAULT_DELOAD_RIR, "5");
  assert.equal(
    isCustomDeloadPrescription({
      isDeload: true,
      rir: DEFAULT_DELOAD_RIR,
      sets: DEFAULT_DELOAD_SETS,
    }),
    false
  );
});

test("a deload is custom only when its sets or RIR differs from the defaults", () => {
  assert.equal(
    isCustomDeloadPrescription({ isDeload: true, rir: "4", sets: "2" }),
    true
  );
  assert.equal(
    isCustomDeloadPrescription({ isDeload: true, rir: "5", sets: "3" }),
    true
  );
  assert.equal(
    isCustomDeloadPrescription({ isDeload: false, rir: "4", sets: "3" }),
    false
  );
});
