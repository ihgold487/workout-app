import { Capacitor, registerPlugin } from "@capacitor/core";

const AppleHealth = registerPlugin("AppleHealth");

export function canUseNativeAppleHealth() {
  return Capacitor.getPlatform() === "ios";
}

export async function getHeartRateAuthorizationStatus() {
  if (!canUseNativeAppleHealth()) {
    return { available: false, requestStatus: "unavailable" };
  }

  return AppleHealth.getHeartRateAuthorizationStatus();
}

export async function requestHeartRateAuthorization() {
  if (!canUseNativeAppleHealth()) {
    return { requestCompleted: false };
  }

  return AppleHealth.requestHeartRateAuthorization();
}

export async function getLatestHeartRate() {
  if (!canUseNativeAppleHealth()) {
    return { hasSample: false };
  }

  return AppleHealth.getLatestHeartRate();
}

export async function getHeartRateSamples({ endDate, startDate }) {
  if (!canUseNativeAppleHealth()) {
    return { queriedAt: new Date().toISOString(), samples: [] };
  }

  return AppleHealth.getHeartRateSamples({ endDate, startDate });
}

export async function startWatchWorkout({ activity }) {
  if (!canUseNativeAppleHealth()) {
    return { requested: false };
  }

  return AppleHealth.startWatchWorkout({ activity });
}

export async function stopWatchWorkout() {
  if (!canUseNativeAppleHealth()) {
    return { stopRequested: false };
  }

  return AppleHealth.stopWatchWorkout();
}
