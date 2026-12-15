-- Blood-pressure sessions retain every individual reading so the app can show
-- the session average without losing the values recorded one minute apart.

create table if not exists public.blood_pressure_readings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_key text not null,
  recorded_on date not null,
  recorded_at timestamptz not null,
  reading_index smallint not null check (reading_index >= 0),
  systolic integer not null check (systolic between 50 and 250),
  diastolic integer not null check (diastolic between 30 and 150),
  pulse integer not null check (pulse between 30 and 240),
  source text not null default 'user',
  source_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint blood_pressure_readings_systolic_greater_than_diastolic
    check (systolic > diastolic)
);

-- Existing deployments may have created this table before pulse tracking was
-- introduced. `create table if not exists` does not add new columns, so keep
-- the migration safe to re-run against those databases.
alter table public.blood_pressure_readings
add column if not exists pulse integer not null check (pulse between 30 and 240);

create index if not exists blood_pressure_readings_user_recorded_at_idx
on public.blood_pressure_readings (user_id, recorded_at desc)
where deleted_at is null;
create unique index if not exists blood_pressure_readings_user_source_key_idx
on public.blood_pressure_readings (user_id, source, source_key);

drop trigger if exists blood_pressure_readings_set_updated_at on public.blood_pressure_readings;
create trigger blood_pressure_readings_set_updated_at
before update on public.blood_pressure_readings
for each row execute function public.set_updated_at();

alter table public.blood_pressure_readings enable row level security;

drop policy if exists "Users can manage their blood pressure readings" on public.blood_pressure_readings;
create policy "Users can manage their blood pressure readings"
on public.blood_pressure_readings
for all
using (auth.uid() = user_id and public.is_app_user_approved())
with check (auth.uid() = user_id and public.is_app_user_approved());
