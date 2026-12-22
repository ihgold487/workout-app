const CARDIO_COMPLETION_METADATA_KEY = "_cardioCompletion";
const CARDIO_COMPLETION_METADATA_VERSION = 1;
const COMPLETION_ARRAY_FIELDS = [
  "executedStageTimeline",
  "prescribedStageSchedule",
  "timerRunIntervals",
];

function objectOrEmpty(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function clone(value) {
  return structuredClone(value);
}

function completionMetadataFromLog(log) {
  const metadata = {};

  for (const field of COMPLETION_ARRAY_FIELDS) {
    if (Array.isArray(log?.[field])) {
      metadata[field] = clone(log[field]);
    }
  }

  return metadata;
}

function completionMetadataFromResults(results) {
  const metadata = objectOrEmpty(results?.[CARDIO_COMPLETION_METADATA_KEY]);
  const normalized = {};

  for (const field of COMPLETION_ARRAY_FIELDS) {
    if (Array.isArray(metadata[field])) {
      normalized[field] = clone(metadata[field]);
    }
  }

  return normalized;
}

export function createCloudCardioResults(log) {
  const results = clone(objectOrEmpty(log?.results));
  const completionMetadata = completionMetadataFromLog(log);

  if (log?.outdoor && typeof log.outdoor === "object") {
    results._outdoor = clone(log.outdoor);
  }

  if (Object.keys(completionMetadata).length > 0) {
    results[CARDIO_COMPLETION_METADATA_KEY] = {
      version: CARDIO_COMPLETION_METADATA_VERSION,
      ...completionMetadata,
    };
  }

  return results;
}

export function hydrateCardioCloudResults(log, heartRateSamples = []) {
  const results = clone(objectOrEmpty(log?.results));
  const outdoor = objectOrEmpty(results._outdoor);
  delete results._outdoor;
  const completionMetadata = completionMetadataFromResults(results);
  // This is a cloud transport envelope. Restore its local top-level fields,
  // but do not duplicate it in local persistence or JSON exports.
  delete results[CARDIO_COMPLETION_METADATA_KEY];
  const existingHeartRate = objectOrEmpty(results.heartRate);
  const hasJsonSampleArray = Array.isArray(existingHeartRate.samples);
  const typedSamples = Array.isArray(heartRateSamples)
    ? heartRateSamples.map((sample) => ({
        beatsPerMinute: sample.beats_per_minute,
        sampledAt: sample.sampled_at,
        ...(sample.source_name ? { sourceName: sample.source_name } : {}),
      }))
    : [];
  const heartRate = {
    ...existingHeartRate,
    averageBeatsPerMinute:
      log.average_heart_rate_bpm ?? existingHeartRate.averageBeatsPerMinute,
    maximumBeatsPerMinute:
      log.maximum_heart_rate_bpm ?? existingHeartRate.maximumBeatsPerMinute,
    minimumBeatsPerMinute:
      log.minimum_heart_rate_bpm ?? existingHeartRate.minimumBeatsPerMinute,
    // An explicit JSON array, including [], is authoritative. The normalized
    // table is only a legacy fallback for records that do not have one.
    samples: hasJsonSampleArray ? clone(existingHeartRate.samples) : typedSamples,
  };

  const hasHeartRate =
    Object.keys(existingHeartRate).length > 0 ||
    typedSamples.length > 0 ||
    heartRate.averageBeatsPerMinute != null ||
    heartRate.maximumBeatsPerMinute != null ||
    heartRate.minimumBeatsPerMinute != null;

  return {
    completionMetadata,
    outdoor: Object.keys(outdoor).length > 0 ? outdoor : null,
    results: {
      ...results,
      ...(hasHeartRate ? { heartRate } : {}),
    },
  };
}

export function restoreCardioCompletionMetadata(log, completionMetadata = {}) {
  const restored = { ...log };

  for (const field of COMPLETION_ARRAY_FIELDS) {
    if (Array.isArray(completionMetadata[field])) {
      restored[field] = clone(completionMetadata[field]);
    }
  }

  return restored;
}

function assignedStageCount(samples) {
  return (Array.isArray(samples) ? samples : []).filter(
    (sample) => sample?.prescriptionStage
  ).length;
}

function shouldKeepLocalSamples(localHeartRate, cloudHeartRate) {
  if (!Array.isArray(localHeartRate?.samples)) return false;
  if (!Array.isArray(cloudHeartRate?.samples)) return true;

  return (
    localHeartRate.samples.length > cloudHeartRate.samples.length ||
    assignedStageCount(localHeartRate.samples) >
      assignedStageCount(cloudHeartRate.samples)
  );
}

function completionArrayCompleteness(items, field) {
  if (!Array.isArray(items)) return -1;

  const requiredFields = {
    executedStageTimeline: [
      "activeElapsedEndSeconds",
      "activeElapsedStartSeconds",
      "parentPhaseIndex",
      "position",
      "target",
    ],
    prescribedStageSchedule: [
      "elapsedEndSeconds",
      "elapsedStartSeconds",
      "parentPhaseIndex",
      "position",
      "target",
    ],
    timerRunIntervals: [
      "activeElapsedEndSeconds",
      "activeElapsedStartSeconds",
      "endedAt",
      "startedAt",
    ],
  }[field] || [];

  return items.reduce(
    (score, item) =>
      score + requiredFields.filter((key) => item?.[key] != null).length,
    items.length
  );
}

function localCompletionIsRicher(local, cloud) {
  if (
    Array.isArray(local?.outdoor?.routePoints) &&
    local.outdoor.routePoints.length > (cloud?.outdoor?.routePoints?.length || 0)
  ) {
    return true;
  }

  if (
    shouldKeepLocalSamples(
      local?.results?.heartRate,
      cloud?.results?.heartRate
    )
  ) {
    return true;
  }

  return COMPLETION_ARRAY_FIELDS.some(
    (field) =>
      Array.isArray(local?.[field]) &&
      completionArrayCompleteness(local[field], field) >
        completionArrayCompleteness(cloud?.[field], field)
  );
}

export function mergeDownloadedCardioLog(cloudLog, localLog) {
  if (!localLog || String(localLog.id) !== String(cloudLog?.id)) {
    return cloudLog;
  }

  if (!localCompletionIsRicher(localLog, cloudLog)) {
    return cloudLog;
  }

  // A completion timeline, prescription, segments, result snapshot, and HR
  // stage assignments describe one immutable execution. When the local copy is
  // demonstrably richer, preserve that group together rather than combining it
  // with a cloud execution from another version of the same workout. Ordinary
  // cloud fields such as notes and template display metadata remain
  // cloud-authoritative.
  return {
    ...cloudLog,
    ...(localLog.completedAt ? { completedAt: localLog.completedAt } : {}),
    ...(localLog.endedAt ? { endedAt: localLog.endedAt } : {}),
    ...(localLog.exercise ? { exercise: clone(localLog.exercise) } : {}),
    ...(localLog.format ? { format: localLog.format } : {}),
    ...(localLog.prescription ? { prescription: clone(localLog.prescription) } : {}),
    ...(localLog.results ? { results: clone(localLog.results) } : {}),
    ...(localLog.outdoor ? { outdoor: clone(localLog.outdoor) } : {}),
    ...(Array.isArray(localLog.segments) ? { segments: clone(localLog.segments) } : {}),
    ...(localLog.startedAt ? { startedAt: localLog.startedAt } : {}),
    ...(localLog.templateId != null ? { templateId: localLog.templateId } : {}),
    ...Object.fromEntries(
      COMPLETION_ARRAY_FIELDS
        .filter((field) => Array.isArray(localLog[field]))
        .map((field) => [field, clone(localLog[field])])
    ),
  };
}

export function mergeDownloadedCardioHistory(
  localHistory = [],
  cloudHistory = [],
  { preserveLocalOnly = false, removedLocalIds = [] } = {}
) {
  const localById = new Map(
    (Array.isArray(localHistory) ? localHistory : []).map((log) => [
      String(log?.id),
      log,
    ])
  );
  const cloudIds = new Set(
    (Array.isArray(cloudHistory) ? cloudHistory : []).map((log) =>
      String(log?.id)
    )
  );
  const removedIds = new Set((Array.isArray(removedLocalIds) ? removedLocalIds : []).map(String));
  const mergedCloudHistory = (Array.isArray(cloudHistory) ? cloudHistory : []).map(
    (cloudLog) =>
      mergeDownloadedCardioLog(cloudLog, localById.get(String(cloudLog?.id)))
  );

  if (!preserveLocalOnly) {
    return mergedCloudHistory;
  }

  // A dedicated Companion never deletes cardio history. Preserve an older
  // local-only log while its isolated, append-only sync is reconciling with
  // another device's cloud view.
  return [
    ...mergedCloudHistory,
    ...(Array.isArray(localHistory) ? localHistory : []).filter(
      (localLog) =>
        !cloudIds.has(String(localLog?.id)) &&
        !removedIds.has(String(localLog?.id))
    ),
  ].sort(
    (left, right) =>
      Date.parse(right?.completedAt || "") - Date.parse(left?.completedAt || "")
  );
}

export function applyLatestCardioCompletionToTemplates(
  templates = [],
  history = [],
  { clearTemplateIds = [] } = {}
) {
  const latestCompletionByTemplateId = new Map();
  const clearedTemplateIds = new Set(
    (Array.isArray(clearTemplateIds) ? clearTemplateIds : []).map(String)
  );

  (Array.isArray(history) ? history : []).forEach((log) => {
    if (log?.templateId === null || log?.templateId === undefined) return;

    const completedAt = String(log.completedAt || "");
    const completedAtMs = Date.parse(completedAt);

    if (!Number.isFinite(completedAtMs)) return;

    const templateId = String(log.templateId);
    const current = latestCompletionByTemplateId.get(templateId);

    if (!current || completedAtMs > current.timestamp) {
      latestCompletionByTemplateId.set(templateId, {
        timestamp: completedAtMs,
        value: completedAt,
      });
    }
  });

  return (Array.isArray(templates) ? templates : []).map((template) => {
    const latest = latestCompletionByTemplateId.get(String(template?.id));
    const templateTimestamp = Date.parse(template?.lastCompletedAt || "");

    return latest &&
      (!Number.isFinite(templateTimestamp) || latest.timestamp > templateTimestamp)
      ? { ...template, lastCompletedAt: latest.value }
      : !latest && clearedTemplateIds.has(String(template?.id))
        ? { ...template, lastCompletedAt: null }
      : template;
  });
}
