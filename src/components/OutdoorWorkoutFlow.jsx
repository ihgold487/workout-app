import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, MapPin, Pause, Play, Square, Timer, Trash2 } from "lucide-react";
import coolDownPhaseIcon from "../assets/cardio-phase-icons/CoolDown.png";
import recoveryPhaseIcon from "../assets/cardio-phase-icons/Recovery.png";
import {
  addOutdoorLocationListener,
  addOutdoorStateListener,
  canUseNativeOutdoorWorkout,
  finishOutdoorWorkout,
  getOutdoorWorkoutState,
  hideOutdoorMap,
  pauseOutdoorWorkout,
  resumeOutdoorWorkout,
  setOutdoorMapRoute,
  showOutdoorMap,
  startOutdoorWorkout,
} from "../native/outdoorWorkout";
import {
  canUseNativeAppleHealth,
  getHeartRateSamples,
  startWatchWorkout,
  stopWatchWorkout,
} from "../native/appleHealth";
import {
  createOutdoorWorkoutLog,
  normalizeOutdoorRoutePoints,
  summarizeOutdoorWorkout,
} from "../utils/outdoorWorkouts";
import { metersPerSecondToMph, metersToMiles } from "../utils/cardioWorkouts";

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function elapsedSeconds(startedAt, sampledAt) {
  const started = Date.parse(startedAt || "");
  const sampled = Date.parse(sampledAt || "");
  return Number.isFinite(started) && Number.isFinite(sampled)
    ? Math.max(0, (sampled - started) / 1000)
    : null;
}

