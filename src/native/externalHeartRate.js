import { Capacitor, registerPlugin } from "@capacitor/core";

const ExternalHeartRate = registerPlugin("ExternalHeartRate");

export function canUseNativeExternalHeartRate() {
  return Capacitor.getPlatform() === "ios";
}

export async function scanForExternalHeartRateMonitors() {
  if (!canUseNativeExternalHeartRate()) return [];

  const result = await ExternalHeartRate.scanForHeartRateMonitors();
  return Array.isArray(result?.devices) ? result.devices : [];
}

export async function connectExternalHeartRateMonitor(deviceId) {
  if (!canUseNativeExternalHeartRate()) {
    return { connected: false };
  }

  return ExternalHeartRate.connect({ deviceId });
}

export async function connectSavedExternalHeartRateMonitor() {
  if (!canUseNativeExternalHeartRate()) {
    return { connected: false };
  }

  return ExternalHeartRate.connectSaved();
}

export async function getSavedExternalHeartRateMonitor() {
  if (!canUseNativeExternalHeartRate()) {
    return { configured: false };
  }

  return ExternalHeartRate.getSavedMonitor();
}

export async function disconnectExternalHeartRateMonitor() {
  if (!canUseNativeExternalHeartRate()) return { disconnected: true };

  return ExternalHeartRate.disconnect();
}

export function addExternalHeartRateListener(listener) {
  if (!canUseNativeExternalHeartRate()) {
    return Promise.resolve({ remove() {} });
  }

  return ExternalHeartRate.addListener("heartRateSample", listener);
}

export function addExternalHeartRateConnectionListener(listener) {
  if (!canUseNativeExternalHeartRate()) {
    return Promise.resolve({ remove() {} });
  }

  return ExternalHeartRate.addListener("connectionState", listener);
}

export function addExternalHeartRateDiagnosticListener(listener) {
  if (!canUseNativeExternalHeartRate()) {
    return Promise.resolve({ remove() {} });
  }

  return ExternalHeartRate.addListener("diagnosticEvent", listener);
}

export async function getExternalHeartRateDiagnostics() {
  if (!canUseNativeExternalHeartRate()) {
    return { native: {} };
  }

  return ExternalHeartRate.getDiagnostics();
}

export async function resetExternalHeartRateDiagnostics() {
  if (!canUseNativeExternalHeartRate()) return { reset: false };

  return ExternalHeartRate.resetDiagnostics();
}

export async function runExternalHeartRateDebugSimulation(mode) {
  if (!canUseNativeExternalHeartRate()) {
    throw new Error("External heart-rate simulation is available only in debug builds.");
  }
  return ExternalHeartRate.runDebugSimulation({ mode });
}

export async function startExternalHeartRateWorkoutCapture() {
  if (!canUseNativeExternalHeartRate()) return { active: false, samples: [] };
  return ExternalHeartRate.startWorkoutCapture();
}

export async function setExternalHeartRateWorkoutCapturePaused(paused) {
  if (!canUseNativeExternalHeartRate()) return { active: false, samples: [] };
  return ExternalHeartRate.setWorkoutCapturePaused({ paused: Boolean(paused) });
}

export async function getExternalHeartRateWorkoutCapture() {
  if (!canUseNativeExternalHeartRate()) return { active: false, samples: [] };
  return ExternalHeartRate.getWorkoutCapture();
}

export async function finishExternalHeartRateWorkoutCapture() {
  if (!canUseNativeExternalHeartRate()) return { active: false, samples: [] };
  return ExternalHeartRate.finishWorkoutCapture();
}
