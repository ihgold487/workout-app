-- Waist circumference is stored alongside body weight for the same date.
-- Safe to run repeatedly on existing installations.

alter table public.body_measurements
  add column if not exists waist_value numeric,
  add column if not exists waist_unit text;
