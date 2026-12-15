import { Capacitor, registerPlugin } from "@capacitor/core";

const PickerHaptics = registerPlugin("PickerHaptics");

export function canUseNativePickerHaptics() {
  return Capacitor.isNativePlatform();
}

export async function triggerNativePickerSelectionHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.selectionChanged();
    return true;
  } catch (error) {
    console.warn("Native picker haptic failed:", error);
    return false;
  }
}

export async function triggerNativeActionHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.actionTriggered();
    return true;
  } catch (error) {
    console.warn("Native action haptic failed:", error);
    return false;
  }
}

export async function triggerNativeWarningHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.warning();
    return true;
  } catch (error) {
    console.warn("Native warning haptic failed:", error);
    return false;
  }
}

export async function triggerNativeSuccessHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.success();
    return true;
  } catch (error) {
    console.warn("Native success haptic failed:", error);
    return false;
  }
}

export async function triggerNativeSetCompletionHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.setCompleted();
    return true;
  } catch (error) {
    console.warn("Native set-completion haptic failed:", error);
    return false;
  }
}

export async function triggerNativeIntervalBoundaryAlert() {
  if (!canUseNativePickerHaptics()) {
    navigator.vibrate?.([200, 100, 200]);
    return false;
  }

  try {
    await PickerHaptics.intervalBoundary();
    return true;
  } catch (error) {
    console.warn("Native interval alert failed:", error);
    return false;
  }
}

export async function triggerNativeStageBoundaryAlert() {
  if (!canUseNativePickerHaptics()) {
    navigator.vibrate?.(200);
    return false;
  }

  try {
    await PickerHaptics.stageBoundary();
    return true;
  } catch (error) {
    console.warn("Native stage alert failed:", error);
    return false;
  }
}

export async function triggerNativeWorkoutCompletionAlert() {
  if (!canUseNativePickerHaptics()) {
    navigator.vibrate?.([200, 100, 200, 100, 200]);
    return false;
  }

  try {
    await PickerHaptics.workoutCompletionAlert();
    return true;
  } catch (error) {
    console.warn("Native workout completion alert failed:", error);
    return false;
  }
}

export async function triggerNativeWorkoutCompletionHaptic() {
  if (!canUseNativePickerHaptics()) {
    return false;
  }

  try {
    await PickerHaptics.workoutCompleted();
    return true;
  } catch (error) {
    console.warn("Native workout-completion haptic failed:", error);
    return false;
  }
}

export async function triggerNativeHeartRateSignalLostAlert() {
  if (!canUseNativePickerHaptics()) return false;
  try { await PickerHaptics.heartRateSignalLost(); return true; } catch { return false; }
}

export async function triggerNativeHeartRateSignalRestoredAlert() {
  if (!canUseNativePickerHaptics()) return false;
  try { await PickerHaptics.heartRateSignalRestored(); return true; } catch { return false; }
}
