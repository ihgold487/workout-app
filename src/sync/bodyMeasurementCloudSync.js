import { isSupabaseConfigured, supabase } from "./supabaseClient";
import { skipBlockedRemoteWrite } from "./remoteWritePolicy";

const BODY_MEASUREMENTS_TABLE = "body_measurements";
const LOCAL_APP_SOURCE = "local_app";

function assertCloudReady(session) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured.");
  }

  if (!session?.user?.id) {
    throw new Error("Sign in before using cloud sync.");
  }
}

function sourceKeyForDate(date) {
  return `body-weight:${date}`;
}

function cloudWeightEntryToLocal(row) {
  return {
    date: row.measured_on,
    id: row.source_key || row.id,
    unit: row.body_weight_unit || "lb",
    weight: Number(row.body_weight_value),
  };
}

function cloudWaistEntryToLocal(row) {
  return {
    date: row.measured_on,
    id: row.source_key || row.id,
    unit: row.waist_unit || "cm",
    value: Number(row.waist_value),
  };
}

async function getCloudMeasurementForDate(userId, date) {
  const { data, error } = await supabase
    .from(BODY_MEASUREMENTS_TABLE)
    .select("id,body_weight_value,body_weight_unit,waist_value,waist_unit,source,source_key,metadata")
    .eq("user_id", userId)
    .eq("measured_on", date)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function upsertMeasurement(entry, session, { unitFallback, valueKey, valueColumn, unitColumn }) {
  const value = Number(entry?.[valueKey]);
  if (!entry?.date || !Number.isFinite(value) || value <= 0) {
    return { applied: false };
  }

  assertCloudReady(session);
  const existing = await getCloudMeasurementForDate(session.user.id, entry.date);
  const { error } = await supabase
    .from(BODY_MEASUREMENTS_TABLE)
    .upsert({
      body_weight_unit: existing?.body_weight_unit || "lb",
      body_weight_value: existing?.body_weight_value ?? null,
      deleted_at: null,
      measured_on: entry.date,
      metadata: {
        ...(existing?.metadata || {}),
        [`${valueKey}_local_id`]: entry.id ?? null,
      },
      source: existing?.source || LOCAL_APP_SOURCE,
      source_key: existing?.source_key || sourceKeyForDate(entry.date),
      waist_unit: existing?.waist_unit || null,
      waist_value: existing?.waist_value ?? null,
      [unitColumn]: entry.unit || unitFallback,
      [valueColumn]: value,
      updated_at: new Date().toISOString(),
      user_id: session.user.id,
    }, {
      onConflict: "user_id,source,source_key",
    });

  if (error) throw error;
  return { applied: true };
}

async function deleteMeasurementValue(entryDate, session, { valueColumn }) {
  assertCloudReady(session);
  const existing = await getCloudMeasurementForDate(session.user.id, entryDate);
  if (!existing) return { applied: true };

  const hasOtherValue = valueColumn === "body_weight_value"
    ? Number.isFinite(Number(existing.waist_value))
    : Number.isFinite(Number(existing.body_weight_value));
  const { error } = hasOtherValue
    ? await supabase
      .from(BODY_MEASUREMENTS_TABLE)
      .update({
        [valueColumn]: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
    : await supabase
      .from(BODY_MEASUREMENTS_TABLE)
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);

  if (error) throw error;
  return { applied: true };
}

export async function downloadBodyWeightEntries(session) {
  const measurements = await downloadBodyMeasurementEntries(session);
  return measurements.bodyWeightEntries;
}

export async function downloadBodyMeasurementEntries(session) {
  assertCloudReady(session);

  const { data, error } = await supabase
    .from(BODY_MEASUREMENTS_TABLE)
    .select("id,measured_on,body_weight_value,body_weight_unit,waist_value,waist_unit,source_key")
    .eq("user_id", session.user.id)
    .is("deleted_at", null)
    .order("measured_on", {
      ascending: true,
    });

  if (error) {
    throw error;
  }

  return {
    bodyWeightEntries: (data || [])
      .filter((row) => row.body_weight_value != null)
      .map(cloudWeightEntryToLocal),
    waistCircumferenceEntries: (data || [])
      .filter((row) => row.waist_value != null)
      .map(cloudWaistEntryToLocal),
  };
}

export async function uploadBodyWeightEntries(entries, session) {
  const blockedResult = skipBlockedRemoteWrite("body-weight push", { uploaded: 0 });
  if (blockedResult) return blockedResult;

  assertCloudReady(session);

  const validEntries = (entries || []).filter(
    (entry) => entry?.date && Number.isFinite(Number(entry.weight))
  );

  if (validEntries.length === 0) {
    return {
      uploaded: 0,
    };
  }

  await Promise.all(validEntries.map((entry) =>
    upsertMeasurement(entry, session, {
      unitColumn: "body_weight_unit",
      unitFallback: "lb",
      valueColumn: "body_weight_value",
      valueKey: "weight",
    })
  ));

  return {
    uploaded: validEntries.length,
  };
}

export async function upsertBodyWeightEntry(entry, session) {
  if (skipBlockedRemoteWrite("body-weight push", { uploaded: 0 })) {
    return { applied: false };
  }
  return upsertMeasurement(entry, session, {
    unitColumn: "body_weight_unit",
    unitFallback: "lb",
    valueColumn: "body_weight_value",
    valueKey: "weight",
  });
}

export async function deleteBodyWeightEntry(entryDate, session) {
  if (skipBlockedRemoteWrite("body-weight delete", true)) {
    return { applied: false };
  }

  return deleteMeasurementValue(entryDate, session, {
    valueColumn: "body_weight_value",
  });
}

export async function upsertWaistCircumferenceEntry(entry, session) {
  if (skipBlockedRemoteWrite("waist-circumference push", { uploaded: 0 })) {
    return { applied: false };
  }
  return upsertMeasurement(entry, session, {
    unitColumn: "waist_unit",
    unitFallback: "cm",
    valueColumn: "waist_value",
    valueKey: "value",
  });
}

export async function deleteWaistCircumferenceEntry(entryDate, session) {
  if (skipBlockedRemoteWrite("waist-circumference delete", true)) {
    return { applied: false };
  }
  return deleteMeasurementValue(entryDate, session, {
    valueColumn: "waist_value",
  });
}
