import test from "node:test";
import assert from "node:assert/strict";

import { getCloudBackupHealth } from "../src/utils/cloudBackupHealth.js";

test("cloud backup health prioritizes a failure over queued data", () => {
  assert.deepEqual(
    getCloudBackupHealth({
      normalizedSyncDirtyDomains: ["history"],
      signedIn: true,
      syncStatus: "Auto sync failed: missing column.",
    }),
    { failureSource: "normalized", state: "attention" }
  );
});

test("cloud backup health recognizes pending workout and nutrition changes", () => {
  assert.deepEqual(
    getCloudBackupHealth({
      normalizedSyncDirtyDomains: ["cardio"],
      signedIn: true,
    }),
    { state: "pending" }
  );
  assert.deepEqual(
    getCloudBackupHealth({ nutritionPending: 1, signedIn: true }),
    { state: "pending" }
  );
});

test("cloud backup health keeps Home synced after a no-queue nutrition check failure", () => {
  assert.deepEqual(
    getCloudBackupHealth({
      nutritionPending: 0,
      nutritionStatus: "Nutrition background check failed: IndexedDB unavailable.",
      signedIn: true,
    }),
    { state: "synced" }
  );
  assert.deepEqual(
    getCloudBackupHealth({
      nutritionPending: 1,
      nutritionStatus: "Nutrition background check failed: IndexedDB unavailable.",
      signedIn: true,
    }),
    { state: "pending" }
  );
});

test("cloud backup health distinguishes checking, synced, and local-only states", () => {
  assert.deepEqual(
    getCloudBackupHealth({ signedIn: true, syncStatus: "Syncing now..." }),
    { state: "checking" }
  );
  assert.deepEqual(getCloudBackupHealth({ signedIn: true }), { state: "synced" });
  assert.deepEqual(getCloudBackupHealth(), { state: "local" });
});

test("cloud backup health retains a confirmed backup during a non-writing check", () => {
  assert.deepEqual(
    getCloudBackupHealth({
      lastNormalizedSyncAt: "2026-12-11T12:00:00.000Z",
      signedIn: true,
      syncStatus: "Auto sync startup...",
    }),
    { state: "synced" }
  );
  assert.deepEqual(
    getCloudBackupHealth({
      lastNormalizedSyncAt: "2026-12-11T12:00:00.000Z",
      normalizedSyncDirtyDomains: ["history"],
      signedIn: true,
      syncStatus: "Syncing now... uploading completed workouts.",
    }),
    { state: "pending" }
  );
});