function seriesPath(samples, width, height, valueFor, durationSeconds) {
  const values = samples
    .map((sample) => ({ elapsed: Number(sample.elapsedSeconds), value: Number(valueFor(sample)) }))
    .filter(({ elapsed, value }) => Number.isFinite(elapsed) && Number.isFinite(value));
  if (values.length < 2) return "";
  const maxElapsed = Math.max(Number(durationSeconds) || 0, ...values.map(({ elapsed }) => elapsed), 1);
  const minValue = Math.min(...values.map(({ value }) => value));
  const maxValue = Math.max(...values.map(({ value }) => value));
  const range = Math.max(maxValue - minValue, 1);
  return values.map(({ elapsed, value }, index) => {
    const x = 4 + elapsed / maxElapsed * (width - 8);
    const y = height - 4 - (value - minValue) / range * (height - 8);
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
}

export function OutdoorRouteTrace({ routePoints = [] }) {
  const points = normalizeOutdoorRoutePoints(routePoints);
  if (points.length < 2) {
    return (
      <div className="outdoor-route-trace__empty">
        {routePoints.length > 0
          ? "GPS is filtering stationary drift. Start walking to draw the route."
          : "Getting a stable GPS location…"}
      </div>
    );
  }
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const latitudeRange = Math.max(maxLatitude - minLatitude, 0.0001);
  const longitudeRange = Math.max(maxLongitude - minLongitude, 0.0001);
  const width = 360;
  const height = 180;
  const path = points.map((point, index) => {
    const x = 16 + (point.longitude - minLongitude) / longitudeRange * (width - 32);
    const y = 16 + (maxLatitude - point.latitude) / latitudeRange * (height - 32);
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  const first = points[0];
  const last = points.at(-1);
  const position = (point) => ({
    x: 16 + (point.longitude - minLongitude) / longitudeRange * (width - 32),
    y: 16 + (maxLatitude - point.latitude) / latitudeRange * (height - 32),
  });
  const start = position(first);
  const end = position(last);

  return (
    <svg aria-label="GPS route trace" className="outdoor-route-trace" role="img" viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <pattern height="18" id="route-grid" patternUnits="userSpaceOnUse" width="18">
          <path d="M 18 0 L 0 0 0 18" fill="none" stroke="currentColor" strokeOpacity=".09" strokeWidth="1" />
        </pattern>
      </defs>
      <rect fill="url(#route-grid)" height={height} rx="12" width={width} />
      <path d={path} fill="none" stroke="var(--accent)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" />
      <circle cx={start.x} cy={start.y} fill="#2f8a6a" r="6" stroke="var(--surface-raised)" strokeWidth="3" />
      <circle cx={end.x} cy={end.y} fill="#c8225e" r="6" stroke="var(--surface-raised)" strokeWidth="3" />
    </svg>
  );
}

function OutdoorMap({ fitRoute = false, followsUser = false, routePoints = [] }) {
  const mapRef = useRef(null);
  const normalizedRoutePoints = useMemo(
    () => normalizeOutdoorRoutePoints(routePoints).map(({ latitude, longitude }) => ({ latitude, longitude })),
    [routePoints]
  );

  useEffect(() => {
    if (!canUseNativeOutdoorWorkout()) return undefined;
    let disposed = false;
    const syncFrame = () => {
      const element = mapRef.current;
      if (!element || disposed) return;
      const { height, left, top, width } = element.getBoundingClientRect();
      const frame = { height, width, x: left, y: top };
      void showOutdoorMap({ followsUser, ...frame }).catch(() => {});
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncFrame);
    if (mapRef.current) observer?.observe(mapRef.current);
    window.addEventListener("orientationchange", syncFrame);
    window.addEventListener("resize", syncFrame);
    window.addEventListener("scroll", syncFrame, true);
    syncFrame();
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener("orientationchange", syncFrame);
      window.removeEventListener("resize", syncFrame);
      window.removeEventListener("scroll", syncFrame, true);
      void hideOutdoorMap();
    };
  }, [fitRoute, followsUser]);

  useEffect(() => {
    if (!canUseNativeOutdoorWorkout()) return;
    void setOutdoorMapRoute({ fitRoute, routePoints: normalizedRoutePoints }).catch(() => {});
  }, [fitRoute, normalizedRoutePoints]);

  if (!canUseNativeOutdoorWorkout()) return <OutdoorRouteTrace routePoints={routePoints} />;
  return <div aria-label="Outdoor map" className="outdoor-map" ref={mapRef} role="img" />;
}

export function OutdoorMetricsTimeline({ heartRateSamples = [], samples = [], startedAt }) {
  const measurementSamples = samples.map((sample) => ({
    ...sample,
    elapsedSeconds: sample.elapsedSeconds ?? elapsedSeconds(startedAt, sample.sampledAt),
  }));
  const heartRate = heartRateSamples.map((sample) => ({
    ...sample,
    elapsedSeconds: elapsedSeconds(startedAt, sample.sampledAt),
  }));
  const durationSeconds = Math.max(
    0,
    ...measurementSamples.map((sample) => Number(sample.elapsedSeconds) || 0),
    ...heartRate.map((sample) => Number(sample.elapsedSeconds) || 0)
  );
  const panels = [
    { color: "#2f8a6a", label: "Speed", samples: measurementSamples, unit: "mph", valueFor: (sample) => sample.speedMetersPerSecond == null ? null : Number(sample.speedMetersPerSecond) * 2.23694 },
    { color: "#3f5f9b", label: "Elevation", samples: measurementSamples, unit: "ft", valueFor: (sample) => sample.altitudeMeters == null ? null : Number(sample.altitudeMeters) * 3.28084 },
    { color: "#c8225e", label: "Heart rate", samples: heartRate, unit: "bpm", valueFor: (sample) => sample.beatsPerMinute },
  ];
  const populatedPanels = panels.filter((panel) => panel.samples.filter((sample) => Number.isFinite(Number(panel.valueFor(sample)))).length > 1);
  if (populatedPanels.length === 0) return null;

  return (
    <section className="outdoor-metrics-timeline">
      <div>
        <strong>Activity timeline</strong>
        <p>Speed, elevation, and heart rate share the same elapsed-time axis.</p>
      </div>
      <div className="outdoor-metrics-timeline__panels">
        {populatedPanels.map((panel) => {
          const values = panel.samples.map(panel.valueFor).filter((value) => Number.isFinite(Number(value)));
          const path = seriesPath(panel.samples, 320, 62, panel.valueFor, durationSeconds);
          return (
            <div className="outdoor-metrics-timeline__panel" key={panel.label}>
              <span>{panel.label} <em>{Math.round(Math.min(...values))}–{Math.round(Math.max(...values))} {panel.unit}</em></span>
              <svg aria-label={`${panel.label} over elapsed time`} role="img" viewBox="0 0 320 62">
                <path d="M 0 31 H 320" stroke="var(--border)" strokeWidth="1" />
                <path d={path} fill="none" stroke={panel.color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
              </svg>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function OutdoorWorkoutAnalysis({ workout }) {
  const routePoints = workout?.outdoor?.routePoints || [];
  const samples = workout?.outdoor?.samples || [];
  const heartRateSamples = workout?.results?.heartRate?.samples || [];
  if (routePoints.length === 0 && samples.length === 0) return null;
  return (
    <div className="outdoor-workout-analysis">
      <div>
        <strong>GPS route</strong>
        <OutdoorMap fitRoute routePoints={routePoints} />
      </div>
      <OutdoorMetricsTimeline heartRateSamples={heartRateSamples} samples={samples} startedAt={workout?.startedAt} />
    </div>
  );
}

export default function OutdoorWorkoutFlow({ onCancel, onComplete }) {
  const [activityType, setActivityType] = useState("walk");
  const [state, setState] = useState({ active: false, pauseIntervals: [], routePoints: [] });
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const watchStartedRef = useRef(false);
  const isActive = Boolean(state.active);
  const isPaused = Boolean(state.paused);
  const startedAt = state.startedAt;
  const summary = useMemo(() => summarizeOutdoorWorkout({
    endAt: new Date(now).toISOString(),
    pauseIntervals: state.pauseIntervals || [],
    routePoints: state.routePoints || [],
    startedAt,
  }), [now, startedAt, state.pauseIntervals, state.routePoints]);

  useEffect(() => {
    let cancelled = false;
    const mergeState = (next) => {
      if (!cancelled) setState((current) => ({ ...current, ...next }));
    };
    void getOutdoorWorkoutState().then(mergeState).catch((error) => setStatus(error.message));
    const listeners = Promise.all([
      addOutdoorLocationListener((point) => {
        setState((current) => ({ ...current, routePoints: [...(current.routePoints || []), point] }));
      }),
      addOutdoorStateListener((next) => {
        mergeState(next);
        if (next.error) setStatus(next.error);
        if (next.authorizationDenied) setStatus("Allow precise location in Settings to record an outdoor activity.");
      }),
    ]);
    return () => {
      cancelled = true;
      void listeners.then((items) => items.forEach((item) => item.remove()));
    };
  }, []);

  useEffect(() => {
    if (!isActive || isPaused) return undefined;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [isActive, isPaused]);

  useEffect(() => {
    if (!isActive || !startedAt || watchStartedRef.current || !canUseNativeAppleHealth()) return;
    watchStartedRef.current = true;
    void startWatchWorkout({ activity: activityType === "walk" ? "walkingOutdoor" : "runningOutdoor" })
      .catch(() => setStatus("GPS recording is active. Apple Watch heart rate was not started; you can still record without it."));
  }, [activityType, isActive, startedAt]);

  const start = async () => {
    setStatus("");
    setNow(Date.now());
    try {
      const next = await startOutdoorWorkout({ activityType });
      setState((current) => ({ ...current, ...next }));
      if (next.authorizationRequested) setStatus("Allow precise location when prompted. Recording will begin automatically.");
    } catch (error) {
      setStatus(error?.message || "Outdoor recording could not start.");
    }
  };

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const completed = await finishOutdoorWorkout();
      if (canUseNativeAppleHealth()) {
        try {
          await stopWatchWorkout();
        } catch {
          // Saving GPS data does not depend on an available Apple Watch.
        }
      }
      let heartRateSamples = [];
      if (canUseNativeAppleHealth() && completed.startedAt && completed.endedAt) {
        try {
          const result = await getHeartRateSamples({ endDate: completed.endedAt, startDate: completed.startedAt });
          heartRateSamples = Array.isArray(result.samples) ? result.samples : [];
        } catch {
          // Heart-rate delivery can lag behind a just-completed Watch workout.
        }
      }
      await onComplete(createOutdoorWorkoutLog({
        activityType: completed.activityType || activityType,
        endAt: completed.endedAt || new Date().toISOString(),
        heartRateSamples,
        pauseIntervals: completed.pauseIntervals || [],
        routePoints: completed.routePoints || [],
        startedAt: completed.startedAt || startedAt,
      }));
    } catch (error) {
      setStatus(error?.message || "The outdoor activity could not be saved.");
      setSaving(false);
    }
  };

  const discard = async ({ confirm = true } = {}) => {
    if (!isActive) {
      onCancel();
      return;
    }
    if (discarding || saving) return;
    if (confirm && !window.confirm("Finish and discard this outdoor activity? It will not be added to your cardio history.")) return;
    setDiscarding(true);
    setStatus("");
    try {
      await finishOutdoorWorkout();
      if (canUseNativeAppleHealth() && watchStartedRef.current) {
        try {
          await stopWatchWorkout();
        } catch {
          // The local workout is still discarded if Watch cleanup is unavailable.
        }
      }
      onCancel();
    } catch (error) {
      setStatus(error?.message || "The outdoor activity could not be discarded.");
      setDiscarding(false);
    }
  };

  const exit = () => {
    void discard();
  };

  if (!canUseNativeOutdoorWorkout()) {
    return <section className="outdoor-workout-flow"><p>Outdoor GPS recording is available in the iPhone app.</p><button onClick={onCancel} type="button">Back</button></section>;
  }

  return (
    <section className="outdoor-workout-flow">
      <header className="outdoor-workout-flow__header">
        <button aria-label="Return to Home" onClick={exit} type="button"><ArrowLeft size={18} /> Home</button>
        <span><MapPin size={17} /> Outdoor activity</span>
      </header>

      {!isActive ? (
        <div className="outdoor-workout-flow__start">
          <h1>Record an outdoor activity</h1>
          <p>GPS route, speed, elevation, and available Apple Watch heart rate will save with your cardio history.</p>
          <OutdoorMap followsUser />
          <p className="outdoor-workout-flow__map-note">Your location can appear while stationary; only verified movement counts toward the workout.</p>
          <div className="outdoor-workout-flow__type-picker">
            <button className={activityType === "walk" ? "is-selected" : ""} data-activity="walk" onClick={() => setActivityType("walk")} type="button">
              <span aria-hidden="true" className="outdoor-workout-flow__activity-icon" style={{ "--activity-icon": `url(${coolDownPhaseIcon})` }} />
              <span>Outdoor walk</span>
            </button>
            <button className={activityType === "run" ? "is-selected" : ""} data-activity="run" onClick={() => setActivityType("run")} type="button">
              <span aria-hidden="true" className="outdoor-workout-flow__activity-icon" style={{ "--activity-icon": `url(${recoveryPhaseIcon})` }} />
              <span>Outdoor run</span>
            </button>
          </div>
          <button className="outdoor-workout-flow__start-button" onClick={start} type="button"><Play size={20} /> Start {activityType}</button>
        </div>
      ) : (
        <>
          <div className="outdoor-workout-flow__metrics">
            <span>Distance<strong>{summary.distanceMeters ? `${metersToMiles(summary.distanceMeters)} mi` : "—"}</strong></span>
            <span>Average speed<strong>{summary.averageSpeedMetersPerSecond ? `${metersPerSecondToMph(summary.averageSpeedMetersPerSecond)} mph` : "—"}</strong></span>
            <span><Timer size={15} /> Elapsed<strong>{formatDuration((now - Date.parse(startedAt || now)) / 1000)}</strong></span>
          </div>
          <OutdoorMap followsUser routePoints={state.routePoints} />
          <p className="outdoor-workout-flow__map-note">
            {(state.routePoints || []).length > 1
              ? "Your verified route is shown in green."
              : "Your location is shown on the map. Start walking to draw the route."}
          </p>
          <div className="outdoor-workout-flow__controls">
            <button onClick={() => (isPaused ? resumeOutdoorWorkout() : pauseOutdoorWorkout()).catch((error) => setStatus(error.message))} type="button">
              {isPaused ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}
            </button>
            <button className="outdoor-workout-flow__discard" disabled={saving || discarding} onClick={() => void discard()} type="button"><Trash2 size={18} /> {discarding ? "Discarding…" : "Finish & discard"}</button>
            <button className="outdoor-workout-flow__finish" disabled={saving || discarding} onClick={finish} type="button"><Square size={18} /> {saving ? "Saving…" : "Finish & save"}</button>
          </div>
          <OutdoorMetricsTimeline samples={summary.samples || []} startedAt={startedAt} />
        </>
      )}
      {status && <p aria-live="polite" className="outdoor-workout-flow__status">{status}</p>}
    </section>
  );
}
