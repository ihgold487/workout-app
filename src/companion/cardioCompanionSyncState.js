export const CARDIO_COMPANION_LAST_SYNC_PREFIX =
  "cardioCompanionLastSyncAt";

function storageKey(userId) {
  return userId
    ? `${CARDIO_COMPANION_LAST_SYNC_PREFIX}:${userId}`
    : CARDIO_COMPANION_LAST_SYNC_PREFIX;
}

function isTimestamp(value) {
  return Number.isFinite(Date.parse(value || ""));
}

export function readCardioCompanionLastSyncAt(
  userId,
  storage = globalThis.localStorage
) {
  try {
    const value = storage?.getItem(storageKey(userId)) || "";
    return isTimestamp(value) ? value : "";
  } catch (error) {
    console.error("Failed to read Cardio Companion sync state:", error);
    return "";
  }
}

export function writeCardioCompanionLastSyncAt(
  userId,
  value,
  storage = globalThis.localStorage
) {
  try {
    if (isTimestamp(value)) {
      storage?.setItem(storageKey(userId), value);
    }
  } catch (error) {
    console.error("Failed to save Cardio Companion sync state:", error);
  }
}

function isCompanionRefreshInProgress(syncStatus) {
  return /^(?:auto sync|syncing now|refreshing cardio)/i.test(
    String(syncStatus || "")
  );
}

function hasCompanionRefreshFailure(syncStatus) {
  return /(?:failed|timed out|unavailable|was not applied)/i.test(
    String(syncStatus || "")
  );
}

export function getCardioCompanionSyncHealth({
  lastSyncedAt = "",
  refreshing = false,
  signedIn = false,
  syncStatus = "",
} = {}) {
  if (!signedIn) {
    return { state: "local" };
  }

  if (hasCompanionRefreshFailure(syncStatus)) {
    return { state: "attention" };
  }

  if (refreshing || isCompanionRefreshInProgress(syncStatus)) {
    return { state: "checking" };
  }

  if (isTimestamp(lastSyncedAt)) {
    return { state: "synced" };
  }

  return { state: "needs-refresh" };
}
