import assert from "node:assert/strict";
import test from "node:test";
import {
  CARDIO_COMPANION_MODE_KEY,
  readCardioCompanionMode,
  writeCardioCompanionMode,
} from "../src/companion/cardioCompanionMode.js";

function createStorage() {
  const values = new Map();

  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test("Cardio Companion mode is disabled unless this device opts in", () => {
  const storage = createStorage();

  assert.equal(readCardioCompanionMode(storage), false);
  storage.setItem(CARDIO_COMPANION_MODE_KEY, "anything-else");
  assert.equal(readCardioCompanionMode(storage), false);
});

test("Cardio Companion mode stores and clears only its local feature flag", () => {
  const storage = createStorage();

  writeCardioCompanionMode(true, storage);
  assert.equal(storage.getItem(CARDIO_COMPANION_MODE_KEY), "enabled");
  assert.equal(readCardioCompanionMode(storage), true);

  writeCardioCompanionMode(false, storage);
  assert.equal(storage.getItem(CARDIO_COMPANION_MODE_KEY), null);
  assert.equal(readCardioCompanionMode(storage), false);
});
