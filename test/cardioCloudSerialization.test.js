import assert from "node:assert/strict";
import test from "node:test";
import {
  applyLatestCardioCompletionToTemplates,
  createCloudCardioResults,
  hydrateCardioCloudResults,
  mergeDownloadedCardioHistory,
  restoreCardioCompletionMetadata,
} from "../src/utils/cardioCloudSerialization.js";

function createCompletedLog() {
  return {
    executedStageTimeline: [{ activeElapsedEndSeconds: 60, activeElapsedStartSeconds: 0, position: 0 }],
    id: "cardio-1",
    prescribedStageSchedule: [{ elapsedEndSeconds: 60, elapsedStartSeconds: 0, position: 0 }],
    results: {
      customResult: { retained: true },
      heartRate: {
        diagnostics: {
          native: { notificationReceipts: 2 },
          signalInterruptions: [{ startedAt: "2026-12-15T00:08:01.475Z" }],
          version: 1,
        },
        samples: [{
          beatsPerMinute: 125,
          prescriptionStage: { parentPhaseIndex: 0, position: 0 },
          sampledAt: "2026-12-15T00:08:01.475Z",
        }],
      },
    },
    timerRunIntervals: [{ endedAt: "2026-12-15T00:01:00.000Z", startedAt: "2026-12-15T00:00:00.000Z" }],
  };
}

test("cloud results retain completion metadata and complete annotated HR samples", () => {
  const log = createCompletedLog();
  const cloudResults = createCloudCardioResults(log);
  const hydrated = hydrateCardioCloudResults({
    results: cloudResults,
  }, [{ beats_per_minute: 90, sampled_at: "2026-12-15T00:08:02.000Z" }]);

  assert.deepEqual(
    hydrated.completionMetadata.executedStageTimeline,
    log.executedStageTimeline
  );
  assert.deepEqual(
    hydrated.completionMetadata.prescribedStageSchedule,
    log.prescribedStageSchedule
  );
  assert.deepEqual(hydrated.completionMetadata.timerRunIntervals, log.timerRunIntervals);
  assert.deepEqual(hydrated.results.heartRate.samples, log.results.heartRate.samples);
  assert.deepEqual(hydrated.results.heartRate.diagnostics, log.results.heartRate.diagnostics);
  assert.deepEqual(hydrated.results.customResult, { retained: true });
  assert.equal(Object.keys(cloudResults).filter((key) => key === "_cardioCompletion").length, 1);
});

test("an explicit empty JSON HR array does not fall back to normalized rows", () => {
  const hydrated = hydrateCardioCloudResults({
    results: { heartRate: { samples: [] } },
  }, [{ beats_per_minute: 125, sampled_at: "2026-12-15T00:08:01.475Z" }]);

  assert.deepEqual(hydrated.results.heartRate.samples, []);
});

test("legacy cloud rows remain a fallback when JSON does not contain an HR array", () => {
  const hydrated = hydrateCardioCloudResults({
    results: { heartRate: { source: { deviceName: "COROS" } } },
  }, [{
    beats_per_minute: 125,
    sampled_at: "2026-12-15T00:08:01.475Z",
    source_name: "COROS HR31",
  }]);

  assert.deepEqual(hydrated.results.heartRate.samples, [{
    beatsPerMinute: 125,
    sampledAt: "2026-12-15T00:08:01.475Z",
    sourceName: "COROS HR31",
  }]);
  assert.deepEqual(hydrated.results.heartRate.source, { deviceName: "COROS" });
});

test("completion metadata restores top-level fields without duplicating its transport envelope locally", () => {
  const log = createCompletedLog();
  const cloudResults = createCloudCardioResults(log);
  const hydrated = hydrateCardioCloudResults({ results: cloudResults });
  const restored = restoreCardioCompletionMetadata({
    id: "cardio-1",
    results: hydrated.results,
  }, hydrated.completionMetadata);

  assert.deepEqual(restored.executedStageTimeline, log.executedStageTimeline);
  assert.deepEqual(restored.prescribedStageSchedule, log.prescribedStageSchedule);
  assert.deepEqual(restored.timerRunIntervals, log.timerRunIntervals);
  assert.equal(restored.results._cardioCompletion, undefined);
});

