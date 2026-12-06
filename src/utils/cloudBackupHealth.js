function hasFailureStatus(status) {
  return /(?:failed|timed out|sync unavailable)/i.test(String(status || ""));
}

export function getCloudBackupHealth({
  nutritionPending = 0,
  nutritionStatus = "",
  normalizedSyncDirtyDomains = [],
  signedIn = false,
  syncStatus = "",
} = {}) {
  if (!signedIn) {
    return { state: "local" };
  }

  const checking = /^(?:auto sync|syncing now|pulling latest)/i.test(syncStatus);
  const normalizedFailure = hasFailureStatus(syncStatus);
  const nutritionFailure = hasFailureStatus(nutritionStatus);
  const hasNormalizedChanges = normalizedSyncDirtyDomains.length > 0;
  const hasNutritionChanges = Number(nutritionPending) > 0;

  if (normalizedFailure || nutritionFailure) {
    return {
      failureSource: normalizedFailure ? "normalized" : "nutrition",
      state: "attention",
    };
  }

  if (checking) {
    return { state: "checking" };
  }

  if (hasNormalizedChanges || hasNutritionChanges) {
    return { state: "pending" };
  }

  return { state: "synced" };
}
