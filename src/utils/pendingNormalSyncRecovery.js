export function shouldRetryPendingNormalSync({
  cardioCompanionMode = false,
  hasQueuedChanges = false,
  isAutomaticSyncAvailable = false,
  isCurrentUserHydrated = false,
  syncInFlight = false,
} = {}) {
  return Boolean(
    !cardioCompanionMode &&
      hasQueuedChanges &&
      isAutomaticSyncAvailable &&
      isCurrentUserHydrated &&
      !syncInFlight
  );
}
