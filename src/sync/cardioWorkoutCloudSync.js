import { isSupabaseConfigured, supabase } from "./supabaseClient";
import { skipBlockedRemoteWrite } from "./remoteWritePolicy";
import { roundCardioDurationSeconds } from "../utils/cardioWorkouts";

const LOCAL_APP_SOURCE = "local_app";

function assertCloudReady(session) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured.");
  }

  if (!session?.user?.id) {
    throw new Error("Sign in before using cloud sync.");
  }
}

function parseLocalSourceKey(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && String(numeric) === String(value)
    ? numeric
    : value;
}

function templateToCloud(template, userId) {
  return {
    created_at: template.createdAt || new Date().toISOString(),
    deleted_at: null,
    exercise_snapshot: template.exercise || {},
    last_completed_at: template.lastCompletedAt || null,
    name: template.name,
    prescription: template.prescription || {},
    source: LOCAL_APP_SOURCE,
    source_key: String(template.id),
    updated_at: new Date().toISOString(),
    user_id: userId,
    workout_format: template.format,
  };
}

export function logToCloud(log, userId) {
  const results = log.results || {};
  const heartRate = results.heartRate || {};

  return {
    average_heart_rate_bpm: heartRate.averageBeatsPerMinute ?? null,
    average_speed_meters_per_second:
      results.averageSpeedMetersPerSecond ?? null,
    calories_kilocalories: results.caloriesKilocalories ?? null,
    cadence_rpm: results.cadenceRpm ?? null,
    completed_at: log.completedAt || new Date().toISOString(),
    created_at: log.createdAt || log.completedAt || new Date().toISOString(),
    deleted_at: null,
    exercise_snapshot: log.exercise || {},
    distance_meters: results.distanceMeters ?? null,
    // The summary columns are integers in Supabase. Keep sub-second timing in
    // the JSON result and phase-execution detail, but upload whole seconds here.
    duration_seconds: roundCardioDurationSeconds(results.durationSeconds),
    ended_at: log.endedAt || null,
    elevation_gain_meters: results.elevationGainMeters ?? null,
    elevation_loss_meters: results.elevationLossMeters ?? null,
    grade_percent: results.gradePercent ?? null,
    maximum_heart_rate_bpm: heartRate.maximumBeatsPerMinute ?? null,
    maximum_speed_meters_per_second: results.maxSpeedMetersPerSecond ?? null,
    minimum_heart_rate_bpm: heartRate.minimumBeatsPerMinute ?? null,
    minimum_moving_speed_meters_per_second:
      results.minimumMovingSpeedMetersPerSecond ?? null,
    moving_duration_seconds: roundCardioDurationSeconds(
      results.movingDurationSeconds
    ),
    notes: log.notes || null,
    power_watts: results.powerWatts ?? null,
    prescription: log.prescription || {},
    resistance_value: results.resistance ?? null,
    results,
    source: LOCAL_APP_SOURCE,
    source_key: String(log.id),
    started_at: log.startedAt || null,
    template_name: log.templateName || null,
    template_source_key:
      log.templateId == null ? null : String(log.templateId),
    updated_at: new Date().toISOString(),
    user_id: userId,
    workout_format: log.format,
  };
}

function segmentToCloud(segment, userId, logId) {
  return {
    cardio_workout_log_id: logId,
    elapsed_end_seconds: segment.elapsedEndSeconds ?? null,
    elapsed_start_seconds: segment.elapsedStartSeconds ?? null,
    label: segment.label || null,
    phase_kind: segment.phaseKind || null,
    position: Number(segment.position) || 0,
    results: segment.results || {},
    segment_type: segment.kind || "phase",
    target_snapshot: segment.target || {},
    user_id: userId,
  };
}

function heartRateSampleToCloud(sample, userId, logId) {
  return {
    beats_per_minute: sample.beatsPerMinute,
    cardio_workout_log_id: logId,
    sampled_at: sample.sampledAt,
    source_name: sample.sourceName || null,
    user_id: userId,
  };
}