test("a richer local workout is not downgraded by an incomplete cloud copy", () => {
  const local = createCompletedLog();
  local.prescription = { work: { speedMetersPerSecond: 2.4 } };
  local.segments = [{ position: 0, results: { actualDurationSeconds: 60 } }];
  const cloud = {
    id: "cardio-1",
    notes: "Synced annotation",
    prescription: { work: { speedMetersPerSecond: 9.9 } },
    results: {
      heartRate: {
        samples: [{ beatsPerMinute: 125, sampledAt: "2026-12-15T00:08:01.475Z" }],
      },
    },
    segments: [{ position: 0, results: {} }],
    templateName: "Cloud display name",
  };

  const [merged] = mergeDownloadedCardioHistory([local], [cloud]);

  assert.deepEqual(merged.executedStageTimeline, local.executedStageTimeline);
  assert.deepEqual(merged.prescribedStageSchedule, local.prescribedStageSchedule);
  assert.deepEqual(merged.timerRunIntervals, local.timerRunIntervals);
  assert.deepEqual(merged.results.heartRate.samples, local.results.heartRate.samples);
  assert.deepEqual(merged.results.heartRate.diagnostics, local.results.heartRate.diagnostics);
  assert.deepEqual(merged.prescription, local.prescription);
  assert.deepEqual(merged.segments, local.segments);
  assert.equal(merged.notes, "Synced annotation");
  assert.equal(merged.templateName, "Cloud display name");
});

test("a complete cloud execution retains existing cloud conflict behavior", () => {
  const local = createCompletedLog();
  const cloud = createCompletedLog();
  cloud.notes = "Cloud note";
  cloud.results.heartRate.samples[0].prescriptionStage = {
    parentPhaseIndex: 1,
    position: 1,
  };

  const [merged] = mergeDownloadedCardioHistory([local], [cloud]);

  assert.deepEqual(merged, cloud);
});

test("Companion history keeps a local-only completed workout while merging cloud logs", () => {
  const localOnly = {
    completedAt: "2026-12-19T17:00:00.000Z",
    id: "local-only",
    templateId: "treadmill",
  };
  const cloudLog = {
    completedAt: "2026-12-20T17:00:00.000Z",
    id: "cloud-log",
    templateId: "treadmill",
  };

  const merged = mergeDownloadedCardioHistory(
    [localOnly],
    [cloudLog],
    { preserveLocalOnly: true }
  );

  assert.deepEqual(merged, [cloudLog, localOnly]);
});

test("Companion history honors an explicit cloud deletion tombstone", () => {
  const deletedLocalLog = {
    completedAt: "2026-12-19T17:00:00.000Z",
    id: "deleted-log",
    templateId: "treadmill",
  };

  const merged = mergeDownloadedCardioHistory(
    [deletedLocalLog],
    [],
    { preserveLocalOnly: true, removedLocalIds: ["deleted-log"] }
  );

  assert.deepEqual(merged, []);
});

test("template display timestamps use the latest completed cardio log", () => {
  const [template] = applyLatestCardioCompletionToTemplates(
    [{ id: "treadmill", lastCompletedAt: "2026-12-18T17:00:00.000Z" }],
    [
      { completedAt: "2026-12-19T17:00:00.000Z", templateId: "treadmill" },
      { completedAt: "2026-12-20T17:00:00.000Z", templateId: "treadmill" },
    ]
  );

  assert.equal(template.lastCompletedAt, "2026-12-20T17:00:00.000Z");
});

test("an explicit deletion clears a template timestamp with no remaining logs", () => {
  const [template] = applyLatestCardioCompletionToTemplates(
    [{ id: "treadmill", lastCompletedAt: "2026-12-20T17:00:00.000Z" }],
    [],
    { clearTemplateIds: ["treadmill"] }
  );

  assert.equal(template.lastCompletedAt, null);
});

test("an equal-length but incomplete cloud timeline cannot replace complete local metadata", () => {
  const local = createCompletedLog();
  const cloud = {
    id: "cardio-1",
    executedStageTimeline: [{ activeElapsedEndSeconds: 60, activeElapsedStartSeconds: 0 }],
    prescribedStageSchedule: [{ elapsedEndSeconds: 60, elapsedStartSeconds: 0 }],
    results: {},
    timerRunIntervals: [{ endedAt: "2026-12-15T00:01:00.000Z" }],
  };

  const [merged] = mergeDownloadedCardioHistory([local], [cloud]);

  assert.deepEqual(merged.executedStageTimeline, local.executedStageTimeline);
  assert.deepEqual(merged.prescribedStageSchedule, local.prescribedStageSchedule);
  assert.deepEqual(merged.timerRunIntervals, local.timerRunIntervals);
});

test("repeated cloud serialization replaces rather than nests completion metadata", () => {
  const firstCloudResults = createCloudCardioResults(createCompletedLog());
  const secondCloudResults = createCloudCardioResults({
    ...createCompletedLog(),
    results: firstCloudResults,
  });

  assert.equal(secondCloudResults._cardioCompletion.version, 1);
  assert.equal(secondCloudResults._cardioCompletion._cardioCompletion, undefined);
  assert.equal(Object.keys(secondCloudResults).filter((key) => key === "_cardioCompletion").length, 1);
});
