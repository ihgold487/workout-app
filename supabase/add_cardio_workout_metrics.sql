-- Typed summaries and time-series details for completed cardio logs.
-- Run after add_cardio_workouts.sql.

alter table public.cardio_workout_logs
  add column if not exists duration_seconds integer,
  add column if not exists moving_duration_seconds integer,
  add column if not exists distance_meters numeric,
  add column if not exists average_speed_meters_per_second numeric,
  add column if not exists maximum_speed_meters_per_second numeric,
  add column if not exists minimum_moving_speed_meters_per_second numeric,
  add column if not exists grade_percent numeric,
  add column if not exists resistance_value numeric,
  add column if not exists power_watts numeric,
  add column if not exists cadence_rpm numeric,
  add column if not exists calories_kilocalories numeric,
  add column if not exists elevation_gain_meters numeric,
  add column if not exists elevation_loss_meters numeric,
  add column if not exists average_heart_rate_bpm numeric,
  add column if not exists minimum_heart_rate_bpm numeric,
  add column if not exists maximum_heart_rate_bpm numeric;

create index if not exists cardio_workout_logs_user_exercise_completed_idx
  on public.cardio_workout_logs (user_id, completed_at desc)
  where deleted_at is null;

create table if not exists public.cardio_workout_segments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  cardio_workout_log_id uuid not null references public.cardio_workout_logs (id) on delete cascade,
  position integer not null,
  segment_type text not null check (segment_type in ('phase', 'split')),
  phase_kind text,
  label text,
  elapsed_start_seconds integer,
  elapsed_end_seconds integer,
  target_snapshot jsonb not null default '{}'::jsonb,
  results jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cardio_workout_log_id, position)
);

create index if not exists cardio_workout_segments_log_position_idx
  on public.cardio_workout_segments (cardio_workout_log_id, position);

drop trigger if exists cardio_workout_segments_set_updated_at
  on public.cardio_workout_segments;
create trigger cardio_workout_segments_set_updated_at
before update on public.cardio_workout_segments
for each row
execute function public.set_updated_at();

alter table public.cardio_workout_segments enable row level security;

drop policy if exists "Users can manage their cardio workout segments"
  on public.cardio_workout_segments;
create policy "Users can manage their cardio workout segments"
on public.cardio_workout_segments
for all
using (auth.uid() = user_id and public.is_app_user_approved())
with check (auth.uid() = user_id and public.is_app_user_approved());

create table if not exists public.cardio_heart_rate_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  cardio_workout_log_id uuid not null references public.cardio_workout_logs (id) on delete cascade,
  sampled_at timestamptz not null,
  beats_per_minute numeric not null check (beats_per_minute > 0),
  created_at timestamptz not null default now(),
  unique (cardio_workout_log_id, sampled_at)
);

create index if not exists cardio_heart_rate_samples_log_time_idx
  on public.cardio_heart_rate_samples (cardio_workout_log_id, sampled_at);

alter table public.cardio_heart_rate_samples enable row level security;

drop policy if exists "Users can manage their cardio heart rate samples"
  on public.cardio_heart_rate_samples;
create policy "Users can manage their cardio heart rate samples"
on public.cardio_heart_rate_samples
for all
using (auth.uid() = user_id and public.is_app_user_approved())
with check (auth.uid() = user_id and public.is_app_user_approved());
