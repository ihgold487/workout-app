import { useMemo, useState } from "react";
import { HeartPulse, Plus, Trash2, X } from "lucide-react";
import {
  DIASTOLIC_RANGE,
  formatBloodPressureReading,
  getBloodPressureAverage,
  getLocalDateKey,
  normalizeBloodPressureReadings,
  PULSE_RANGE,
  SYSTOLIC_RANGE,
} from "../utils/bloodPressure";

const systolicOptions = Array.from(
  { length: SYSTOLIC_RANGE.max - SYSTOLIC_RANGE.min + 1 },
  (_, index) => SYSTOLIC_RANGE.min + index
);
const diastolicOptions = Array.from(
  { length: DIASTOLIC_RANGE.max - DIASTOLIC_RANGE.min + 1 },
  (_, index) => DIASTOLIC_RANGE.min + index
);
const pulseOptions = Array.from(
  { length: PULSE_RANGE.max - PULSE_RANGE.min + 1 },
  (_, index) => PULSE_RANGE.min + index
);

function defaultRecordedAt(initialDate) {
  const now = new Date();
  const date = initialDate || getLocalDateKey(now);
  const time = initialDate && initialDate !== getLocalDateKey(now)
    ? "08:00"
    : `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  return `${date}T${time}`;
}

function createReading() {
  return { diastolic: 80, pulse: 70, systolic: 120 };
}

function createSessionId() {
  return typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : `blood-pressure-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatSessionTime(session) {
  const date = new Date(session.recordedAt || `${session.date}T00:00:00`);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : session.date;
}

function BloodPressurePicker({ label, onChange, options, value }) {
  return (
    <label style={{ display: "grid", gap: "4px", minWidth: 0 }}>
      <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>{label}</span>
      <select
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        value={value}
      >
        {options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

export default function BloodPressureSheet({
  initialDate,
  onClose,
  onDelete,
  onSave,
  sessions = [],
}) {
  const [recordedAt, setRecordedAt] = useState(() => defaultRecordedAt(initialDate));
  const [readings, setReadings] = useState(() => [createReading(), createReading()]);
  const [error, setError] = useState("");
  const [advisory, setAdvisory] = useState("");
  const sortedSessions = useMemo(
    () => [...sessions].sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt)),
    [sessions]
  );

  function updateReading(index, key, value) {
    setReadings((current) => current.map((reading, readingIndex) =>
      readingIndex === index ? { ...reading, [key]: value } : reading
    ));
    setError("");
  }

  function saveSession() {
    const normalizedReadings = normalizeBloodPressureReadings(readings);
    const parsedRecordedAt = new Date(recordedAt);

    if (!Number.isFinite(parsedRecordedAt.getTime())) {
      setError("Choose when this measurement session was taken.");
      return;
    }
    if (normalizedReadings.length !== readings.length || normalizedReadings.length < 2) {
      setError("Add at least two readings with systolic higher than diastolic.");
      return;
    }

    const average = getBloodPressureAverage(normalizedReadings);
    onSave({
      date: getLocalDateKey(parsedRecordedAt),
      id: createSessionId(),
      readings: normalizedReadings,
      recordedAt: parsedRecordedAt.toISOString(),
    });
    setAdvisory(
      average.systolic > 180 || average.diastolic > 120
        ? "This average is above 180/120 mm Hg. Retake it after at least one minute; with symptoms such as chest pain, shortness of breath, weakness, vision change, or difficulty speaking, call 911."
        : "Blood-pressure session saved."
    );
    setReadings([createReading(), createReading()]);
  }

  return (
    <div
      aria-label="Blood pressure"
      aria-modal="true"
      onClick={onClose}
      role="dialog"
      style={{ alignItems: "flex-end", background: "rgba(0,0,0,.45)", display: "flex", inset: 0, justifyContent: "center", position: "fixed", zIndex: 2350 }}
    >
      <section
        onClick={(event) => event.stopPropagation()}
        style={{ background: "var(--surface-raised)", borderRadius: "18px 18px 0 0", boxSizing: "border-box", display: "grid", gap: "14px", maxHeight: "min(760px, calc(100dvh - 18px))", maxWidth: "620px", overflow: "auto", padding: "16px 16px calc(16px + env(safe-area-inset-bottom))", width: "100%" }}
      >
        <header style={{ alignItems: "center", display: "flex", justifyContent: "space-between" }}>
          <span style={{ alignItems: "center", display: "inline-flex", gap: "8px" }}>
            <HeartPulse color="#c62828" size={22} />
            <strong>Blood pressure</strong>
          </span>
          <button aria-label="Close blood pressure" onClick={onClose} type="button"><X size={20} /></button>
        </header>

        <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: 0 }}>
          Record at least two readings. Each blood-pressure and pulse reading is saved, along with the session averages.
        </p>

        <label style={{ display: "grid", gap: "4px" }}>
          <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>Date and time</span>
          <input onChange={(event) => setRecordedAt(event.target.value)} type="datetime-local" value={recordedAt} />
        </label>

        <div style={{ display: "grid", gap: "8px" }}>
          {readings.map((reading, index) => (
            <div key={index} style={{ alignItems: "end", background: "var(--surface-muted)", borderRadius: "10px", display: "grid", gap: "8px", gridTemplateColumns: "1fr 1fr 1fr auto", padding: "10px" }}>
              <BloodPressurePicker label={`Systolic · reading ${index + 1}`} onChange={(value) => updateReading(index, "systolic", value)} options={systolicOptions} value={reading.systolic} />
              <BloodPressurePicker label={`Diastolic · reading ${index + 1}`} onChange={(value) => updateReading(index, "diastolic", value)} options={diastolicOptions} value={reading.diastolic} />
              <BloodPressurePicker label={`Pulse · reading ${index + 1}`} onChange={(value) => updateReading(index, "pulse", value)} options={pulseOptions} value={reading.pulse} />
              {readings.length > 2 && (
                <button aria-label={`Remove reading ${index + 1}`} onClick={() => setReadings((current) => current.filter((_, readingIndex) => readingIndex !== index))} type="button"><Trash2 size={17} /></button>
              )}
            </div>
          ))}
        </div>

        {readings.length < 3 && (
          <button onClick={() => setReadings((current) => [...current, createReading()])} type="button">
            <Plus size={17} /> Add third reading
          </button>
        )}
        {error && <p role="alert" style={{ color: "var(--danger-text)", fontSize: "13px", margin: 0 }}>{error}</p>}
        {advisory && <p aria-live="polite" style={{ color: advisory.startsWith("This average") ? "var(--danger-text)" : "var(--text-muted)", fontSize: "13px", margin: 0 }}>{advisory}</p>}
        <button className="app-primary-action" onClick={saveSession} type="button">Save blood-pressure session</button>

        {sortedSessions.length > 0 && (
          <div style={{ borderTop: "1px solid var(--border)", display: "grid", gap: "8px", paddingTop: "14px" }}>
            <strong>Recorded sessions</strong>
            {sortedSessions.map((session) => {
              const average = getBloodPressureAverage(session.readings);
              return (
                <div key={session.id} style={{ alignItems: "center", background: "var(--surface-muted)", borderRadius: "10px", display: "grid", gap: "5px", gridTemplateColumns: "minmax(0, 1fr) auto", padding: "10px" }}>
                  <span style={{ display: "grid", gap: "2px" }}>
                    <strong>{formatBloodPressureReading(average)} average</strong>
                    <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>{formatSessionTime(session)} · {session.readings.length} readings: {session.readings.map(formatBloodPressureReading).join(", ")}</span>
                  </span>
                  <button aria-label={`Delete blood-pressure session from ${formatSessionTime(session)}`} onClick={() => onDelete(session.id)} type="button"><Trash2 size={17} /></button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
