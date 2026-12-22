import test from "node:test";
import assert from "node:assert/strict";

import { shouldRetryPendingNormalSync } from "../src/utils/pendingNormalSyncRecovery.js";

test("retries an eligible queued normal-workout backup", () => {
  assert.equal(
    shouldRetryPendingNormalSync({
      hasQueuedChanges: true,
      isAutomaticSyncAvailable: true,
      isCurrentUserHydrated: true,
    }),
    true
  );
});

test("does not retry queued normal-workout data in an unsafe state", () => {
  const readyState = {
    hasQueuedChanges: true,
    isAutomaticSyncAvailable: true,
    isCurrentUserHydrated: true,
  };

  assert.equal(
    shouldRetryPendingNormalSync({ ...readyState, cardioCompanionMode: true }),
    false
  );
  assert.equal(
    shouldRetryPendingNormalSync({ ...readyState, isAutomaticSyncAvailable: false }),
    false
  );
  assert.equal(
    shouldRetryPendingNormalSync({ ...readyState, isCurrentUserHydrated: false }),
    false
  );
  assert.equal(
    shouldRetryPendingNormalSync({ ...readyState, syncInFlight: true }),
    false
  );
});
