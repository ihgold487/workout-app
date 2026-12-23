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

function daysBetween(startDate, endDate) {
  return Math.round(
    (new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`)) /
      86400000
  );
}

function formatTrendDate(date) {
  const parsed = new Date(`${date}T00:00:00`);

  return Number.isFinite(parsed.getTime())
    ? parsed.toLocaleDateString([], { day: "numeric", month: "short" })
    : date;
}

function getYAxisTicks(minimum, maximum, count = 4) {
  const span = Math.max(1, maximum - minimum);

  return Array.from({ length: count + 1 }, (_, index) => {
    const value = minimum + (span * index) / count;
    return {
      label: Number.isInteger(value) ? String(value) : value.toFixed(1),
      value,
    };
  });
}

function ChartPoint({ ariaLabel, color, onSelect, selected, x, y }) {
  const select = () => onSelect();

  return (
    <g
      aria-label={ariaLabel}
      onClick={select}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      }}
      role="button"
      style={{ cursor: "pointer" }}
      tabIndex="0"
    >
      <circle cx={x} cy={y} fill="transparent" pointerEvents="all" r="16" />
      {selected && <circle cx={x} cy={y} fill="none" pointerEvents="none" r="9" stroke={color} strokeWidth="2" />}
      <circle cx={x} cy={y} fill={color} pointerEvents="none" r="5" />
    </g>
  );
}

function BloodPressureTrendChart({ sessions }) {
  const [selectedDate, setSelectedDate] = useState(null);
  const points = useMemo(() => {
    const valuesByDate = new Map();

    sessions.forEach((session) => {
      const average = getBloodPressureAverage(session.readings);
      const recordedAt = new Date(session.recordedAt || "");
      const date = session.date || (
        Number.isFinite(recordedAt.getTime()) ? getLocalDateKey(recordedAt) : ""
      );

      if (!date || !average) return;

      const values = valuesByDate.get(date) || {
        diastolic: [],
        sessionCount: 0,
        systolic: [],
      };
      values.diastolic.push(average.diastolic);
      values.systolic.push(average.systolic);
      values.sessionCount += 1;
      valuesByDate.set(date, values);
    });

    return [...valuesByDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, values]) => ({
        date,
        diastolic: Math.round(
          values.diastolic.reduce((sum, value) => sum + value, 0) /
            values.diastolic.length
        ),
        sessionCount: values.sessionCount,
        systolic: Math.round(
          values.systolic.reduce((sum, value) => sum + value, 0) /
            values.systolic.length
        ),
      }));
  }, [sessions]);

  if (points.length === 0) return null;

  const width = 360;
  const height = 220;
  const padding = { bottom: 30, left: 38, right: 14, top: 18 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const firstDate = points[0].date;
  const lastDate = points.at(-1).date;
  const dateSpan = Math.max(1, daysBetween(firstDate, lastDate));
  const readings = points.flatMap((point) => [point.systolic, point.diastolic]);
  const minimum = Math.max(0, Math.floor((Math.min(...readings) - 10) / 10) * 10);
  const maximum = Math.ceil((Math.max(...readings) + 10) / 10) * 10;
  const valueSpan = Math.max(1, maximum - minimum);
  const yAxisTicks = getYAxisTicks(minimum, maximum);
  const plotted = points.map((point) => ({
    ...point,
    x: points.length === 1
      ? width / 2
      : padding.left + (daysBetween(firstDate, point.date) / dateSpan) * plotWidth,
    diastolicY: height - padding.bottom - ((point.diastolic - minimum) / valueSpan) * plotHeight,
    systolicY: height - padding.bottom - ((point.systolic - minimum) / valueSpan) * plotHeight,
  }));
  const pathFor = (key) => plotted
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point[key].toFixed(1)}`)
    .join(" ");
  const selectedPoint = plotted.find((point) => point.date === selectedDate);
  const middlePoint = plotted[Math.floor((plotted.length - 1) / 2)];

  return (
    <div
      style={{
        background: "var(--surface-muted)",
        border: "1px solid var(--border)",
        borderRadius: "10px",
        display: "grid",
        gap: "8px",
        padding: "10px",
      }}
    >
      <div style={{ alignItems: "baseline", display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "space-between" }}>
        <strong>Blood-pressure trend</strong>
        <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>
          Daily session averages · mm Hg
        </span>
      </div>
      <div style={{ alignItems: "center", display: "flex", flexWrap: "wrap", gap: "12px", color: "var(--text-muted)", fontSize: "12px" }}>
        <span style={{ alignItems: "center", display: "inline-flex", gap: "5px" }}><i aria-hidden="true" style={{ background: "#c62828", borderRadius: "999px", height: "3px", width: "16px" }} />Systolic</span>
        <span style={{ alignItems: "center", display: "inline-flex", gap: "5px" }}><i aria-hidden="true" style={{ background: "#3f5f9b", borderRadius: "999px", height: "3px", width: "16px" }} />Diastolic</span>
      </div>
      <svg
        aria-label="Blood-pressure trend chart. Tap a systolic or diastolic point to see both values for that day."
        role="img"
        style={{ display: "block", width: "100%" }}
        viewBox={`0 0 ${width} ${height}`}
      >
        <line x1={padding.left} x2={padding.left} y1={padding.top} y2={height - padding.bottom} stroke="var(--border)" />
        {yAxisTicks.map((tick) => {
          const y = height - padding.bottom - ((tick.value - minimum) / valueSpan) * plotHeight;
          return (
            <g key={tick.value}>
              <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="var(--border)" strokeDasharray={tick.value === minimum || tick.value === maximum ? undefined : "3 3"} />
              <text fill="var(--text-muted)" fontSize="10" textAnchor="end" x={padding.left - 6} y={y + 4}>{tick.label}</text>
            </g>
          );
        })}
        <path d={pathFor("systolicY")} fill="none" stroke="#c62828" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        <path d={pathFor("diastolicY")} fill="none" stroke="#3f5f9b" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {plotted.flatMap((point) => [
          <ChartPoint
            ariaLabel={`${formatTrendDate(point.date)} systolic ${point.systolic} mm Hg; diastolic ${point.diastolic} mm Hg`}
            color="#c62828"
            key={`${point.date}-systolic`}
            onSelect={() => setSelectedDate(point.date)}
            selected={point.date === selectedDate}
            x={point.x}
            y={point.systolicY}
          />,
          <ChartPoint
            ariaLabel={`${formatTrendDate(point.date)} systolic ${point.systolic} mm Hg; diastolic ${point.diastolic} mm Hg`}
            color="#3f5f9b"
            key={`${point.date}-diastolic`}
            onSelect={() => setSelectedDate(point.date)}
            selected={point.date === selectedDate}
            x={point.x}
            y={point.diastolicY}
          />,
        ])}
        {plotted.length === 1 ? (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="middle" x={width / 2} y={height - 7}>{formatTrendDate(firstDate)}</text>
        ) : (
          <text fill="var(--text-muted)" fontSize="10" x={padding.left} y={height - 7}>{formatTrendDate(firstDate)}</text>
        )}
        {plotted.length > 2 && (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="middle" x={middlePoint.x} y={height - 7}>{formatTrendDate(middlePoint.date)}</text>
        )}
        {plotted.length > 1 && (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="end" x={width - padding.right} y={height - 7}>{formatTrendDate(lastDate)}</text>
        )}
      </svg>
      <span aria-live="polite" role="status" style={{ background: "var(--surface-raised)", borderRadius: "7px", color: "var(--text-muted)", fontSize: "12px", padding: "7px 8px" }}>
        {selectedPoint ? (
          <>{formatTrendDate(selectedPoint.date)} · Systolic {selectedPoint.systolic} mm Hg · Diastolic {selectedPoint.diastolic} mm Hg{selectedPoint.sessionCount > 1 ? ` · ${selectedPoint.sessionCount} sessions averaged` : ""}</>
        ) : "Tap either point for both blood-pressure values."}
      </span>
    </div>
  );
}

function HeartRateTrendChart({ sessions }) {
  const [selectedId, setSelectedId] = useState(null);
  const points = useMemo(() => sessions
    .map((session) => {
      const average = getBloodPressureAverage(session.readings);
      const timestamp = new Date(session.recordedAt || `${session.date}T00:00:00`);

      if (!average || !Number.isFinite(timestamp.getTime())) return null;

      return {
        date: session.date || getLocalDateKey(timestamp),
        id: session.id,
        pulse: average.pulse,
        recordedAt: timestamp,
        readingCount: session.readings.length,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.recordedAt - right.recordedAt), [sessions]);

  if (points.length === 0) return null;

  const width = 360;
  const height = 220;
  const padding = { bottom: 30, left: 38, right: 14, top: 18 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const readings = points.map((point) => point.pulse);
  const minimum = Math.max(0, Math.floor((Math.min(...readings) - 5) / 5) * 5);
  const maximum = Math.ceil((Math.max(...readings) + 5) / 5) * 5;
  const valueSpan = Math.max(1, maximum - minimum);
  const yAxisTicks = getYAxisTicks(minimum, maximum);
  const firstTime = points[0].recordedAt.getTime();
  const lastTime = points.at(-1).recordedAt.getTime();
  const timeSpan = Math.max(1, lastTime - firstTime);
  const plotted = points.map((point, index) => ({
    ...point,
    x: points.length === 1
      ? width / 2
      : padding.left + (lastTime === firstTime
        ? (index / (points.length - 1)) * plotWidth
        : ((point.recordedAt.getTime() - firstTime) / timeSpan) * plotWidth),
    y: height - padding.bottom - ((point.pulse - minimum) / valueSpan) * plotHeight,
  }));
  const path = plotted
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
  const selectedPoint = plotted.find((point) => point.id === selectedId);
  const middlePoint = plotted[Math.floor((plotted.length - 1) / 2)];

  return (
    <div
      style={{
        background: "var(--surface-muted)",
        border: "1px solid var(--border)",
        borderRadius: "10px",
        display: "grid",
        gap: "8px",
        padding: "10px",
      }}
    >
      <div style={{ alignItems: "baseline", display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "space-between" }}>
        <strong>Heart-rate trend</strong>
        <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>Session-average pulse · bpm</span>
      </div>
      <svg
        aria-label="Heart-rate trend chart. Tap a point to see the captured pulse and time."
        role="img"
        style={{ display: "block", width: "100%" }}
        viewBox={`0 0 ${width} ${height}`}
      >
        <line x1={padding.left} x2={padding.left} y1={padding.top} y2={height - padding.bottom} stroke="var(--border)" />
        {yAxisTicks.map((tick) => {
          const y = height - padding.bottom - ((tick.value - minimum) / valueSpan) * plotHeight;
          return (
            <g key={tick.value}>
              <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="var(--border)" strokeDasharray={tick.value === minimum || tick.value === maximum ? undefined : "3 3"} />
              <text fill="var(--text-muted)" fontSize="10" textAnchor="end" x={padding.left - 6} y={y + 4}>{tick.label}</text>
            </g>
          );
        })}
        <path d={path} fill="none" stroke="#c62828" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {plotted.map((point) => (
          <ChartPoint
            ariaLabel={`${formatSessionTime(point)} pulse ${point.pulse} bpm`}
            color="#c62828"
            key={point.id}
            onSelect={() => setSelectedId(point.id)}
            selected={point.id === selectedId}
            x={point.x}
            y={point.y}
          />
        ))}
        {plotted.length === 1 ? (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="middle" x={width / 2} y={height - 7}>{formatTrendDate(points[0].date)}</text>
        ) : (
          <text fill="var(--text-muted)" fontSize="10" x={padding.left} y={height - 7}>{formatTrendDate(points[0].date)}</text>
        )}
        {plotted.length > 2 && (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="middle" x={middlePoint.x} y={height - 7}>{formatTrendDate(middlePoint.date)}</text>
        )}
        {plotted.length > 1 && (
          <text fill="var(--text-muted)" fontSize="10" textAnchor="end" x={width - padding.right} y={height - 7}>{formatTrendDate(points.at(-1).date)}</text>
        )}
      </svg>
      <span aria-live="polite" role="status" style={{ background: "var(--surface-raised)", borderRadius: "7px", color: "var(--text-muted)", fontSize: "12px", padding: "7px 8px" }}>
        {selectedPoint ? `${formatSessionTime(selectedPoint)} · Pulse ${selectedPoint.pulse} bpm · ${selectedPoint.readingCount} readings averaged` : "Tap a point for its captured pulse and time."}
      </span>
    </div>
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
            <BloodPressureTrendChart sessions={sortedSessions} />
            <HeartRateTrendChart sessions={sortedSessions} />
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
