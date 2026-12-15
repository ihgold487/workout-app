import assert from "node:assert/strict";
import test from "node:test";
import {
  appendExternalHeartRateDiagnosticEvent,
  createExternalHeartRateDiagnostics,
  finishExternalHeartRateDiagnostics,
  getHeartRateSignalState,
  offsetHeartRateFreshnessTimestamp,
} from "../src/utils/externalHeartRateDiagnostics.js";

test("heart-rate freshness advances from fresh to stale to unavailable", () => {
  const lastValidAt = "2026-12-15T00:00:00.000Z";
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 4_999 }), "fresh");
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 5_000 }), "stale");
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 10_000 }), "unavailable");
});

test("heart-rate freshness suspends during pauses and reports disconnection immediately", () => {
  assert.equal(getHeartRateSignalState({ connected: true, timerStatus: "paused" }), "paused");
  assert.equal(getHeartRateSignalState({ connected: false }), "disconnected");
});

test("initial connection waits before becoming stale or unavailable", () => {
  const startedAt = "2026-12-15T00:00:00.000Z";
  const startedAtMs = Date.parse(startedAt);
  assert.equal(getHeartRateSignalState({
    connected: true,
    monitoringStartedAt: startedAt,
    now: startedAtMs + 4_999,
  }), "awaiting");
  assert.equal(getHeartRateSignalState({
    connected: true,
    monitoringStartedAt: startedAt,
    now: startedAtMs + 5_000,
  }), "stale");
  assert.equal(getHeartRateSignalState({
    connected: true,
    monitoringStartedAt: startedAt,
    now: startedAtMs + 10_000,
  }), "unavailable");
});

test("a pause shifts freshness timestamps so it cannot immediately trigger a loss alert on resume", () => {
  const lastSampleAt = "2026-12-15T15:49:33.517Z";
  const resumedAt = Date.parse("2026-12-15T15:49:55.483Z");
  const pausedDurationMs = resumedAt - Date.parse("2026-12-15T15:49:34.089Z");
  const shiftedLastSampleAt = offsetHeartRateFreshnessTimestamp(lastSampleAt, pausedDurationMs);

  assert.equal(getHeartRateSignalState({
    connected: true,
    lastValidAt: shiftedLastSampleAt,
    now: resumedAt + 4,
  }), "fresh");
});

test("diagnostics preserve bounded-event truncation and unresolved interruptions", () => {
  const diagnostics = createExternalHeartRateDiagnostics("2026-12-15T00:00:00.000Z");
  assert.equal(appendExternalHeartRateDiagnosticEvent(diagnostics, { type: "first" }, 1), true);
  assert.equal(appendExternalHeartRateDiagnosticEvent(diagnostics, { type: "second" }, 1), false);
  assert.equal(diagnostics.diagnosticsTruncated, true);

  const finished = finishExternalHeartRateDiagnostics(diagnostics, {
    endedAt: "2026-12-15T00:10:00.000Z",
    native: { eventsTruncated: true },
  });
  assert.equal(finished.recordingWindow.endedAt, "2026-12-15T00:10:00.000Z");
  assert.deepEqual(finished.native, { eventsTruncated: true });
});
