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
