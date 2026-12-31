import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, HeartPulse, MapPin, Pause, Play, RefreshCw, Square, Timer, Trash2, X } from "lucide-react";
import coolDownPhaseIcon from "../assets/cardio-phase-icons/CoolDown.png";
import recoveryPhaseIcon from "../assets/cardio-phase-icons/Recovery.png";
import {
  addOutdoorLocationListener,
  addOutdoorGpsReadinessListener,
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
  addExternalHeartRateConnectionListener,
  addExternalHeartRateDiagnosticListener,
  addExternalHeartRateListener,
  canUseNativeExternalHeartRate,
  connectExternalHeartRateMonitor,
  connectSavedExternalHeartRateMonitor,
  disconnectExternalHeartRateMonitor,
  finishExternalHeartRateWorkoutCapture,
  getExternalHeartRateDiagnostics,
  getExternalHeartRateWorkoutCapture,
  getSavedExternalHeartRateMonitor,
  scanForExternalHeartRateMonitors,
  resetExternalHeartRateDiagnostics,
  setExternalHeartRateWorkoutCapturePaused,
  startExternalHeartRateWorkoutCapture,
} from "../native/externalHeartRate";
import { AppSectionCard, AppSectionHeading } from "./ui/AppSurface";
import OutdoorSpotifyControls from "./OutdoorSpotifyControls";
import {
  createOutdoorWorkoutLog,
  normalizeOutdoorRoutePoints,
  summarizeOutdoorWorkout,
} from "../utils/outdoorWorkouts";
import { metersPerSecondToMph, metersToMiles } from "../utils/cardioWorkouts";
import {
  appendExternalHeartRateDiagnosticEvent,
  createExternalHeartRateDiagnostics,
  createExternalHeartRateSensorMetadata,
  finishExternalHeartRateDiagnostics,
  getExternalHeartRateAlertsEnabled,
  getHeartRateSignalState,
  mergeExternalHeartRateSamples,
  offsetHeartRateFreshnessTimestamp,
  setExternalHeartRateAlertsEnabled,
} from "../utils/externalHeartRateDiagnostics";
import {
  triggerNativeHeartRateSignalLostAlert,
  triggerNativeHeartRateSignalRestoredAlert,
} from "../native/pickerHaptics";

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatPace(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "—";
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} /mi`;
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

function formatHeartRateTimestamp(value) {
  const date = new Date(value || "");
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString() : null;
}

function ExternalHeartRateConnectionCard() {
  const [devices, setDevices] = useState([]);
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [connectedDevice, setConnectedDevice] = useState(null);
  const [latestSample, setLatestSample] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let heartRateListener;
    let connectionListener;

    Promise.all([
      addExternalHeartRateListener((sample) => {
        if (cancelled) return;
        setLatestSample(sample);
        setStatus("connected");
      }),
      addExternalHeartRateConnectionListener((next) => {
        if (cancelled) return;
        if (next.connected) {
          setStatus("connected");
          setConnectedDevice((current) => current || {
            deviceId: next.deviceId,
            name: next.name || "External heart-rate monitor",
          });
          return;
        }
        setConnectedDevice(null);
        setStatus("idle");
        if (next.message) setMessage(next.message);
      }),
    ]).then(([heartRate, connection]) => {
      if (cancelled) {
        void heartRate.remove();
        void connection.remove();
        return;
      }
      heartRateListener = heartRate;
      connectionListener = connection;
    });

    return () => {
      cancelled = true;
      void heartRateListener?.remove();
      void connectionListener?.remove();
    };
  }, []);

  const scan = async () => {
    setStatus("scanning");
    setMessage("");
    setLatestSample(null);
    try {
      const foundDevices = await scanForExternalHeartRateMonitors();
      setDevices(foundDevices);
      setStatus("idle");
      setMessage(foundDevices.length
        ? "Choose the COROS monitor to confirm its live Bluetooth connection."
        : "No Bluetooth heart-rate monitor was found. Wear the COROS HR31 so its green lights are active, then scan again.");
    } catch (error) {
      setStatus("idle");
      setMessage(error?.message || "Unable to scan for Bluetooth heart-rate monitors.");
    }
  };

  const connect = async (device) => {
    setStatus("connecting");
    setMessage("");
    try {
      const result = await connectExternalHeartRateMonitor(device.deviceId);
      setConnectedDevice({
        deviceId: result.deviceId || device.deviceId,
        name: result.name || device.name,
      });
      setDevices([]);
      setStatus("connected");
      setMessage("Connected. A live BPM reading here will carry into the outdoor activity.");
    } catch (error) {
      setStatus("idle");
      setMessage(error?.message || "Unable to connect to that heart-rate monitor.");
    }
  };

  const disconnect = async () => {
    await disconnectExternalHeartRateMonitor();
    setConnectedDevice(null);
    setLatestSample(null);
    setStatus("idle");
    setMessage("Disconnected from the external heart-rate monitor.");
  };

  return (
    <AppSectionCard className="cardio-apple-health-experiment">
      <AppSectionHeading
        eyebrow="Optional connection test"
        subtitle="Connect your COROS monitor before starting. It remains connected when the outdoor activity begins."
        title="External heart-rate monitor"
      />
      <p className="cardio-apple-health-experiment__status">
        Wear the COROS HR31, then scan and connect. A live BPM value confirms that the phone can receive its Bluetooth heart-rate stream.
      </p>
      <button className="app-secondary-action" disabled={status === "scanning" || status === "connecting"} onClick={scan} type="button">
        <RefreshCw size={16} />
        {status === "scanning" ? "Scanning for HR monitors…" : "Scan for heart-rate monitors"}
      </button>
      {devices.length > 0 && !connectedDevice && (
        <div style={{ display: "grid", gap: "8px" }}>
          {devices.map((device) => (
            <button className="app-secondary-action" disabled={status === "connecting"} key={device.deviceId} onClick={() => void connect(device)} type="button">
              <HeartPulse size={16} />
              {status === "connecting" ? "Connecting…" : `Connect ${device.name}`}
            </button>
          ))}
        </div>
      )}
      {connectedDevice && (
        <div className="cardio-heart-rate-window__reading">
          <strong>{latestSample?.beatsPerMinute != null ? `${Math.round(latestSample.beatsPerMinute)} bpm` : "Connected"}</strong>
          <span>{connectedDevice.name}</span>
          {latestSample?.sampledAt && <small>Latest reading {formatHeartRateTimestamp(latestSample.sampledAt)}</small>}
          <button className="app-secondary-action" onClick={() => void disconnect()} type="button">Disconnect test</button>
        </div>
      )}
      {message && <p className="cardio-apple-health-experiment__status">{message}</p>}
    </AppSectionCard>
  );
}

function OutdoorHeartRateTimeline({ now, samples, startedAt }) {
  const startedAtMs = Date.parse(startedAt || "");
  const currentAtMs = Number(now);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(currentAtMs)) return null;
  const durationSeconds = Math.max(1, (currentAtMs - startedAtMs) / 1000);
  const readings = samples.map((sample) => ({
    beatsPerMinute: Number(sample.beatsPerMinute),
    elapsedSeconds: elapsedSeconds(startedAt, sample.sampledAt),
  })).filter((sample) => (
    Number.isFinite(sample.beatsPerMinute) &&
    Number.isFinite(sample.elapsedSeconds) &&
    sample.elapsedSeconds >= 0 &&
    sample.elapsedSeconds <= durationSeconds
  ));
  if (readings.length === 0) return null;

  const width = 320;
  const height = 132;
  const chartTop = 24;
  const chartBottom = 96;
  const values = readings.map((sample) => sample.beatsPerMinute);
  const minimum = Math.max(0, Math.floor(Math.min(...values) / 10) * 10 - 5);
  const maximum = Math.max(minimum + 20, Math.ceil(Math.max(...values) / 10) * 10 + 5);
  const xFor = (seconds) => seconds / durationSeconds * width;
  const yFor = (beatsPerMinute) => chartBottom - (beatsPerMinute - minimum) / (maximum - minimum) * (chartBottom - chartTop);
  const path = readings.map((sample, index) => `${index === 0 ? "M" : "L"}${xFor(sample.elapsedSeconds).toFixed(1)} ${yFor(sample.beatsPerMinute).toFixed(1)}`).join(" ");

  return (
    <div className="cardio-heart-rate-timeline">
      <div className="cardio-heart-rate-timeline__heading">
        <strong>Live heart rate</strong>
        <span>{readings.length} {readings.length === 1 ? "reading" : "readings"} · {formatDuration(durationSeconds)} elapsed</span>
      </div>
      <svg aria-label="Live external heart rate over elapsed time" role="img" viewBox={`0 0 ${width} ${height}`}>
        {[chartTop, (chartTop + chartBottom) / 2, chartBottom].map((y) => <line key={y} stroke="var(--border)" x1="0" x2={width} y1={y} y2={y} />)}
        {readings.length > 1 && <path d={path} fill="none" stroke="#c8225e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />}
        {readings.map((sample, index) => <circle cx={xFor(sample.elapsedSeconds)} cy={yFor(sample.beatsPerMinute)} fill="#c8225e" key={`${sample.elapsedSeconds}-${index}`} r="3" />)}
        <text fill="var(--text-muted)" fontSize="10" x="0" y="14">{maximum} bpm</text>
        <text fill="var(--text-muted)" fontSize="10" x="0" y={height - 22}>{minimum} bpm</text>
        <text fill="var(--text-muted)" fontSize="10" x="0" y={height - 6}>Start</text>
        <text fill="var(--text-muted)" fontSize="10" textAnchor="end" x={width} y={height - 6}>{formatDuration(durationSeconds)}</text>
      </svg>
    </div>
  );
}

function OutdoorExternalHeartRateCard({
  isAppBackgrounded,
  isPaused,
  now,
  onDiagnostic,
  onMonitor,
  onSample,
  reconciliationToken,
  samples,
  startedAt,
}) {
  const [monitor, setMonitor] = useState(null);
  const [connectionState, setConnectionState] = useState("checking");
  const [message, setMessage] = useState("");
  const [lastValidAt, setLastValidAt] = useState(null);
  const [monitoringStartedAt, setMonitoringStartedAt] = useState(null);
  const [alertsEnabled, setAlertsEnabled] = useState(getExternalHeartRateAlertsEnabled);
  const interruptionAlertedRef = useRef(false);
  const lastSignalStateRef = useRef(null);
  const monitorRef = useRef(null);
  const pausedAtRef = useRef(null);

  const updateMonitor = useCallback((changes) => {
    const nextMonitor = { ...monitorRef.current, ...changes };
    monitorRef.current = nextMonitor;
    setMonitor(nextMonitor);
    onMonitor?.(nextMonitor);
    return nextMonitor;
  }, [onMonitor]);

  const connectSavedMonitor = useCallback(async () => {
    setConnectionState("connecting");
    setMessage("");
    try {
      const result = await connectSavedExternalHeartRateMonitor();
      updateMonitor({
        deviceId: result.deviceId || monitorRef.current?.deviceId,
        name: result.name || monitorRef.current?.name || "External heart-rate monitor",
        subscriptionState: result.subscriptionState || monitorRef.current?.subscriptionState || null,
      });
      setMonitoringStartedAt(new Date().toISOString());
      setConnectionState("connected");
    } catch (error) {
      setConnectionState("unavailable");
      setMessage(error?.message || "Unable to connect to the saved external heart-rate monitor.");
    }
  }, [updateMonitor]);

  useEffect(() => {
    let cancelled = false;
    let heartRateListener;
    let connectionListener;
    let diagnosticListener;

    async function begin() {
      [heartRateListener, connectionListener, diagnosticListener] = await Promise.all([
        addExternalHeartRateListener((sample) => { if (!cancelled) onSample(sample); }),
        addExternalHeartRateConnectionListener((next) => {
          if (cancelled) return;
          if (next.connected) {
            setConnectionState("connected");
            updateMonitor({
              deviceId: next.deviceId,
              name: next.name || monitorRef.current?.name || "External heart-rate monitor",
              subscriptionState: next.subscriptionState || monitorRef.current?.subscriptionState || null,
            });
          } else {
            setConnectionState("unavailable");
            if (next.message) setMessage(next.message);
          }
        }),
        addExternalHeartRateDiagnosticListener((event) => {
          if (!cancelled) onDiagnostic?.({ ...event, source: "native" });
        }),
      ]);
      if (cancelled) {
        void heartRateListener.remove();
        void connectionListener.remove();
        void diagnosticListener.remove();
        return;
      }
      try {
        const savedMonitor = await getSavedExternalHeartRateMonitor();
        if (cancelled) return;
        if (!savedMonitor.configured) {
          setConnectionState("unavailable");
          setMessage("No external monitor is connected. Return home after this activity to connect one.");
          return;
        }
        updateMonitor(savedMonitor);
        await connectSavedMonitor();
      } catch (error) {
        if (!cancelled) {
          setConnectionState("unavailable");
          setMessage(error?.message || "Unable to prepare the external heart-rate monitor.");
        }
      }
    }

    void begin();
    return () => {
      cancelled = true;
      void heartRateListener?.remove();
      void connectionListener?.remove();
      void diagnosticListener?.remove();
      void disconnectExternalHeartRateMonitor();
    };
  }, [connectSavedMonitor, onDiagnostic, onSample, startedAt, updateMonitor]);

  const latestSample = samples.at(-1) || null;
  useEffect(() => {
    if (!latestSample?.sampledAt || isAppBackgrounded) return;
    setLastValidAt(latestSample.sampledAt);
  }, [isAppBackgrounded, latestSample?.sampledAt]);

  useEffect(() => {
    if (!reconciliationToken) return;
    setLastValidAt(latestSample?.sampledAt || null);
    setMonitoringStartedAt(new Date().toISOString());
    lastSignalStateRef.current = null;
  }, [latestSample?.sampledAt, reconciliationToken]);

  useEffect(() => {
    if (isPaused) {
      pausedAtRef.current ??= Date.now();
      return;
    }
    if (!pausedAtRef.current) return;
    const pausedFor = Date.now() - pausedAtRef.current;
    pausedAtRef.current = null;
    setLastValidAt((value) => offsetHeartRateFreshnessTimestamp(value, pausedFor));
    setMonitoringStartedAt((value) => offsetHeartRateFreshnessTimestamp(value, pausedFor));
  }, [isPaused]);

  const signalState = getHeartRateSignalState({
    connected: connectionState === "connected",
    lastValidAt,
    monitoringStartedAt,
    now,
    timerStatus: isPaused ? "paused" : "running",
  });
  useEffect(() => {
    if (
      isAppBackgrounded ||
      !monitor ||
      ["checking", "connecting"].includes(connectionState) ||
      lastSignalStateRef.current === signalState
    ) return;

    const previous = lastSignalStateRef.current;
    lastSignalStateRef.current = signalState;
    const at = new Date().toISOString();
    if (signalState === "stale") {
      onDiagnostic?.({ type: "stale", at, lastValidAt });
    } else if (signalState === "unavailable" || signalState === "disconnected") {
      if (!interruptionAlertedRef.current) {
        interruptionAlertedRef.current = true;
        onDiagnostic?.({ type: signalState, at, lastValidAt });
        if (alertsEnabled) void triggerNativeHeartRateSignalLostAlert();
      }
    } else if (signalState === "fresh" &&
      (interruptionAlertedRef.current || ["stale", "unavailable", "disconnected"].includes(previous))) {
      const wasAlerted = interruptionAlertedRef.current;
      interruptionAlertedRef.current = false;
      onDiagnostic?.({ type: "restored", at, lastValidAt });
      if (wasAlerted && alertsEnabled) void triggerNativeHeartRateSignalRestoredAlert();
    } else if (signalState === "fresh" && previous === "awaiting") {
      onDiagnostic?.({ type: "firstSample", at, lastValidAt });
    }
  }, [alertsEnabled, connectionState, isAppBackgrounded, lastValidAt, monitor, onDiagnostic, signalState]);

  const displayValue = signalState === "unavailable" || signalState === "disconnected"
    ? "Unavailable"
    : latestSample?.beatsPerMinute != null
    ? `${Math.round(latestSample.beatsPerMinute)} bpm`
    : connectionState === "connected" ? "Connected"
      : connectionState === "connecting" ? "Connecting…" : "Unavailable";

  return (
    <section aria-live="polite" className="cardio-heart-rate-window">
      <div className="cardio-heart-rate-window__title"><HeartPulse aria-hidden="true" size={17} /><strong>External heart rate</strong></div>
      <div className="cardio-heart-rate-window__reading">
        <strong>{displayValue}</strong>
        <span>{monitor?.name || "External heart-rate monitor"}</span>
        {latestSample?.sampledAt && <small>Live reading {formatHeartRateTimestamp(latestSample.sampledAt)}</small>}
        {signalState === "stale" && <small style={{ color: "#9a6700" }}>Reading is stale</small>}
        {signalState === "awaiting" && <small>Waiting for a live reading…</small>}
        {samples.length > 0 && <small>{samples.length} {samples.length === 1 ? "reading" : "readings"} captured for this activity</small>}
        <label style={{ fontSize: "12px" }}>
          <input checked={alertsEnabled} onChange={(event) => {
            const enabled = event.target.checked;
            setAlertsEnabled(enabled);
            setExternalHeartRateAlertsEnabled(enabled);
          }} type="checkbox" /> External HR signal alerts
        </label>
        {monitor && <button className="app-secondary-action" disabled={connectionState === "connecting"} onClick={() => void connectSavedMonitor()} type="button"><RefreshCw size={15} /> Reconnect monitor</button>}
      </div>
      {message && connectionState !== "connected" && <p className="cardio-heart-rate-window__status">{message}</p>}
      <OutdoorHeartRateTimeline now={now} samples={samples} startedAt={startedAt} />
    </section>
  );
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

function OutdoorMap({ fitRoute = false, followsUser = false, interactive = true, routePoints = [] }) {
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
      void showOutdoorMap({ followsUser, interactive, ...frame }).catch(() => {});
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
  }, [fitRoute, followsUser, interactive]);

  useEffect(() => {
    if (!canUseNativeOutdoorWorkout()) return;
    void setOutdoorMapRoute({ fitRoute, routePoints: normalizedRoutePoints }).catch(() => {});
  }, [fitRoute, normalizedRoutePoints]);

  if (!canUseNativeOutdoorWorkout()) return <OutdoorRouteTrace routePoints={routePoints} />;
  return <div aria-label="Outdoor map" className="outdoor-map" ref={mapRef} role="img" />;
}

function OutdoorSplitList({ label, splits }) {
  if (!Array.isArray(splits) || splits.length === 0) return null;

  return (
    <section className="outdoor-splits">
      <strong>{label}</strong>
      <div>
        {splits.map((split) => (
          <span className={split.isPartial ? "is-partial" : ""} key={`${split.distanceMiles}-${split.splitNumber}`}>
            <em>{split.isPartial ? `Partial · ${split.distanceMiles.toFixed(2)} mi` : split.splitNumber}</em>
            {formatPace(split.paceSecondsPerMile)}
          </span>
        ))}
      </div>
    </section>
  );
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
  const splits = workout?.results?.splits || [];
  const selectedSplitDistanceMiles = workout?.results?.splitDistanceMiles ||
    workout?.outdoor?.splitDistanceMiles || splits[0]?.targetDistanceMiles || splits[0]?.distanceMiles;
  const mileSplits = workout?.results?.mileSplits || (
    selectedSplitDistanceMiles === 1 ? splits : []
  );
  if (routePoints.length === 0 && samples.length === 0) return null;
  return (
    <div className="outdoor-workout-analysis">
      <div>
        <strong>GPS route</strong>
        <OutdoorMap fitRoute interactive={false} routePoints={routePoints} />
      </div>
      <OutdoorSplitList
        label={selectedSplitDistanceMiles === 0.5 ? "Half-mile splits" : "Mile splits"}
        splits={splits}
      />
      {selectedSplitDistanceMiles === 0.5 && (
        <OutdoorSplitList label="Mile splits" splits={mileSplits} />
      )}
      <OutdoorMetricsTimeline heartRateSamples={heartRateSamples} samples={samples} startedAt={workout?.startedAt} />
    </div>
  );
}

export default function OutdoorWorkoutFlow({ bodyWeightEntries = [], onCancel, onComplete }) {
  const [activityType, setActivityType] = useState("walk");
  const [splitDistanceMiles, setSplitDistanceMiles] = useState(1);
  const [state, setState] = useState({ active: false, gpsReadiness: null, pauseIntervals: [], routePoints: [] });
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [finishConfirmation, setFinishConfirmation] = useState(null);
  const [externalHeartRateSamples, setExternalHeartRateSamples] = useState([]);
  const [isAppBackgrounded, setIsAppBackgrounded] = useState(false);
  const [heartRateReconciliationToken, setHeartRateReconciliationToken] = useState(0);
  const watchStartedRef = useRef(false);
  const externalHeartRateSamplesRef = useRef([]);
  const isRecordingExternalHeartRateRef = useRef(false);
  const lastExternalHeartRateSequenceRef = useRef(null);
  const externalHeartRateCaptureStartedRef = useRef(false);
  const externalHeartRateDiagnosticsRef = useRef(createExternalHeartRateDiagnostics(null));
  const externalHeartRateMonitorRef = useRef(null);
  const isActive = Boolean(state.active);
  const isPaused = Boolean(state.paused);
  const startedAt = state.startedAt;
  const summary = useMemo(() => summarizeOutdoorWorkout({
    endAt: new Date(now).toISOString(),
    pauseIntervals: state.pauseIntervals || [],
    routePoints: state.routePoints || [],
    splitDistanceMiles,
    startedAt,
  }), [now, splitDistanceMiles, startedAt, state.pauseIntervals, state.routePoints]);
  const gpsReadiness = state.gpsReadiness;
  const gpsFixAgeSeconds = Number.isFinite(Date.parse(gpsReadiness?.sampledAt || ""))
    ? Math.max(0, (now - Date.parse(gpsReadiness.sampledAt)) / 1000)
    : null;
  const gpsReady = Boolean(
    gpsReadiness?.ready &&
    gpsFixAgeSeconds != null &&
    gpsFixAgeSeconds <= 15
  );

  useEffect(() => {
    isRecordingExternalHeartRateRef.current = isActive && !isPaused;
  }, [isActive, isPaused]);

  const replaceExternalHeartRateSamples = useCallback((samples, endAt = null) => {
    const normalized = mergeExternalHeartRateSamples([], samples, { endAt, startedAt });
    externalHeartRateSamplesRef.current = normalized;
    lastExternalHeartRateSequenceRef.current = normalized.reduce(
      (highest, sample) => Math.max(highest, Number(sample.nativeSequence) || 0),
      0
    ) || null;
    setExternalHeartRateSamples(normalized);
    return normalized;
  }, [startedAt]);

  const recordExternalHeartRateSample = useCallback((sample) => {
    const diagnostics = externalHeartRateDiagnosticsRef.current;
    diagnostics.javascript.receivedSamples += 1;
    if (!isRecordingExternalHeartRateRef.current) {
      diagnostics.javascript.rejectedSamples.timerNotRunning += 1;
      return null;
    }
    const nativeSequence = Number(sample?.nativeSequence);
    if (Number.isInteger(nativeSequence) && nativeSequence > 0) {
      const previousSequence = lastExternalHeartRateSequenceRef.current;
      if (Number.isInteger(previousSequence)) {
        if (nativeSequence > previousSequence + 1) {
          diagnostics.javascript.nativeSequenceGaps += nativeSequence - previousSequence - 1;
        } else if (nativeSequence <= previousSequence) {
          diagnostics.javascript.nativeSequenceOutOfOrder += 1;
        }
      }
      if (nativeSequence <= (previousSequence || 0)) return null;
    }
    if (!Number.isFinite(Number(sample?.beatsPerMinute)) || Number(sample.beatsPerMinute) <= 0) {
      diagnostics.javascript.rejectedSamples.invalidBpm += 1;
      return null;
    }
    if (!Number.isFinite(Date.parse(sample?.sampledAt || ""))) {
      diagnostics.javascript.rejectedSamples.invalidTimestamp += 1;
      return null;
    }
    const recordedSamples = replaceExternalHeartRateSamples([
      ...externalHeartRateSamplesRef.current,
      sample,
    ]);
    diagnostics.javascript.acceptedSamples += 1;
    return recordedSamples.at(-1) || null;
  }, [replaceExternalHeartRateSamples]);

  const recordExternalHeartRateDiagnostic = useCallback((event) => {
    const diagnostics = externalHeartRateDiagnosticsRef.current;
    const normalizedEvent = { ...event, at: event?.at || new Date().toISOString() };
    appendExternalHeartRateDiagnosticEvent(diagnostics, normalizedEvent);
    const activeInterruption = diagnostics.signalInterruptions.at(-1);

    if (normalizedEvent.type === "stale") {
      if (!activeInterruption || activeInterruption.endedAt) {
        diagnostics.signalInterruptions.push({
          detectedAt: normalizedEvent.at,
          startedAt: normalizedEvent.lastValidAt || normalizedEvent.at,
        });
      }
    } else if (["unavailable", "disconnected", "formalDisconnect"].includes(normalizedEvent.type)) {
      const interruption = activeInterruption && !activeInterruption.endedAt
        ? activeInterruption
        : {
            detectedAt: normalizedEvent.at,
            startedAt: normalizedEvent.lastValidAt || normalizedEvent.at,
          };
      if (interruption !== activeInterruption) diagnostics.signalInterruptions.push(interruption);
      interruption.alertedAt ??= normalizedEvent.at;
      if (normalizedEvent.type !== "unavailable") interruption.disconnectedAt ??= normalizedEvent.at;
    } else if (normalizedEvent.type === "restored" && activeInterruption && !activeInterruption.endedAt) {
      activeInterruption.restoredAt = normalizedEvent.at;
      activeInterruption.endedAt = normalizedEvent.at;
    }
  }, []);

  const recordExternalHeartRateMonitor = useCallback((monitor) => {
    externalHeartRateMonitorRef.current = monitor;
  }, []);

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
      addOutdoorGpsReadinessListener((gpsReadiness) => {
        setState((current) => ({ ...current, gpsReadiness }));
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
    if (isActive) return undefined;
    const interval = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(interval);
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !canUseNativeExternalHeartRate()) return undefined;
    const handleVisibilityChange = () => {
      const hidden = document.visibilityState === "hidden";
      setIsAppBackgrounded(hidden);
      recordExternalHeartRateDiagnostic({
        type: hidden ? "appBackgrounded" : "appForegrounded",
        at: new Date().toISOString(),
      });
      if (hidden) return;

      void getExternalHeartRateWorkoutCapture()
        .then((capture) => replaceExternalHeartRateSamples(capture.samples))
        .catch(() => {})
        .finally(() => setHeartRateReconciliationToken((token) => token + 1));
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [isActive, recordExternalHeartRateDiagnostic, replaceExternalHeartRateSamples]);

  useEffect(() => {
    if (!isActive || externalHeartRateCaptureStartedRef.current || !canUseNativeExternalHeartRate()) return;
    externalHeartRateCaptureStartedRef.current = true;
    void startExternalHeartRateWorkoutCapture().then((capture) => {
      replaceExternalHeartRateSamples(capture.samples);
    }).catch(() => {
      setStatus("Outdoor recording is active, but native external heart-rate capture could not start.");
    });
  }, [isActive, replaceExternalHeartRateSamples]);

  useEffect(() => {
    if (!isActive || !externalHeartRateCaptureStartedRef.current || !canUseNativeExternalHeartRate()) return;
    void setExternalHeartRateWorkoutCapturePaused(isPaused);
  }, [isActive, isPaused]);

  useEffect(() => {
    if (!isActive || !canUseNativeExternalHeartRate()) return undefined;
    const syncNativeCapture = () => {
      if (document.visibilityState === "hidden") return;
      void getExternalHeartRateWorkoutCapture()
        .then((capture) => replaceExternalHeartRateSamples(capture.samples))
        .catch(() => {});
    };
    window.addEventListener("focus", syncNativeCapture);
    return () => window.removeEventListener("focus", syncNativeCapture);
  }, [isActive, replaceExternalHeartRateSamples]);

  useEffect(() => {
    if (!isActive || !startedAt || watchStartedRef.current || !canUseNativeAppleHealth()) return;
    watchStartedRef.current = true;
    void startWatchWorkout({ activity: activityType === "walk" ? "walkingOutdoor" : "runningOutdoor" })
      .catch(() => setStatus("GPS recording is active. Apple Watch heart rate was not started; you can still record without it."));
  }, [activityType, isActive, startedAt]);

  const start = async () => {
    setStatus("");
    setNow(Date.now());
    externalHeartRateSamplesRef.current = [];
    lastExternalHeartRateSequenceRef.current = null;
    externalHeartRateCaptureStartedRef.current = false;
    externalHeartRateDiagnosticsRef.current = createExternalHeartRateDiagnostics(null);
    externalHeartRateMonitorRef.current = null;
    setIsAppBackgrounded(false);
    setHeartRateReconciliationToken(0);
    setExternalHeartRateSamples([]);
    try {
      if (canUseNativeExternalHeartRate()) {
        try { await resetExternalHeartRateDiagnostics(); } catch {}
      }
      const next = await startOutdoorWorkout({ activityType });
      externalHeartRateDiagnosticsRef.current = createExternalHeartRateDiagnostics(next.startedAt || new Date().toISOString());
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
      let heartRateSamples = externalHeartRateSamplesRef.current;
      if (canUseNativeExternalHeartRate() && externalHeartRateCaptureStartedRef.current) {
        try {
          const capture = await finishExternalHeartRateWorkoutCapture();
          heartRateSamples = replaceExternalHeartRateSamples(capture.samples, completed.endedAt);
        } catch {
          // Keep foreground samples if native capture retrieval is unavailable.
        }
      }
      if (heartRateSamples.length === 0 && canUseNativeAppleHealth() && completed.startedAt && completed.endedAt) {
        try {
          const result = await getHeartRateSamples({ endDate: completed.endedAt, startDate: completed.startedAt });
          heartRateSamples = Array.isArray(result.samples) ? result.samples : [];
        } catch {
          // Heart-rate delivery can lag behind a just-completed Watch workout.
        }
      }
      let nativeDiagnostics = {};
      if (canUseNativeExternalHeartRate()) {
        try { nativeDiagnostics = await getExternalHeartRateDiagnostics(); } catch {}
      }
      externalHeartRateDiagnosticsRef.current.signalInterruptions.forEach((interruption) => {
        if (!interruption.endedAt) interruption.unresolvedAtCompletion = true;
      });
      await onComplete(createOutdoorWorkoutLog({
        activityType: completed.activityType || activityType,
        bodyWeightEntries,
        endAt: completed.endedAt || new Date().toISOString(),
        heartRateSamples,
        heartRateDiagnostics: finishExternalHeartRateDiagnostics(
          externalHeartRateDiagnosticsRef.current,
          { endedAt: completed.endedAt || new Date().toISOString(), native: nativeDiagnostics }
        ),
        heartRateMetadata: createExternalHeartRateSensorMetadata(
          externalHeartRateMonitorRef.current,
          heartRateSamples
        ),
        pauseIntervals: completed.pauseIntervals || [],
        routePoints: completed.routePoints || [],
        splitDistanceMiles,
        startedAt: completed.startedAt || startedAt,
      }));
    } catch (error) {
      setStatus(error?.message || "The outdoor activity could not be saved.");
      setSaving(false);
    }
  };

  const discard = async () => {
    if (!isActive) {
      onCancel();
      return;
    }
    if (discarding || saving) return;
    setDiscarding(true);
    setStatus("");
    try {
      await finishOutdoorWorkout();
      if (canUseNativeExternalHeartRate() && externalHeartRateCaptureStartedRef.current) {
        try {
          await finishExternalHeartRateWorkoutCapture();
        } catch {
          // Discarding the local activity should not be blocked by HR cleanup.
        }
      }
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
    if (isActive) setFinishConfirmation("discard");
    else onCancel();
  };

  const togglePause = async () => {
    try {
      if (isPaused) await resumeOutdoorWorkout();
      else await pauseOutdoorWorkout();
    } catch (error) {
      setStatus(error?.message || "The outdoor activity could not be updated.");
    }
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
          <p className="outdoor-workout-flow__map-note">
            {gpsReady
              ? `GPS ready · ±${Math.round(gpsReadiness.horizontalAccuracyMeters)} m. You may start while stationary; verified movement begins the route.`
              : "Acquiring a recent, precise GPS location. You may still start now; readiness does not guarantee that every first or final step is recorded."}
          </p>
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
          <div className="outdoor-workout-flow__split-picker">
            <span>Split distance</span>
            <div>
              {[0.5, 1].map((distance) => (
                <button className={splitDistanceMiles === distance ? "is-selected" : ""} key={distance} onClick={() => setSplitDistanceMiles(distance)} type="button">
                  {distance === 0.5 ? "½ mile" : "1 mile"}
                </button>
              ))}
            </div>
          </div>
          <button className="outdoor-workout-flow__start-button" onClick={start} type="button"><Play size={20} /> Start {activityType}</button>
          {canUseNativeExternalHeartRate() && <ExternalHeartRateConnectionCard />}
        </div>
      ) : (
        <>
          <div className="outdoor-workout-flow__metrics">
            <span>Distance<strong>{summary.distanceMeters ? `${metersToMiles(summary.distanceMeters)} mi` : "—"}</strong></span>
            <span>Average speed<strong>{summary.averageSpeedMetersPerSecond ? `${metersPerSecondToMph(summary.averageSpeedMetersPerSecond)} mph` : "—"}</strong></span>
            <span>Average pace<strong>{formatPace(summary.averagePaceSecondsPerMile)}</strong></span>
            <span><Timer size={15} /> Elapsed<strong>{formatDuration((now - Date.parse(startedAt || now)) / 1000)}</strong></span>
          </div>
          <OutdoorMap followsUser routePoints={state.routePoints} />
          <p className="outdoor-workout-flow__map-note">
            {(state.routePoints || []).length > 1
              ? "Your verified route is shown in green."
              : "Your location is shown on the map. Start walking to draw the route."}
          </p>
          {canUseNativeExternalHeartRate() && (
            <OutdoorExternalHeartRateCard
              isAppBackgrounded={isAppBackgrounded}
              isPaused={isPaused}
              now={now}
              onDiagnostic={recordExternalHeartRateDiagnostic}
              onMonitor={recordExternalHeartRateMonitor}
              onSample={recordExternalHeartRateSample}
              reconciliationToken={heartRateReconciliationToken}
              samples={externalHeartRateSamples}
              startedAt={startedAt}
            />
          )}
          <OutdoorSpotifyControls />
          <div className="outdoor-workout-flow__controls">
            <button onClick={() => void togglePause()} type="button">
              {isPaused ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}
            </button>
            <button className="outdoor-workout-flow__discard" disabled={saving || discarding} onClick={() => setFinishConfirmation("discard")} type="button"><Trash2 size={18} /> {discarding ? "Discarding…" : "Finish & discard"}</button>
            <button className="outdoor-workout-flow__finish" disabled={saving || discarding} onClick={() => setFinishConfirmation("save")} type="button"><Square size={18} /> {saving ? "Saving…" : "Finish & save"}</button>
          </div>
          <OutdoorMetricsTimeline samples={summary.samples || []} startedAt={startedAt} />
        </>
      )}
      {status && <p aria-live="polite" className="outdoor-workout-flow__status">{status}</p>}
      {finishConfirmation && (
        <div
          aria-label={finishConfirmation === "save" ? "Confirm outdoor activity completion" : "Confirm outdoor activity discard"}
          aria-modal="true"
          onClick={() => setFinishConfirmation(null)}
          role="dialog"
          style={{ alignItems: "center", background: "rgba(0,0,0,.45)", display: "flex", inset: 0, justifyContent: "center", padding: "16px", position: "fixed", zIndex: 9999 }}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            style={{ background: finishConfirmation === "save" ? "var(--success-bg)" : "var(--surface-raised)", border: `2px solid ${finishConfirmation === "save" ? "#5aa469" : "var(--danger-text)"}`, borderRadius: "12px", boxShadow: "0 0 20px rgba(0,0,0,.35)", color: finishConfirmation === "save" ? "var(--success-text)" : "var(--text)", maxWidth: "320px", padding: "20px", width: "100%" }}
          >
            <div style={{ alignItems: "center", display: "grid", gap: "10px", justifyItems: "center", marginBottom: "18px", textAlign: "center" }}>
              {finishConfirmation === "save" ? <Check size={30} /> : <Trash2 color="var(--danger-text)" size={30} />}
              <strong>{finishConfirmation === "save" ? "Finish & save activity?" : "Finish & discard activity?"}</strong>
              <span style={{ color: finishConfirmation === "save" ? "inherit" : "var(--text-muted)", fontSize: "13px", lineHeight: 1.4 }}>
                {finishConfirmation === "save"
                  ? "The GPS route, activity metrics, and available heart-rate data will be added to your cardio history."
                  : "This outdoor activity will not be added to your cardio history."}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button onClick={() => setFinishConfirmation(null)} type="button"><X size={18} /> Cancel</button>
              <button
                className={finishConfirmation === "save" ? "app-primary-action" : "outdoor-workout-flow__discard"}
                onClick={() => {
                  const action = finishConfirmation;
                  setFinishConfirmation(null);
                  if (action === "save") void finish();
                  else void discard();
                }}
                type="button"
              >
                {finishConfirmation === "save" ? <Check size={18} /> : <Trash2 size={18} />}
                {finishConfirmation === "save" ? "Finish & save" : "Finish & discard"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
