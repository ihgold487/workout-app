-- Allow GPS-recorded outdoor activities to use the existing cardio log table.
-- Route points, pause intervals, and aligned sensor samples are retained in
-- the JSON results envelope rather than a separate row per GPS point.

alter table public.cardio_workout_logs
  drop constraint if exists cardio_workout_logs_workout_format_check;

alter table public.cardio_workout_logs
  add constraint cardio_workout_logs_workout_format_check
  check (workout_format in ('steady', 'hiit', 'outdoor'));
