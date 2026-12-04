-- Actual cardio execution timing and heart-rate source identity.
-- Safe to run after add_cardio_workouts.sql and add_cardio_workout_metrics.sql.

alter table public.cardio_workout_logs
  add column if not exists ended_at timestamptz;

alter table public.cardio_heart_rate_samples
  add column if not exists source_name text;