async function uploadCardioLogDetails(history, cloudLogs, userId) {
  const logIdBySourceKey = new Map(
    (cloudLogs || []).map((log) => [String(log.source_key), log.id])
  );
  const segmentRows = [];
  const heartRateRows = [];

  for (const log of history) {
    const logId = logIdBySourceKey.get(String(log.id));
    if (!logId) continue;

    for (const segment of Array.isArray(log.segments) ? log.segments : []) {
      segmentRows.push(segmentToCloud(segment, userId, logId));
    }
    for (const sample of Array.isArray(log.results?.heartRate?.samples)
      ? log.results.heartRate.samples
      : []) {
      heartRateRows.push(heartRateSampleToCloud(sample, userId, logId));
    }
  }

  if (segmentRows.length > 0) {
    const { error } = await supabase
      .from("cardio_workout_segments")
      .upsert(segmentRows, { onConflict: "cardio_workout_log_id,position" });
    if (error) throw error;
  }

  if (heartRateRows.length > 0) {
    const { error } = await supabase
      .from("cardio_heart_rate_samples")
      .upsert(heartRateRows, { onConflict: "cardio_workout_log_id,sampled_at" });
    if (error) throw error;
  }
}

async function softDeleteMissingRows(table, sourceKeys, userId) {
  const { data, error } = await supabase
    .from(table)
    .select("id,source_key")
    .eq("user_id", userId)
    .eq("source", LOCAL_APP_SOURCE)
    .is("deleted_at", null);

  if (error) throw error;

  const missingIds = (data || [])
    .filter((row) => !sourceKeys.includes(String(row.source_key)))
    .map((row) => row.id);

  if (missingIds.length === 0) return;

  const { error: deleteError } = await supabase
    .from(table)
    .update({ deleted_at: new Date().toISOString() })
    .in("id", missingIds);

  if (deleteError) throw deleteError;
}

export async function uploadCardioWorkouts(
  templates = [],
  history = [],
  session
) {
  if (skipBlockedRemoteWrite("cardio workout push", true)) return;

  assertCloudReady(session);
  const userId = session.user.id;
  const templateRows = templates.map((template) => templateToCloud(template, userId));
  const logRows = history.map((log) => logToCloud(log, userId));

  if (templateRows.length > 0) {
    const { error } = await supabase
      .from("cardio_workout_templates")
      .upsert(templateRows, { onConflict: "user_id,source,source_key" });
    if (error) throw error;
  }

  if (logRows.length > 0) {
    const { data, error } = await supabase
      .from("cardio_workout_logs")
      .upsert(logRows, { onConflict: "user_id,source,source_key" })
      .select("id,source_key");
    if (error) throw error;

    await uploadCardioLogDetails(history, data, userId);
  }

  await softDeleteMissingRows(
    "cardio_workout_templates",
    templates.map((template) => String(template.id)),
    userId
  );
  await softDeleteMissingRows(
    "cardio_workout_logs",
    history.map((log) => String(log.id)),
    userId
  );
}

function cloudTemplateToLocal(template) {
  return {
    createdAt: template.created_at,
    exercise: template.exercise_snapshot || {},
    format: template.workout_format,
    id: parseLocalSourceKey(template.source_key),
    lastCompletedAt: template.last_completed_at || null,
    name: template.name,
    prescription: template.prescription || {},
    updatedAt: template.updated_at,
  };
}

