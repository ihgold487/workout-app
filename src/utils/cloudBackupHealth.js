function hasFailureStatus(status) {
  return /(?:failed|timed out|sync unavailable)/i.test(String(status || ""));
}

function isNutritionBackgroundCheckFailure(status) {
  return /^nutrition background check failed:/i.test(String(status || ""));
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
  const nutritionBackgroundCheckFailure =
    isNutritionBackgroundCheckFailure(nutritionStatus);
  const hasNormalizedChanges = normalizedSyncDirtyDomains.length > 0;
  const hasNutritionChanges = Number(nutritionPending) > 0;

  if (normalizedFailure) {
    return {
      failureSource: "normalized",
      state: "attention",
    };
  }

  // WebKit can transiently fail an IndexedDB read after iOS resumes the app.
  // That check does not put data at risk: while items are queued, show the
  // ordinary pending state; after the queue is confirmed empty, remain synced.
  if (nutritionBackgroundCheckFailure) {
    if (hasNormalizedChanges || hasNutritionChanges) {
      return { state: "pending" };
    }
    return { state: "synced" };
  }

  if (nutritionFailure && (hasNormalizedChanges || hasNutritionChanges)) {
    return { failureSource: "nutrition", state: "attention" };
  }

  if (nutritionFailure) {
    return { failureSource: "nutrition", state: "warning" };
  }

  if (checking) {
    return { state: "checking" };
  }

  if (hasNormalizedChanges || hasNutritionChanges) {
    return { state: "pending" };
  }

  return { state: "synced" };
}
