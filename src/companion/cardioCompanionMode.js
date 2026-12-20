export const CARDIO_COMPANION_MODE_KEY = "cardioCompanionMode";

export function readCardioCompanionMode(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(CARDIO_COMPANION_MODE_KEY) === "enabled";
  } catch (error) {
    console.error("Failed to read Cardio Companion mode:", error);
    return false;
  }
}

export function writeCardioCompanionMode(
  enabled,
  storage = globalThis.localStorage
) {
  try {
    if (enabled) {
      storage?.setItem(CARDIO_COMPANION_MODE_KEY, "enabled");
    } else {
      storage?.removeItem(CARDIO_COMPANION_MODE_KEY);
    }
  } catch (error) {
    console.error("Failed to save Cardio Companion mode:", error);
  }
}
