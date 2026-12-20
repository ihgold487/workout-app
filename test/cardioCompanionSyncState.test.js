import assert from "node:assert/strict";
import test from "node:test";
import {
  getCardioCompanionSyncHealth,
  readCardioCompanionLastSyncAt,
  writeCardioCompanionLastSyncAt,
} from "../src/companion/cardioCompanionSyncState.js";

function createStorage() {
  const values = new Map();

  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test("Cardio Companion sync health distinguishes local, refresh, synced, and attention states", () => {
  assert.deepEqual(getCardioCompanionSyncHealth(), { state: "local" });
  assert.deepEqual(
    getCardioCompanionSyncHealth({ signedIn: true }),
    { state: "needs-refresh" }
  );
  assert.deepEqual(
    getCardioCompanionSyncHealth({
      refreshing: true,
      signedIn: true,
    }),
    { state: "checking" }
  );
  assert.deepEqual(
    getCardioCompanionSyncHealth({
      lastSyncedAt: "2026-12-19T15:00:00.000Z",
      signedIn: true,
    }),
    { state: "synced" }
  );
  assert.deepEqual(
    getCardioCompanionSyncHealth({
      signedIn: true,
      syncStatus: "Auto sync failed: connection lost.",
    }),
    { state: "attention" }
  );
  assert.deepEqual(
    getCardioCompanionSyncHealth({
      signedIn: true,
      syncStatus: "Cardio refresh unavailable: This device is offline.",
    }),
    { state: "attention" }
  );
});

test("Cardio Companion records the last confirmed refresh separately for each user", () => {
  const storage = createStorage();
  const timestamp = "2026-12-19T15:00:00.000Z";

  writeCardioCompanionLastSyncAt("user-a", timestamp, storage);

  assert.equal(readCardioCompanionLastSyncAt("user-a", storage), timestamp);
  assert.equal(readCardioCompanionLastSyncAt("user-b", storage), "");
});
