import assert from "node:assert/strict";
import test from "node:test";
import {
  appendExternalHeartRateDiagnosticEvent,
  createExternalHeartRateDiagnostics,
  createExternalHeartRateSensorMetadata,
  finishExternalHeartRateDiagnostics,
  getHeartRateSignalState,
  mergeExternalHeartRateSamples,
  offsetHeartRateFreshnessTimestamp,
} from "../src/utils/externalHeartRateDiagnostics.js";

test("heart-rate freshness advances from fresh to stale to unavailable", () => {
  const lastValidAt = "2026-12-15T00:00:00.000Z";
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 4_999 }), "fresh");
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 5_000 }), "stale");
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: Date.parse(lastValidAt) + 10_000 }), "unavailable");
});

test("six seconds of foreground silence is stale but eleven seconds is unavailable, then a native sample restores freshness", () => {
  const lastValidAt = "2026-12-15T00:00:00.000Z";
  const at = Date.parse(lastValidAt);
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: at + 6_000 }), "stale");
  assert.equal(getHeartRateSignalState({ connected: true, lastValidAt, now: at + 11_000 }), "unavailable");
  assert.equal(getHeartRateSignalState({
    connected: true,
    lastValidAt: new Date(at + 11_000).toISOString(),
    now: at + 11_001,
  }), "fresh");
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

test("native-buffer reconciliation keeps delayed samples once without losing valid foreground data", () => {
  const foreground = [{
    beatsPerMinute: 122,
    nativeSequence: 4,
    sampledAt: "2026-12-15T00:00:04.000Z",
    sourceName: "COROS HR",
  }];
  const nativeBuffer = [
    { beatsPerMinute: 120, nativeSequence: 3, sampledAt: "2026-12-15T00:00:03.000Z", sourceName: "COROS HR" },
    { beatsPerMinute: 122, nativeSequence: 4, sampledAt: "2026-12-15T00:00:04.000Z", sourceName: "COROS HR" },
    { beatsPerMinute: 123, nativeSequence: 5, sampledAt: "2026-12-15T00:00:05.000Z", sourceName: "COROS HR" },
  ];
  const merged = mergeExternalHeartRateSamples(foreground, nativeBuffer, {
    endAt: "2026-12-15T00:00:06.000Z",
    startedAt: "2026-12-15T00:00:00.000Z",
  });

  assert.deepEqual(merged.map((sample) => sample.nativeSequence), [3, 4, 5]);
  assert.equal(mergeExternalHeartRateSamples(merged, nativeBuffer).length, 3);
});

test("a delayed JavaScript wake can reconcile native background samples without a false signal-loss inference", () => {
  const startedAt = "2026-12-15T00:00:00.000Z";
  const samples = mergeExternalHeartRateSamples([], [
    { beatsPerMinute: 118, nativeSequence: 41, sampledAt: "2026-12-15T00:00:20.000Z" },
    { beatsPerMinute: 119, nativeSequence: 42, sampledAt: "2026-12-15T00:00:30.000Z" },
  ], { startedAt });

  assert.equal(samples.length, 2);
  assert.equal(getHeartRateSignalState({
    connected: true,
    lastValidAt: samples.at(-1).sampledAt,
    now: Date.parse("2026-12-15T00:00:30.001Z"),
  }), "fresh");
});

test("sensor metadata describes a Bluetooth COROS monitor without inventing a measurement", () => {
  assert.deepEqual(createExternalHeartRateSensorMetadata({
    deviceId: "A8226C",
    name: "COROS Heart Rate A8226C",
    subscriptionState: "subscribed",
  }), {
    collectionMethod: "bluetoothLE",
    connectionType: "bluetoothLE",
    deviceId: "A8226C",
    deviceName: "COROS Heart Rate A8226C",
    sensorType: "armOptical",
    subscriptionState: "subscribed",
  });
});
