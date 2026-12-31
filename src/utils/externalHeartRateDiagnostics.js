export const HEART_RATE_STALE_AFTER_MS = 5_000;
export const HEART_RATE_UNAVAILABLE_AFTER_MS = 10_000;
export const EXTERNAL_HEART_RATE_ALERTS_STORAGE_KEY = "externalHeartRateSignalAlertsEnabled";

export function getExternalHeartRateAlertsEnabled() {
  try {
    return localStorage.getItem(EXTERNAL_HEART_RATE_ALERTS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setExternalHeartRateAlertsEnabled(enabled) {
  try {
    localStorage.setItem(EXTERNAL_HEART_RATE_ALERTS_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // Alert preference persistence is optional and must not disrupt recording.
  }
}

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

export function mergeExternalHeartRateSamples(existing = [], incoming = [], {
  endAt = null,
  startedAt = null,
} = {}) {
  const startMs = Date.parse(startedAt || "");
  const endMs = Date.parse(endAt || "");
  const byIdentity = new Map();

  [...existing, ...incoming].forEach((sample) => {
    const beatsPerMinute = Number(sample?.beatsPerMinute);
    const sampledAt = Date.parse(sample?.sampledAt || "");
    const nativeSequence = Number(sample?.nativeSequence);
    if (!Number.isFinite(beatsPerMinute) || beatsPerMinute <= 0 || !Number.isFinite(sampledAt)) return;
    if (Number.isFinite(startMs) && sampledAt < startMs) return;
    if (Number.isFinite(endMs) && sampledAt > endMs) return;

    const normalized = {
      beatsPerMinute,
      sampledAt: new Date(sampledAt).toISOString(),
      ...(Number.isInteger(nativeSequence) && nativeSequence > 0 ? { nativeSequence } : {}),
      ...(sample?.sourceName ? { sourceName: String(sample.sourceName) } : {}),
    };
    const identity = normalized.nativeSequence != null
      ? `native-${normalized.nativeSequence}`
      : `${normalized.sampledAt}-${normalized.beatsPerMinute}-${normalized.sourceName || ""}`;
    byIdentity.set(identity, normalized);
  });

  return [...byIdentity.values()].sort((left, right) => left.sampledAt.localeCompare(right.sampledAt));
}

export function createExternalHeartRateSensorMetadata(monitor = {}, samples = []) {
  const deviceName = String(
    monitor?.name || samples.find((sample) => sample?.sourceName)?.sourceName || ""
  ).trim();
  if (!deviceName && !monitor?.deviceId) return null;

  return {
    collectionMethod: "bluetoothLE",
    connectionType: "bluetoothLE",
    ...(monitor?.deviceId ? { deviceId: String(monitor.deviceId) } : {}),
    ...(deviceName ? { deviceName } : {}),
    ...(monitor?.subscriptionState ? { subscriptionState: monitor.subscriptionState } : {}),
    ...(deviceName && /\bcoros\b/i.test(deviceName) ? { sensorType: "armOptical" } : {}),
  };
}
