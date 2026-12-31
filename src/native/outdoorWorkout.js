import { Capacitor, registerPlugin } from "@capacitor/core";

const OutdoorWorkout = registerPlugin("OutdoorWorkout");

export function canUseNativeOutdoorWorkout() {
  return Capacitor.getPlatform() === "ios";
}

export async function startOutdoorWorkout({ activityType }) {
  if (!canUseNativeOutdoorWorkout()) {
    throw new Error("Outdoor GPS recording is available in the iPhone app.");
  }
  return OutdoorWorkout.start({ activityType });
}

export async function pauseOutdoorWorkout() {
  if (!canUseNativeOutdoorWorkout()) return { paused: false };
  return OutdoorWorkout.pause();
}

export async function resumeOutdoorWorkout() {
  if (!canUseNativeOutdoorWorkout()) return { resumed: false };
  return OutdoorWorkout.resume();
}

export async function finishOutdoorWorkout() {
  if (!canUseNativeOutdoorWorkout()) return { routePoints: [] };
  return OutdoorWorkout.finish();
}

export async function getOutdoorWorkoutState() {
  if (!canUseNativeOutdoorWorkout()) return { active: false, routePoints: [] };
  return OutdoorWorkout.getState();
}

export async function showOutdoorMap({ followsUser, interactive = true, x, y, width, height }) {
  if (!canUseNativeOutdoorWorkout()) return { visible: false };
  return OutdoorWorkout.showMap({ followsUser, interactive, x, y, width, height });
}

export async function hideOutdoorMap() {
  if (!canUseNativeOutdoorWorkout()) return { visible: false };
  return OutdoorWorkout.hideMap();
}

export async function setOutdoorMapFrame({ x, y, width, height }) {
  if (!canUseNativeOutdoorWorkout()) return { updated: false };
  return OutdoorWorkout.setMapFrame({ x, y, width, height });
}

export async function setOutdoorMapRoute({ routePoints, fitRoute = false }) {
  if (!canUseNativeOutdoorWorkout()) return { pointCount: 0 };
  return OutdoorWorkout.setMapRoute({ fitRoute, routePoints });
}

export function addOutdoorLocationListener(listener) {
  if (!canUseNativeOutdoorWorkout()) return Promise.resolve({ remove() {} });
  return OutdoorWorkout.addListener("location", listener);
}

export function addOutdoorGpsReadinessListener(listener) {
  if (!canUseNativeOutdoorWorkout()) return Promise.resolve({ remove() {} });
  return OutdoorWorkout.addListener("gpsReadiness", listener);
}

export function addOutdoorStateListener(listener) {
  if (!canUseNativeOutdoorWorkout()) return Promise.resolve({ remove() {} });
  return OutdoorWorkout.addListener("state", listener);
}