function cloudLogToLocal(log, segments = [], heartRateSamples = []) {
  const existingResults = log.results || {};
  const existingHeartRate = existingResults.heartRate || {};
  const typedHeartRate = {
    averageBeatsPerMinute:
      log.average_heart_rate_bpm ?? existingHeartRate.averageBeatsPerMinute,
    maximumBeatsPerMinute:
      log.maximum_heart_rate_bpm ?? existingHeartRate.maximumBeatsPerMinute,
    minimumBeatsPerMinute:
      log.minimum_heart_rate_bpm ?? existingHeartRate.minimumBeatsPerMinute,
    source: existingHeartRate.source,
    samples:
      heartRateSamples.length > 0
        ? heartRateSamples.map((sample) => ({
            beatsPerMinute: sample.beats_per_minute,
            sampledAt: sample.sampled_at,
            ...(sample.source_name ? { sourceName: sample.source_name } : {}),
          }))
        : existingHeartRate.samples || [],
  };
  const results = {
    ...existingResults,
    averageSpeedMetersPerSecond:
      log.average_speed_meters_per_second ?? existingResults.averageSpeedMetersPerSecond,
    caloriesKilocalories:
      log.calories_kilocalories ?? existingResults.caloriesKilocalories,
    cadenceRpm: log.cadence_rpm ?? existingResults.cadenceRpm,
    distanceMeters: log.distance_meters ?? existingResults.distanceMeters,
    durationSeconds: log.duration_seconds ?? existingResults.durationSeconds,
    elevationGainMeters:
      log.elevation_gain_meters ?? existingResults.elevationGainMeters,
    elevationLossMeters:
      log.elevation_loss_meters ?? existingResults.elevationLossMeters,
    gradePercent: log.grade_percent ?? existingResults.gradePercent,
    maxSpeedMetersPerSecond:
      log.maximum_speed_meters_per_second ?? existingResults.maxSpeedMetersPerSecond,
    minimumMovingSpeedMetersPerSecond:
      log.minimum_moving_speed_meters_per_second ??
      existingResults.minimumMovingSpeedMetersPerSecond,
    movingDurationSeconds:
      log.moving_duration_seconds ?? existingResults.movingDurationSeconds,
    powerWatts: log.power_watts ?? existingResults.powerWatts,
    resistance: log.resistance_value ?? existingResults.resistance,
    ...(Object.values(typedHeartRate).some((value) =>
      Array.isArray(value) ? value.length > 0 : value != null
    ) ? { heartRate: typedHeartRate } : {}),
  };

  return {
    completedAt: log.completed_at,
    createdAt: log.created_at,
    endedAt: log.ended_at || null,
    exercise: log.exercise_snapshot || {},
    format: log.workout_format,
    id: parseLocalSourceKey(log.source_key),
    notes: log.notes || "",
    prescription: log.prescription || {},
    results,
    segments: segments.map((segment) => ({
      elapsedEndSeconds: segment.elapsed_end_seconds,
      elapsedStartSeconds: segment.elapsed_start_seconds,
      kind: segment.segment_type,
      label: segment.label,
      phaseKind: segment.phase_kind,
      position: segment.position,
      results: segment.results || {},
      target: segment.target_snapshot || {},
    })),
    startedAt: log.started_at || null,
    templateId:
      log.template_source_key == null
        ? null
        : parseLocalSourceKey(log.template_source_key),
    templateName: log.template_name || "",
    updatedAt: log.updated_at,
  };
}

export async function downloadCardioWorkouts(
  localTemplates = [],
  localHistory = [],
  session,
  { keepLocalOnly = false } = {}
) {
  assertCloudReady(session);

  const [templateResponse, logResponse] = await Promise.all([
    supabase
      .from("cardio_workout_templates")
      .select("*")
      .eq("user_id", session.user.id)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false }),
    supabase
      .from("cardio_workout_logs")
      .select("*")
      .eq("user_id", session.user.id)
      .is("deleted_at", null)
      .order("completed_at", { ascending: false }),
  ]);

  if (templateResponse.error) throw templateResponse.error;
  if (logResponse.error) throw logResponse.error;

  const logIds = (logResponse.data || []).map((log) => log.id);
  let segmentRows = [];
  let heartRateRows = [];

  if (logIds.length > 0 && !keepLocalOnly) {
    const [segmentResponse, heartRateResponse] = await Promise.all([
      supabase
        .from("cardio_workout_segments")
        .select("*")
        .in("cardio_workout_log_id", logIds)
        .order("position", { ascending: true }),
      supabase
        .from("cardio_heart_rate_samples")
        .select("*")
        .in("cardio_workout_log_id", logIds)
        .order("sampled_at", { ascending: true }),
    ]);
    if (segmentResponse.error) throw segmentResponse.error;
    if (heartRateResponse.error) throw heartRateResponse.error;
    segmentRows = segmentResponse.data || [];
    heartRateRows = heartRateResponse.data || [];
  }

  const segmentsByLogId = new Map();
  const heartRateByLogId = new Map();
  for (const segment of segmentRows) {
    const rows = segmentsByLogId.get(segment.cardio_workout_log_id) || [];
    rows.push(segment);
    segmentsByLogId.set(segment.cardio_workout_log_id, rows);
  }
  for (const sample of heartRateRows) {
    const rows = heartRateByLogId.get(sample.cardio_workout_log_id) || [];
    rows.push(sample);
    heartRateByLogId.set(sample.cardio_workout_log_id, rows);
  }

  return {
    history: keepLocalOnly
      ? localHistory
      : (logResponse.data || []).map((log) =>
          cloudLogToLocal(
            log,
            segmentsByLogId.get(log.id) || [],
            heartRateByLogId.get(log.id) || []
          )
        ),
    templates: keepLocalOnly
      ? localTemplates
      : (templateResponse.data || []).map(cloudTemplateToLocal),
  };
}
