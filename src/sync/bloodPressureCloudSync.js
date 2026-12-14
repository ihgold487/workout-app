import { getBloodPressureSessionDate, normalizeBloodPressureReadings } from "../utils/bloodPressure";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import { skipBlockedRemoteWrite } from "./remoteWritePolicy";

const BLOOD_PRESSURE_TABLE = "blood_pressure_readings";
const LOCAL_APP_SOURCE = "local_app";

function assertCloudReady(session) {
  if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
  if (!session?.user?.id) throw new Error("Sign in before using cloud sync.");
}

function localSessionFromRows(rows) {
  const first = rows[0];
  return {
    date: first.recorded_on,
    id: first.session_key,
    readings: rows
      .sort((left, right) => left.reading_index - right.reading_index)
      .map((row) => ({ diastolic: Number(row.diastolic), pulse: Number(row.pulse), systolic: Number(row.systolic) })),
    recordedAt: first.recorded_at,
  };
}

export async function downloadBloodPressureSessions(session) {
  assertCloudReady(session);
  const { data, error } = await supabase
    .from(BLOOD_PRESSURE_TABLE)
    .select("session_key,recorded_on,recorded_at,reading_index,systolic,diastolic,pulse")
    .eq("user_id", session.user.id)
    .is("deleted_at", null)
    .order("recorded_at", { ascending: true })
    .order("reading_index", { ascending: true });

  if (error) throw error;

  const sessions = new Map();
  (data || []).forEach((row) => {
    const rows = sessions.get(row.session_key) || [];
    rows.push(row);
    sessions.set(row.session_key, rows);
  });

  return [...sessions.values()].map(localSessionFromRows);
}

export async function upsertBloodPressureSession(entry, session) {
  if (skipBlockedRemoteWrite("blood-pressure push", { applied: false })) {
    return { applied: false };
  }
  assertCloudReady(session);

  const readings = normalizeBloodPressureReadings(entry?.readings);
  const date = getBloodPressureSessionDate(entry);
  const recordedAt = new Date(entry?.recordedAt || "");
  if (!entry?.id || readings.length < 2 || !date || !Number.isFinite(recordedAt.getTime())) {
    return { applied: false };
  }

  const now = new Date().toISOString();
  const rows = readings.map((reading, index) => ({
    deleted_at: null,
    diastolic: reading.diastolic,
    pulse: reading.pulse,
    reading_index: index,
    recorded_at: recordedAt.toISOString(),
    recorded_on: date,
    session_key: entry.id,
    source: LOCAL_APP_SOURCE,
    source_key: `blood-pressure:${entry.id}:${index}`,
    systolic: reading.systolic,
    updated_at: now,
    user_id: session.user.id,
  }));
  const { error } = await supabase
    .from(BLOOD_PRESSURE_TABLE)
    .upsert(rows, { onConflict: "user_id,source,source_key" });

  if (error) throw error;
  return { applied: true };
}

export async function deleteBloodPressureSession(sessionId, session) {
  if (skipBlockedRemoteWrite("blood-pressure delete", { applied: false })) {
    return { applied: false };
  }
  assertCloudReady(session);
  if (!sessionId) return { applied: false };

  const { error } = await supabase
    .from(BLOOD_PRESSURE_TABLE)
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("user_id", session.user.id)
    .eq("session_key", sessionId)
    .is("deleted_at", null);

  if (error) throw error;
  return { applied: true };
}
