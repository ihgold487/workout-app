function errorMessage(error) {
  return String(error?.message || error || "").trim();
}

export function describeCardioCloudUploadFailure(error) {
  const message = errorMessage(error);

  if (/workout_format|cardio_workout_logs_workout_format_check/i.test(message)) {
    return "The cloud database does not yet permit outdoor cardio workouts. Apply the outdoor cardio migration, then refresh to retry this saved workout.";
  }

  if (/source_name|ended_at/i.test(message)) {
    return "The cloud database is missing the current cardio execution fields. Apply the cardio execution-metadata migration, then refresh to retry this saved workout.";
  }

  if (/calories_kilocalories|distance_meters|moving_duration_seconds|elevation_gain_meters|average_speed_meters_per_second/i.test(message)) {
    return "The cloud database is missing the current cardio summary fields. Apply the cardio metrics migration, then refresh to retry this saved workout.";
  }

  return message || "The cloud did not confirm this cardio workout. It remains saved safely on this device and will retry.";
}
