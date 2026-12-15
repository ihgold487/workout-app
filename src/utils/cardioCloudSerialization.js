const CARDIO_COMPLETION_METADATA_KEY = "_cardioCompletion";
const CARDIO_COMPLETION_METADATA_VERSION = 1;
const COMPLETION_ARRAY_FIELDS = [
  "executedStageTimeline",
  "prescribedStageSchedule",
  "timerRunIntervals",
];

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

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

export function mergeDownloadedCardioHistory(localHistory = [], cloudHistory = []) {
  const localById = new Map(
    (Array.isArray(localHistory) ? localHistory : []).map((log) => [
      String(log?.id),
      log,
    ])
  );

  return (Array.isArray(cloudHistory) ? cloudHistory : []).map((cloudLog) =>
    mergeDownloadedCardioLog(cloudLog, localById.get(String(cloudLog?.id)))
  );
}
