import { Capacitor, registerPlugin } from "@capacitor/core";

const CardioCompanionAppIcon = registerPlugin("CardioCompanionAppIcon");
let requestedMode = null;
let iconOperation = Promise.resolve({ supported: false });

export async function syncNativeCardioCompanionAppIcon(enabled) {
  if (Capacitor.getPlatform() !== "ios") {
    return { supported: false };
  }

  const useCompanion = Boolean(enabled);
  if (requestedMode === useCompanion) return iconOperation;
  requestedMode = useCompanion;

  // React's development effect cycle can request the same state twice. Keep
  // the system icon request serialized so iOS presents at most one alert.
  iconOperation = iconOperation
    .catch(() => ({ supported: true, updated: false }))
    .then(async () => {
      try {
        return await CardioCompanionAppIcon.set({ useCompanion });
      } catch (error) {
        // A mode switch must never be blocked by an icon update. For example,
        // the person can decline iOS's standard alternate-icon confirmation.
        console.warn("Unable to update the Cardio Companion app icon:", error);
        return { supported: true, updated: false };
      }
    });

  return iconOperation;
}
