export const HEART_RATE_STALE_AFTER_MS = 5_000;
export const HEART_RATE_UNAVAILABLE_AFTER_MS = 10_000;

export function offsetHeartRateFreshnessTimestamp(timestamp, pauseDurationMs) {
  const parsed = Date.parse(timestamp || "");
  if (!Number.isFinite(parsed) || !Number.isFinite(pauseDurationMs) || pauseDurationMs <= 0) {
    return timestamp;
  }
  return new Date(parsed + pauseDurationMs).toISOString();
}

export function getHeartRateSignalState({
  connected = false,
  lastValidAt = null,
  monitoringStartedAt = null,
  now = Date.now(),
  timerStatus = "running",
} = {}) {
  if (!connected) return "disconnected";
  if (timerStatus !== "running") return "paused";
  const last = Date.parse(lastValidAt || "");
  const monitoringStarted = Date.parse(monitoringStartedAt || "");
  // A subscription is allowed one normal stale interval to deliver its first
  // measurement. This avoids treating initial connection as an interruption.
  const reference = Number.isFinite(last) ? last : monitoringStarted;
  if (!Number.isFinite(reference)) return "awaiting";
  const elapsed = Math.max(0, now - reference);
  if (elapsed >= HEART_RATE_UNAVAILABLE_AFTER_MS) return "unavailable";
  if (elapsed >= HEART_RATE_STALE_AFTER_MS) return "stale";
  return Number.isFinite(last) ? "fresh" : "awaiting";
}

export function createExternalHeartRateDiagnostics(startedAt) {
  return {
    javascript: {
      acceptedSamples: 0,
      nativeSequenceGaps: 0,
      nativeSequenceOutOfOrder: 0,
      receivedSamples: 0,
      rejectedSamples: {
        invalidBpm: 0,
        invalidTimestamp: 0,
        timerNotRunning: 0,
      },
    },
    lifecycleEvents: [],
    recordingWindow: { startedAt },
    signalInterruptions: [],
    version: 1,
  };
}

export function appendExternalHeartRateDiagnosticEvent(diagnostics, event, limit = 40) {
  if (diagnostics.lifecycleEvents.length < limit) {
    diagnostics.lifecycleEvents.push(event);
    return true;
  }
  diagnostics.diagnosticsTruncated = true;
  return false;
}

export function finishExternalHeartRateDiagnostics(diagnostics, {
  endedAt,
  native = {},
} = {}) {
  return {
    ...diagnostics,
    native,
    recordingWindow: { ...diagnostics.recordingWindow, endedAt },
  };
}
