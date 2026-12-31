import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ArrowLeft, Check, ChevronLeft, Download, HeartPulse, Pause, Pencil, Play, RefreshCw, RotateCcw, Save, SkipBack, SkipForward, SlidersHorizontal, Timer, Trash2, X } from "lucide-react";
import coolDownPhaseIcon from "../assets/cardio-phase-icons/CoolDown.png";
import recoveryPhaseIcon from "../assets/cardio-phase-icons/Recovery.png";
import restPhaseIcon from "../assets/cardio-phase-icons/Rest.png";
import warmUpPhaseIcon from "../assets/cardio-phase-icons/WarmUp.png";
import workingPhaseIcon from "../assets/cardio-phase-icons/Working.png";
import { AppPageHeader, AppSectionCard, AppSectionHeading } from "./ui/AppSurface";
import {
  canUseNativeAppleHealth,
  getHeartRateAuthorizationStatus,
  getLatestHeartRate,
  getHeartRateSamples,
  requestHeartRateAuthorization,
  startWatchWorkout,
  stopWatchWorkout,
} from "../native/appleHealth";
import {
  CARDIO_PHASE_DEFAULT_COLORS,
  CARDIO_WORKOUT_FORMATS,
  calculateCardioWorkoutDuration,
  createCardioCompletionDefaults,
  createCardioWorkoutExport,
  createCardioExerciseSnapshot,
  createCardioWorkoutLog,
  estimateCardioCalories,
  getActualCardioMovingDurationSeconds,
  getCardioExercises,
  getCardioWorkoutExportFilename,
  getCardioIntervalTimerState,
  getCardioWorkoutStageSchedule,
  getNextMeaningfulCardioAdjustment,
  getCardioWorkoutPhases,
  getCardioWorkoutFormatLabel,
  getCardioWorkoutSummary,
  getDefaultCardioWorkoutName,
  getLatestBodyWeightMeasurement,
  formatCardioDuration,
  metersToFeet,
  metersPerSecondToMph,
  metersToMiles,
  normalizeCardioResults,
  normalizeCardioPrescription,
  secondsToMinutes,
} from "../utils/cardioWorkouts";
import { exportJsonFile } from "../native/jsonFileExport";
import {
  triggerNativeIntervalBoundaryAlert,
  triggerNativeHeartRateSignalLostAlert,
  triggerNativeHeartRateSignalRestoredAlert,
  triggerNativeStageBoundaryAlert,
  triggerNativeWorkoutCompletionAlert,
  triggerNativeWarningHaptic,
} from "../native/pickerHaptics";
import {
  createExternalHeartRateDiagnostics,
  appendExternalHeartRateDiagnosticEvent,
  finishExternalHeartRateDiagnostics,
  getExternalHeartRateAlertsEnabled,
  getHeartRateSignalState,
  offsetHeartRateFreshnessTimestamp,
  setExternalHeartRateAlertsEnabled,
} from "../utils/externalHeartRateDiagnostics";
import {
  canUseNativeWorkoutIdleTimer,
  setNativeWorkoutAutoLockEnabled,
} from "../native/workoutIdleTimer";
import {
  addExternalHeartRateConnectionListener,
  addExternalHeartRateDiagnosticListener,
  addExternalHeartRateListener,
  canUseNativeExternalHeartRate,
  connectExternalHeartRateMonitor,
  connectSavedExternalHeartRateMonitor,
  disconnectExternalHeartRateMonitor,
  getSavedExternalHeartRateMonitor,
  getExternalHeartRateDiagnostics,
  resetExternalHeartRateDiagnostics,
  runExternalHeartRateDebugSimulation,
  scanForExternalHeartRateMonitors,
} from "../native/externalHeartRate";
import {
  addSpotifyPlaybackListener,
  canUseNativeSpotifyPlayback,
  connectSpotifyPlayback,
  getSpotifyPlaybackState,
  openSpotifyApp,
  skipSpotifyNext,
  skipSpotifyPrevious,
  toggleSpotifyPlayback,
} from "../native/spotifyPlayback";
import { OutdoorWorkoutAnalysis } from "./OutdoorWorkoutFlow";

function Field({ children, label }) {
  return (
    <label style={{ display: "grid", gap: "5px" }}>
      <span style={{ color: "var(--text-muted)", fontSize: "13px" }}>
        {label}
      </span>
      {children}
    </label>
  );
}

function CompactField({ children, label }) {
  return (
    <label className="cardio-compact-field">
      <span>{label}</span>
      <span className="cardio-compact-field__entry">{children}</span>
    </label>
  );
}

function NumericField({ label, max, min = "0", onChange, step = "any", value }) {
  return (
    <Field label={label}>
      <input
        inputMode="decimal"
        max={max}
        min={min}
        onChange={(event) => onChange(event.target.value)}
        step={step}
        type="number"
        value={value}
      />
    </Field>
  );
}

function formatWorkoutTimer(seconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainder = totalSeconds % 60;
  const paddedMinutes = String(minutes).padStart(2, "0");
  const paddedSeconds = String(remainder).padStart(2, "0");

  return hours > 0
    ? `${hours}:${paddedMinutes}:${paddedSeconds}`
    : `${paddedMinutes}:${paddedSeconds}`;
}

function formatPacePerMile(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return null;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} /mi`;
}

function formatCurrentCardioActivity(phase, targetMode) {
  if (!phase) return "Intervals complete";

  const target = phase.target || {};
  if (targetMode === "treadmill") {
    const settings = [];
    const speed = Number(target.speedMetersPerSecond);
    const incline = Number(target.gradePercent);

    if (Number.isFinite(speed) && speed > 0) {
      settings.push(`${(speed / 0.44704).toFixed(1)} mph`);
    }
    if (Number.isFinite(incline)) {
      settings.push(`${Number.isInteger(incline) ? incline.toFixed(0) : incline.toFixed(1)}% incline`);
    }
    if (settings.length > 0) return settings.join(" · ");
  }

  const settings = [
    target.resistance != null && Number.isFinite(Number(target.resistance)) ? `Resistance ${target.resistance}` : null,
    target.powerWatts != null && Number.isFinite(Number(target.powerWatts)) ? `${target.powerWatts} W` : null,
    target.cadenceRpm != null && Number.isFinite(Number(target.cadenceRpm)) ? `${target.cadenceRpm} RPM` : null,
  ].filter(Boolean);
  return settings.length > 0 ? settings.join(" · ") : phase.label;
}

function getCardioPhaseIconSource(kind) {
  return {
    cooldown: coolDownPhaseIcon,
    recovery: recoveryPhaseIcon,
    rest: restPhaseIcon,
    warmup: warmUpPhaseIcon,
    work: workingPhaseIcon,
  }[kind] || workingPhaseIcon;
}

function CardioPhaseArtwork({ kind }) {
  return (
    <span
      aria-hidden="true"
      className="cardio-phase-ribbon__asset-icon"
      style={{ "--phase-icon": `url(${getCardioPhaseIconSource(kind)})` }}
    />
  );
}

function getCardioPhaseRibbonItems(phases, isHiit) {
  const items = [];
  let phaseIndex = 0;

  while (phaseIndex < phases.length) {
    const phase = phases[phaseIndex];

    if (isHiit && (phase.kind === "work" || phase.kind === "recovery")) {
      const intervalPhases = [];

      while (
        phaseIndex < phases.length &&
        (phases[phaseIndex].kind === "work" || phases[phaseIndex].kind === "recovery")
      ) {
        intervalPhases.push({ ...phases[phaseIndex], phaseIndex });
        phaseIndex += 1;
      }

      items.push({
        kind: "intervals",
        phases: intervalPhases,
        roundCount: Math.max(...intervalPhases.map((item) => item.index || 1)),
      });
      continue;
    }

    items.push({ kind: "phase", phase: { ...phase, phaseIndex } });
    phaseIndex += 1;
  }

  return items;
}

function CardioPhaseRibbon({ completed, phaseIndex, phases, timerStatus, workoutFormat }) {
  const items = getCardioPhaseRibbonItems(
    phases,
    workoutFormat === CARDIO_WORKOUT_FORMATS.hiit
  );

  if (items.length === 0) return null;

  return (
    <div aria-label="Workout phases" className="cardio-phase-ribbon" role="list">
      {items.map((item) => {
        const itemPhases = item.kind === "intervals" ? item.phases : [item.phase];
        const itemPhaseIndexes = itemPhases.map((phase) => phase.phaseIndex);
        const isComplete = completed || itemPhaseIndexes.every((index) => index < phaseIndex);
        const isCurrent = !completed && itemPhaseIndexes.includes(phaseIndex);
        const isActive = isCurrent && timerStatus !== "stopped";

        if (item.kind === "intervals") {
          const activePhase = itemPhases.find((phase) => phase.phaseIndex === phaseIndex);
          const workPhase = itemPhases.find((phase) => phase.kind === "work");
          const recoveryPhase = itemPhases.find((phase) => phase.kind === "recovery");

          return (
            <div
              aria-current={isCurrent ? "step" : undefined}
              aria-label={`HIIT intervals${isComplete ? ", complete" : isCurrent ? `, round ${activePhase?.index || 1} of ${item.roundCount}, ${activePhase?.label || "active"}` : `, ${item.roundCount} rounds`}`}
              className="cardio-phase-ribbon__item cardio-phase-ribbon__item--intervals"
              data-active={isActive ? "true" : "false"}
              data-complete={isComplete ? "true" : "false"}
              key="intervals"
              role="listitem"
              style={{ "--phase-color": workPhase?.color || recoveryPhase?.color }}
              title={`HIIT intervals · ${item.roundCount} rounds`}
            >
              <span className="cardio-phase-ribbon__interval-icons" aria-hidden="true">
                {workPhase && (
                  <span
                    className="cardio-phase-ribbon__icon"
                    data-current={isCurrent && activePhase?.kind === "work" ? "true" : "false"}
                    style={{ "--phase-color": workPhase.color }}
                  >
                    {isComplete ? <Check size={16} strokeWidth={3} /> : <CardioPhaseArtwork kind="work" />}
                  </span>
                )}
                {recoveryPhase && (
                  <span
                    className="cardio-phase-ribbon__icon"
                    data-current={isCurrent && activePhase?.kind === "recovery" ? "true" : "false"}
                    style={{ "--phase-color": recoveryPhase.color }}
                  >
                    {isComplete ? <Check size={16} strokeWidth={3} /> : <CardioPhaseArtwork kind="recovery" />}
                  </span>
                )}
              </span>
              <span className="cardio-phase-ribbon__label">Intervals</span>
              <span className="cardio-phase-ribbon__detail">
                {isCurrent ? `${activePhase?.index || 1} / ${item.roundCount}` : `${item.roundCount} rounds`}
              </span>
            </div>
          );
        }

        const phase = item.phase;
        return (
          <div
            aria-current={isCurrent ? "step" : undefined}
            aria-label={`${phase.label}${isComplete ? ", complete" : isCurrent ? ", current phase" : ""}`}
            className="cardio-phase-ribbon__item"
            data-active={isActive ? "true" : "false"}
            data-complete={isComplete ? "true" : "false"}
            key={`${phase.kind}-${phase.phaseIndex}`}
            role="listitem"
            style={{ "--phase-color": phase.color }}
            title={phase.label}
          >
            <span className="cardio-phase-ribbon__icon" aria-hidden="true">
              {isComplete ? <Check size={17} strokeWidth={3} /> : <CardioPhaseArtwork kind={phase.kind} />}
            </span>
            <span className="cardio-phase-ribbon__label">{phase.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function SpotifyIcon({ size = 21 }) {
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 24 24" width={size}>
      <path
        d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0Zm5.505 17.302a.747.747 0 0 1-1.028.249c-2.817-1.722-6.365-2.111-10.541-1.157a.748.748 0 1 1-.333-1.458c4.57-1.045 8.492-.595 11.653 1.337a.747.747 0 0 1 .249 1.029Zm1.469-3.268a.936.936 0 0 1-1.287.308c-3.225-1.982-8.137-2.557-11.953-1.399a.936.936 0 1 1-.543-1.79c4.363-1.324 9.776-.682 13.475 1.591.44.271.578.848.308 1.29Zm.126-3.404C15.233 8.333 8.85 8.121 5.159 9.242a1.123 1.123 0 1 1-.652-2.149c4.239-1.287 11.289-1.038 15.738 1.602a1.123 1.123 0 0 1-1.145 1.935Z"
        fill="currentColor"
      />
    </svg>
  );
}

function SpotifyArtwork({ imageDataURL, size = 32 }) {
  if (!imageDataURL) return <SpotifyIcon size={size} />;

  return (
    <img
      alt="Spotify playlist cover"
      src={imageDataURL}
      style={{
        borderRadius: "4px",
        display: "block",
        height: `${size}px`,
        objectFit: "contain",
        width: `${size}px`,
      }}
    />
  );
}

function formatSpotifyPlaybackTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(milliseconds) / 1000) || 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function CardioSpotifyTrackProgress({ compact = false, spotifyState }) {
  const [now, setNow] = useState(() => Date.now());
  const duration = Number(spotifyState?.trackDurationMs);
  const position = Number(spotifyState?.playbackPositionMs);
  const isPlaying = spotifyState?.connected && spotifyState?.isPaused === false;
  const receivedAt = Number(spotifyState?.playbackStateReceivedAtMs) || now;
  const elapsed = Number.isFinite(duration) && duration > 0 && Number.isFinite(position)
    ? Math.min(duration, Math.max(0, position + (isPlaying ? Math.max(0, now - receivedAt) : 0)))
    : null;

  useEffect(() => {
    if (!isPlaying || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) {
      return undefined;
    }

    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [duration, isPlaying, position, spotifyState?.playbackPositionMs]);

  if (elapsed == null) return null;

  const label = `${formatSpotifyPlaybackTime(elapsed)} of ${formatSpotifyPlaybackTime(duration)}`;
  return (
    <div
      aria-label={`Spotify track progress: ${label}`}
      aria-valuemax={Math.round(duration)}
      aria-valuemin={0}
      aria-valuenow={Math.round(elapsed)}
      role="progressbar"
      style={{
        alignItems: "center",
        display: "flex",
        gap: compact ? 0 : "7px",
        minWidth: 0,
        width: "100%",
      }}
    >
      {!compact && (
        <span style={{ color: "var(--text-muted)", fontSize: "10px", fontVariantNumeric: "tabular-nums" }}>
          {formatSpotifyPlaybackTime(elapsed)}
        </span>
      )}
      <span
        aria-hidden="true"
        style={{
          background: "color-mix(in srgb, #1db954 22%, var(--surface-muted))",
          borderRadius: "999px",
          display: "block",
          height: compact ? "2px" : "4px",
          minWidth: 0,
          overflow: "hidden",
          width: "100%",
        }}
      >
        <span
          style={{
            background: "#1db954",
            borderRadius: "inherit",
            display: "block",
            height: "100%",
            transition: "width 900ms linear",
            width: `${Math.min(100, (elapsed / duration) * 100)}%`,
          }}
        />
      </span>
      {!compact && (
        <span style={{ color: "var(--text-muted)", fontSize: "10px", fontVariantNumeric: "tabular-nums" }}>
          {formatSpotifyPlaybackTime(duration)}
        </span>
      )}
    </div>
  );
}

function CardioSpotifyExpandedControls({ busy, onPlayback, onSkip, spotifyState }) {
  return (
    <div
      aria-label="Spotify playback controls"
      style={{
        alignItems: "center",
        background: "var(--surface-raised)",
        border: "1px solid var(--border)",
        borderRadius: "10px",
        display: "grid",
        gap: "8px",
        marginTop: "8px",
        padding: "8px 10px",
      }}
    >
      <div style={{ alignItems: "center", display: "grid", gap: "8px", gridTemplateColumns: "44px minmax(0, 1fr) auto", minWidth: 0 }}>
        <button
          aria-label="Open Spotify"
          onClick={() => void openSpotifyApp()}
          style={{ alignItems: "center", background: "transparent", border: 0, display: "inline-flex", justifyContent: "center", minHeight: "44px", minWidth: "44px", padding: "6px" }}
          type="button"
        >
          <SpotifyArtwork imageDataURL={spotifyState.playlistImageDataURL} />
        </button>
        <div style={{ display: "grid", gap: 0, lineHeight: 1.15, minWidth: 0 }}>
          <div style={{ fontSize: "13px", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {spotifyState.trackName || (spotifyState.connected ? "Spotify connected" : spotifyState.error ? "Reconnect Spotify" : spotifyState.authorized ? "Connecting to Spotify…" : "Connect Spotify")}
          </div>
          <div style={{ color: spotifyState.error ? "var(--danger, #b42318)" : "var(--text-muted)", fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {spotifyState.error || spotifyState.artistName || "Control playback without leaving your workout"}
          </div>
        </div>
        <div style={{ alignItems: "center", display: "flex", flexShrink: 0, gap: "2px" }}>
          <button aria-label="Previous Spotify track" disabled={busy || !spotifyState.connected || !spotifyState.canSkipPrevious} onClick={() => void onSkip("previous")} style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }} title="Previous" type="button"><SkipBack size={18} /></button>
          <button aria-label={spotifyState.connected ? spotifyState.isPaused ? "Resume Spotify" : "Pause Spotify" : "Connect Spotify"} disabled={busy} onClick={() => void onPlayback()} style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }} title={spotifyState.connected ? "Play or pause" : "Connect Spotify"} type="button">
            {spotifyState.connected && spotifyState.isPaused === false ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button aria-label="Next Spotify track" disabled={busy || !spotifyState.connected || !spotifyState.canSkipNext} onClick={() => void onSkip("next")} style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }} title="Next" type="button"><SkipForward size={18} /></button>
        </div>
      </div>
      <CardioSpotifyTrackProgress spotifyState={spotifyState} />
    </div>
  );
}

function CardioPhaseActivityDescription({ children }) {
  const descriptionRef = useRef(null);

  useEffect(() => {
    const description = descriptionRef.current;
    if (!description) return undefined;

    const fitDescription = () => {
      const maximumFontSize = 18;
      const minimumFontSize = 13;
      let fontSize = maximumFontSize;

      description.style.fontSize = `${fontSize}px`;
      while (fontSize > minimumFontSize && description.scrollWidth > description.clientWidth) {
        fontSize -= 1;
        description.style.fontSize = `${fontSize}px`;
      }
    };

    fitDescription();
    if (typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(fitDescription);
    observer.observe(description);
    return () => observer.disconnect();
  }, [children]);

  return (
    <strong className="cardio-workout-timer__activity-value" ref={descriptionRef}>
      {children}
    </strong>
  );
}

function formatHeartRateTimestamp(value, includeDate = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;

  return includeDate ? date.toLocaleString() : date.toLocaleTimeString();
}

function formatHeartRateSummary(heartRate) {
  const average = Number(heartRate?.averageBeatsPerMinute);
  const minimum = Number(heartRate?.minimumBeatsPerMinute);
  const maximum = Number(heartRate?.maximumBeatsPerMinute);

  if (!Number.isFinite(average)) return null;

  const range = Number.isFinite(minimum) && Number.isFinite(maximum)
    ? ` · ${Math.round(minimum)}–${Math.round(maximum)} bpm`
    : "";
  return `${Math.round(average)} bpm avg${range}`;
}

function formatCoolDownHeartRateSummary(heartRate) {
  const average = Number(heartRate?.averageBeatsPerMinute);
  if (!Number.isFinite(average)) return null;

  const first = Number(heartRate?.samples?.[0]?.beatsPerMinute);
  const last = Number(heartRate?.samples?.at(-1)?.beatsPerMinute);
  const change = Number(heartRate?.heartRateChangeBeatsPerMinute);
  const duration = Number(heartRate?.durationSeconds);
  const parts = [`${Math.round(average)} bpm avg`];

  if (Number.isFinite(first) && Number.isFinite(last)) {
    parts.push(`${Math.round(first)} → ${Math.round(last)} bpm`);
  } else if (Number.isFinite(change)) {
    parts.push(`${change > 0 ? "+" : ""}${Math.round(change)} bpm`);
  }
  if (Number.isFinite(duration)) parts.push(formatWorkoutTimer(duration));

  return parts.join(" · ");
}

const EXTERNAL_HEART_RATE_CONNECT_TIMEOUT_MS = 7000;

async function waitForExternalHeartRateConnection(connectionPromise) {
  let timeoutId;
  try {
    return await Promise.race([
      connectionPromise,
      new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error("The saved monitor did not respond in time."));
        }, EXTERNAL_HEART_RATE_CONNECT_TIMEOUT_MS);
      }),
    ]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function findSavedHeartRateMonitor(devices, savedMonitor) {
  const savedName = String(savedMonitor?.name || "").trim().toLocaleLowerCase();
  return devices.find((device) => device.deviceId === savedMonitor?.deviceId) ||
    devices.find((device) => (
      savedName && String(device?.name || "").trim().toLocaleLowerCase() === savedName
    ));
}

function AppleHealthHeartRateExperiment() {
  const [status, setStatus] = useState({ checked: false });
  const [isRequesting, setIsRequesting] = useState(false);
  const [latestHeartRate, setLatestHeartRate] = useState({ status: "idle" });

  const refreshStatus = async () => {
    setStatus({ checking: true });
    try {
      setStatus({
        checked: true,
        checking: false,
        ...(await getHeartRateAuthorizationStatus()),
      });
    } catch (error) {
      setStatus({
        checked: true,
        checking: false,
        error: error?.message || "Unable to contact Apple Health.",
      });
    }
  };

  const requestAccess = async () => {
    setIsRequesting(true);
    try {
      await requestHeartRateAuthorization();
      await refreshStatus();
    } catch (error) {
      setStatus({
        checking: false,
        error: error?.message || "Apple Health access could not be requested.",
      });
    } finally {
      setIsRequesting(false);
    }
  };

  const readLatestHeartRate = async () => {
    setLatestHeartRate({ status: "loading" });
    try {
      const result = await getLatestHeartRate();
      setLatestHeartRate(
        result.hasSample
          ? { status: "available", ...result }
          : { status: "empty" }
      );
    } catch (error) {
      setLatestHeartRate({
        status: "error",
        error: error?.message || "Unable to read heart rate from Apple Health.",
      });
    }
  };

  const detail = !status.checked
    ? "Check that Apple Health is available before requesting heart-rate access."
    : status.checking
    ? "Checking Apple Health availability…"
    : status.error
      ? status.error
      : !status.available
        ? "Apple Health is unavailable on this iPhone."
        : status.requestStatus === "shouldRequest"
          ? "Heart-rate access has not been requested yet."
          : "Apple Health has already handled this request. It will not show the permission screen again; verify the Heart Rate setting in Health > profile > Apps and Services > Workout.";

  return (
    <AppSectionCard className="cardio-apple-health-experiment">
      <AppSectionHeading
        eyebrow="Apple Health setup"
        subtitle="Allow read access once before using heart-rate data with a cardio timer. The app never writes to Apple Health."
        title="Apple Watch heart rate"
      />
      <p className="cardio-apple-health-experiment__status">{detail}</p>
      {(!status.checked || status.error || !status.available) && (
        <button
          className="app-secondary-action"
          disabled={status.checking}
          onClick={refreshStatus}
          type="button"
        >
          {status.checking ? "Checking Apple Health…" : "Check Apple Health availability"}
        </button>
      )}
      {status.checked &&
        status.available &&
        !status.error &&
        status.requestStatus === "shouldRequest" && (
        <button
          className="app-secondary-action"
          disabled={isRequesting}
          onClick={requestAccess}
          type="button"
        >
          {isRequesting ? "Requesting access…" : "Allow heart-rate access"}
        </button>
      )}
      {status.checked &&
        status.available &&
        !status.error &&
        status.requestStatus !== "shouldRequest" && (
        <>
          <button
            className="app-secondary-action"
            disabled={latestHeartRate.status === "loading"}
            onClick={readLatestHeartRate}
            type="button"
          >
            {latestHeartRate.status === "loading"
              ? "Reading latest heart rate…"
              : "Read latest heart rate"}
          </button>
          {latestHeartRate.status === "available" && (
            <p className="cardio-apple-health-experiment__status">
              Latest reading: {Math.round(latestHeartRate.beatsPerMinute)} bpm
              {latestHeartRate.sampledAt
                ? ` · ${new Date(latestHeartRate.sampledAt).toLocaleString()}`
                : ""}
            </p>
          )}
          {latestHeartRate.status === "empty" && (
            <p className="cardio-apple-health-experiment__status">
              No heart-rate samples are currently available in Apple Health.
            </p>
          )}
          {latestHeartRate.status === "error" && (
            <p className="cardio-apple-health-experiment__status">
              {latestHeartRate.error}
            </p>
          )}
      </>
      )}
    </AppSectionCard>
  );
}

function ExternalHeartRateExperiment() {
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
        if (!cancelled) {
          setLatestSample(sample);
          setStatus("connected");
        }
      }),
      addExternalHeartRateConnectionListener((state) => {
        if (cancelled) return;

        if (!state.connected) {
          setConnectedDevice(null);
          setStatus("idle");
          if (state.message) setMessage(state.message);
        }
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
      setMessage(
        foundDevices.length
          ? "Choose the COROS monitor to connect it for this test."
          : "No Bluetooth heart-rate monitor was found. Wear the COROS HR31 so its green lights are active, then scan again."
      );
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
      setStatus("connected");
      setMessage("Connected. Waiting for a live heart-rate reading…");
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
        eyebrow="Step 1: connection test"
        subtitle="This is an isolated Bluetooth test. It does not start or stop a Watch workout, record samples, or change the existing Apple Health workflow."
        title="External heart-rate monitor"
      />
      <p className="cardio-apple-health-experiment__status">
        Wear the COROS HR31, then scan and connect. A live BPM value here proves the phone can receive its Bluetooth heart-rate stream.
      </p>

      <button
        className="app-secondary-action"
        disabled={status === "scanning" || status === "connecting"}
        onClick={scan}
        type="button"
      >
        <RefreshCw size={16} />
        {status === "scanning" ? "Scanning for HR monitors…" : "Scan for heart-rate monitors"}
      </button>

      {devices.length > 0 && !connectedDevice && (
        <div style={{ display: "grid", gap: "8px" }}>
          {devices.map((device) => (
            <button
              className="app-secondary-action"
              disabled={status === "connecting"}
              key={device.deviceId}
              onClick={() => connect(device)}
              type="button"
            >
              <HeartPulse size={16} />
              {status === "connecting" ? "Connecting…" : `Connect ${device.name}`}
            </button>
          ))}
        </div>
      )}

      {connectedDevice && (
        <div className="cardio-heart-rate-window__reading">
          <strong>
            {latestSample?.beatsPerMinute != null
              ? `${Math.round(latestSample.beatsPerMinute)} bpm`
              : "Connected"}
          </strong>
          <span>{connectedDevice.name}</span>
          {latestSample?.sampledAt && (
            <small>Latest reading {formatHeartRateTimestamp(latestSample.sampledAt)}</small>
          )}
          <button className="app-secondary-action" onClick={disconnect} type="button">
            Disconnect test
          </button>
        </div>
      )}

      {message && <p className="cardio-apple-health-experiment__status">{message}</p>}
    </AppSectionCard>
  );
}

function ExternalHeartRateSessionDisplay({
  onDiagnostic,
  onSample,
  phases,
  startedAt,
  timerStatus,
  timelineEndAt,
}) {
  const [configuredMonitor, setConfiguredMonitor] = useState(null);
  const [connectionState, setConnectionState] = useState("checking");
  const [latestSample, setLatestSample] = useState(null);
  const [samples, setSamples] = useState([]);
  const [message, setMessage] = useState("");
  const [lastValidAt, setLastValidAt] = useState(null);
  const [monitoringStartedAt, setMonitoringStartedAt] = useState(null);
  const [alertsEnabled, setAlertsEnabled] = useState(getExternalHeartRateAlertsEnabled);
  const [debugAvailable, setDebugAvailable] = useState(false);
  const [now, setNow] = useState(Date.now());
  const connectionAttemptRef = useRef(false);
  const interruptionAlertedRef = useRef(false);
  const lastSignalStateRef = useRef(null);
  const pausedAtRef = useRef(null);
  const freshnessAdjustmentPendingRef = useRef(false);

  useEffect(() => {
    setLatestSample(null);
    setSamples([]);
    setLastValidAt(null);
    setMonitoringStartedAt(null);
    interruptionAlertedRef.current = false;
    lastSignalStateRef.current = null;
    pausedAtRef.current = null;
    freshnessAdjustmentPendingRef.current = false;
    void resetExternalHeartRateDiagnostics();
  }, [startedAt]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useLayoutEffect(() => {
    if (timerStatus !== "running") {
      pausedAtRef.current ??= Date.now();
      return;
    }
    const pausedAt = pausedAtRef.current;
    if (!pausedAt) return;
    const pauseDuration = Date.now() - pausedAt;
    pausedAtRef.current = null;
    // React may schedule the passive freshness effect from the pre-adjustment
    // render. Ignore that one; the timestamp update below drives the next,
    // pause-adjusted calculation.
    freshnessAdjustmentPendingRef.current = true;
    setLastValidAt((value) => offsetHeartRateFreshnessTimestamp(value, pauseDuration));
    setMonitoringStartedAt((value) => offsetHeartRateFreshnessTimestamp(value, pauseDuration));
  }, [timerStatus]);

  const connectConfiguredMonitor = useCallback(async (savedMonitor, { forceReconnect = false } = {}) => {
    connectionAttemptRef.current = true;
    setConnectionState("connecting");
    setMessage("");

    try {
      if (forceReconnect) {
        await disconnectExternalHeartRateMonitor();
      }

      let result;
      try {
        result = await waitForExternalHeartRateConnection(
          connectSavedExternalHeartRateMonitor()
        );
      } catch {
        // A remembered Core Bluetooth peripheral can become stale. Re-scan for
        // the advertised heart-rate service before declaring the monitor gone.
        await disconnectExternalHeartRateMonitor();
        setConnectionState("discovering");
        setMessage("Searching nearby for the saved heart-rate monitor…");
        const devices = await scanForExternalHeartRateMonitors();
        const discoveredMonitor = findSavedHeartRateMonitor(devices, savedMonitor);
        if (!discoveredMonitor) {
          throw new Error(
            `Could not find ${savedMonitor.name}. Wear it so its green lights are active, then try reconnecting.`
          );
        }
        setConnectionState("connecting");
        result = await connectExternalHeartRateMonitor(discoveredMonitor.deviceId);
      }

      setConfiguredMonitor((current) => ({
        ...current,
        deviceId: result.deviceId || current?.deviceId,
        name: result.name || current?.name,
      }));
      setMonitoringStartedAt(new Date().toISOString());
      setConnectionState("connected");
      return result;
    } catch (error) {
      setConnectionState("unavailable");
      setMessage(error?.message || "Unable to connect to the saved external heart-rate monitor.");
      return null;
    } finally {
      connectionAttemptRef.current = false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let heartRateListener;
    let connectionListener;
    let diagnosticListener;

    async function connectSavedMonitor() {
      let savedMonitor;
      let nativeDiagnostics;
      try {
        [savedMonitor, nativeDiagnostics] = await Promise.all([
          getSavedExternalHeartRateMonitor(),
          getExternalHeartRateDiagnostics(),
        ]);
      } catch {
        // This panel is optional. If Bluetooth is unavailable before a session
        // begins, leave the existing Apple Watch workflow unaffected.
        return;
      }
      if (cancelled) return;
      const canUseDebugSource = Boolean(nativeDiagnostics?.debugAvailable);
      setDebugAvailable(canUseDebugSource);
      if (!savedMonitor.configured && !canUseDebugSource) return;
      const isDebugSource = !savedMonitor.configured;
      if (isDebugSource) {
        savedMonitor = {
          configured: true,
          deviceId: "debug-heart-rate-source",
          name: "Debug external heart-rate source",
        };
      }

      setConfiguredMonitor(savedMonitor);
      setConnectionState("connecting");
      await resetExternalHeartRateDiagnostics();
      if (cancelled) return;

      [heartRateListener, connectionListener, diagnosticListener] = await Promise.all([
        addExternalHeartRateListener((sample) => {
          if (!cancelled) {
            const recordedSample = onSample?.(sample);
            if (!recordedSample) return;

            setLatestSample(recordedSample);
            setSamples((current) => [...current, recordedSample]);
            setLastValidAt(recordedSample.sampledAt);
            setConnectionState("connected");
          }
        }),
        addExternalHeartRateConnectionListener((state) => {
          if (cancelled || state.connected || connectionAttemptRef.current) return;
          setConnectionState("unavailable");
          setMessage(state.message || "External heart-rate monitor disconnected.");
          onDiagnostic?.({ type: "formalDisconnect", at: new Date().toISOString(), message: state.message });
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

      if (isDebugSource) {
        setMonitoringStartedAt(new Date().toISOString());
        setConnectionState("connected");
        onDiagnostic?.({ type: "debugSourceReady", at: new Date().toISOString() });
      } else {
        await connectConfiguredMonitor(savedMonitor);
      }
    }

    void connectSavedMonitor();

    return () => {
      cancelled = true;
      void heartRateListener?.remove();
      void connectionListener?.remove();
      void diagnosticListener?.remove();
      void disconnectExternalHeartRateMonitor();
    };
  }, [connectConfiguredMonitor, onDiagnostic, onSample]);

  const signalState = getHeartRateSignalState({
    connected: connectionState === "connected",
    lastValidAt,
    monitoringStartedAt,
    now,
    timerStatus,
  });
  useEffect(() => {
    if (!configuredMonitor || ["checking", "connecting", "discovering"].includes(connectionState)) {
      return;
    }
    if (freshnessAdjustmentPendingRef.current) {
      freshnessAdjustmentPendingRef.current = false;
      return;
    }
    if (lastSignalStateRef.current === signalState) return;
    const previousSignalState = lastSignalStateRef.current;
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
    } else if (
      signalState === "fresh" &&
      (interruptionAlertedRef.current || ["stale", "unavailable", "disconnected"].includes(previousSignalState))
    ) {
      const wasAlerted = interruptionAlertedRef.current;
      interruptionAlertedRef.current = false;
      onDiagnostic?.({ type: "restored", at, lastValidAt });
      if (wasAlerted && alertsEnabled) void triggerNativeHeartRateSignalRestoredAlert();
    }
    if (signalState === "fresh" && previousSignalState === "awaiting") {
      onDiagnostic?.({ type: "firstSample", at, lastValidAt });
    }
  }, [alertsEnabled, configuredMonitor, connectionState, lastValidAt, onDiagnostic, signalState]);

  if (!configuredMonitor) return null;

  const displayValue = signalState === "unavailable" || signalState === "disconnected"
    ? "Unavailable"
    : latestSample?.beatsPerMinute != null
    ? `${Math.round(latestSample.beatsPerMinute)} bpm`
    : connectionState === "connected"
      ? "Connected"
      : connectionState === "connecting"
        ? "Connecting…"
      : connectionState === "discovering"
        ? "Searching…"
        : "Unavailable";

  const reconnect = async () => {
    setLatestSample(null);
    await connectConfiguredMonitor(configuredMonitor, { forceReconnect: true });
  };
  const runDebugSimulation = (mode) => {
    void runExternalHeartRateDebugSimulation(mode).catch((error) => {
      setMessage(error?.message || "Unable to start the debug heart-rate simulation.");
    });
  };

  return (
    <div className="cardio-heart-rate-window" aria-live="polite">
      <div className="cardio-heart-rate-window__title">
        <HeartPulse aria-hidden="true" size={17} />
        <strong>External heart rate</strong>
      </div>
      <div className="cardio-heart-rate-window__reading">
        <strong>{displayValue}</strong>
        <span>{configuredMonitor.name}</span>
        {latestSample?.sampledAt && (
          <small>Live reading {formatHeartRateTimestamp(latestSample.sampledAt)}</small>
        )}
        {signalState === "stale" && <small style={{ color: "#9a6700" }}>Reading is stale</small>}
        {signalState === "awaiting" && <small>Waiting for a live reading…</small>}
        {samples.length > 0 && (
          <small>
            {samples.length} {samples.length === 1 ? "reading" : "readings"} captured for this workout
          </small>
        )}
        <label style={{ fontSize: "12px" }}>
          <input checked={alertsEnabled} onChange={(event) => {
            const enabled = event.target.checked;
            setAlertsEnabled(enabled);
            setExternalHeartRateAlertsEnabled(enabled);
          }} type="checkbox" /> External HR signal alerts
        </label>
        {debugAvailable && (
          <details style={{ fontSize: "12px" }}>
            <summary>Debug HR test source</summary>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "6px" }}>
              {[
                ["normal", "Normal"],
                ["temporarySilence", "6s silence"],
                ["prolongedSilence", "11s silence"],
                ["subscriptionFailure", "Subscription failure"],
                ["disconnection", "Disconnect"],
              ].map(([mode, label]) => (
                <button className="app-secondary-action" key={mode} onClick={() => runDebugSimulation(mode)} type="button">
                  {label}
                </button>
              ))}
            </div>
          </details>
        )}
        <button
          className="app-secondary-action"
          disabled={connectionState === "connecting" || connectionState === "discovering"}
          onClick={reconnect}
          type="button"
        >
          <RefreshCw size={15} /> Reconnect monitor
        </button>
      </div>
      {message && connectionState !== "connected" && (
        <p className="cardio-heart-rate-window__status">
          {message}
        </p>
      )}
      {samples.length > 0 && (
        <WorkoutHeartRateTimeline
          endAt={timelineEndAt}
          live
          phases={phases}
          samples={samples}
          startedAt={startedAt}
        />
      )}
    </div>
  );
}

function WorkoutHeartRateTimeline({ coolDown = null, endAt, live = false, phases, samples, startedAt }) {
  const startMilliseconds = Date.parse(startedAt);
  const endMilliseconds = Date.parse(endAt);
  if (!Number.isFinite(startMilliseconds) || !Number.isFinite(endMilliseconds)) return null;

  const durationSeconds = Math.max(1, Math.round((endMilliseconds - startMilliseconds) / 1000));
  const readings = samples
    .map((sample) => {
      const suppliedElapsedSeconds = Number(sample.elapsedSeconds);
      return {
        beatsPerMinute: Number(sample.beatsPerMinute),
        elapsedSeconds: Number.isFinite(suppliedElapsedSeconds)
          ? suppliedElapsedSeconds
          : (Date.parse(sample.sampledAt) - startMilliseconds) / 1000,
      };
    })
    .filter((sample) => (
      Number.isFinite(sample.beatsPerMinute) &&
      Number.isFinite(sample.elapsedSeconds) &&
      sample.elapsedSeconds >= 0 &&
      sample.elapsedSeconds <= durationSeconds
    ));
  if (readings.length === 0) return null;

  const width = 640;
  const height = 186;
  const chartTop = 25;
  const chartBottom = 136;
  const values = readings.map((sample) => sample.beatsPerMinute);
  const minHeartRate = Math.max(0, Math.floor(Math.min(...values) / 10) * 10 - 5);
  const maxHeartRate = Math.max(minHeartRate + 20, Math.ceil(Math.max(...values) / 10) * 10 + 5);
  const yForHeartRate = (value) => (
    chartBottom - ((value - minHeartRate) / (maxHeartRate - minHeartRate)) * (chartBottom - chartTop)
  );
  const xForElapsed = (elapsedSeconds) => (elapsedSeconds / durationSeconds) * width;
  const path = readings.map((sample, index) => (
    `${index === 0 ? "M" : "L"}${xForElapsed(sample.elapsedSeconds)} ${yForHeartRate(sample.beatsPerMinute)}`
  )).join(" ");
  let phaseStartSeconds = 0;
  const phaseSegments = phases.map((phase) => {
    const segment = {
      endSeconds: Math.min(durationSeconds, phaseStartSeconds + phase.durationSeconds),
      phase,
      startSeconds: phaseStartSeconds,
    };
    phaseStartSeconds += phase.durationSeconds;
    return segment;
  }).filter((segment) => segment.startSeconds < durationSeconds);
  const coolDownStartSeconds =
    (Date.parse(coolDown?.startedAt || "") - startMilliseconds) / 1000;
  const coolDownEndSeconds =
    (Date.parse(coolDown?.endedAt || endAt || "") - startMilliseconds) / 1000;
  const hasCoolDownBand =
    Number.isFinite(coolDownStartSeconds) &&
    Number.isFinite(coolDownEndSeconds) &&
    coolDownEndSeconds > coolDownStartSeconds &&
    coolDownStartSeconds < durationSeconds;
  const legendPhases = phases.filter((phase, index) => (
    phases.findIndex((candidate) => candidate.kind === phase.kind) === index
  ));

  return (
    <div className="cardio-heart-rate-timeline">
      <div className="cardio-heart-rate-timeline__heading">
        <strong>
          {live
            ? hasCoolDownBand ? "Live heart rate, intervals, and cool down" : "Live heart rate and intervals"
            : hasCoolDownBand ? "Heart rate, intervals, and cool down" : "Heart rate and intervals"}
        </strong>
        <span>{readings.length} readings · {formatWorkoutTimer(durationSeconds)} {live ? "elapsed" : "window"}</span>
      </div>
      <svg aria-label="Heart rate aligned with cardio workout phases" role="img" viewBox={`0 0 ${width} ${height}`}>
        {phaseSegments.map(({ endSeconds, phase, startSeconds }, index) => (
          <rect
            fill={phase.color}
            fillOpacity="0.17"
            height={chartBottom - chartTop}
            key={`${phase.kind}-${index}`}
            width={Math.max(0, xForElapsed(endSeconds) - xForElapsed(startSeconds))}
            x={xForElapsed(startSeconds)}
            y={chartTop}
          />
        ))}
        {hasCoolDownBand && (
          <rect
            fill="#7b8794"
            fillOpacity="0.22"
            height={chartBottom - chartTop}
            width={Math.max(
              0,
              xForElapsed(Math.min(durationSeconds, coolDownEndSeconds)) -
                xForElapsed(Math.max(0, coolDownStartSeconds))
            )}
            x={xForElapsed(Math.max(0, coolDownStartSeconds))}
            y={chartTop}
          />
        )}
        {[0, 0.5, 1].map((fraction) => {
          const y = chartBottom - fraction * (chartBottom - chartTop);
          return <line key={fraction} stroke="var(--border)" x1="0" x2={width} y1={y} y2={y} />;
        })}
        <path d={path} fill="none" stroke="#c8225e" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {readings.map((sample, index) => (
          <circle
            cx={xForElapsed(sample.elapsedSeconds)}
            cy={yForHeartRate(sample.beatsPerMinute)}
            fill="#c8225e"
            key={index}
            r="2.5"
          />
        ))}
        <text fill="var(--text-muted)" fontSize="11" x="0" y="14">{maxHeartRate} bpm</text>
        <text fill="var(--text-muted)" fontSize="11" x="0" y={height - 34}>{minHeartRate} bpm</text>
        <text fill="var(--text-muted)" fontSize="11" x="0" y={height - 12}>Start</text>
        <text fill="var(--text-muted)" fontSize="11" textAnchor="end" x={width} y={height - 12}>{formatWorkoutTimer(durationSeconds)}</text>
      </svg>
      <div className="cardio-heart-rate-timeline__legend">
        {legendPhases.map((phase) => (
          <span key={phase.kind} style={{ "--cardio-phase-color": phase.color }}>
            {phase.label}
          </span>
        ))}
        {hasCoolDownBand && (
          <span style={{ "--cardio-phase-color": "#7b8794" }}>Cool down</span>
        )}
      </div>
      <p>
        Color bands are the prescription, aligned from the phone&apos;s Start Workout tap. The line uses the heart-rate measurement times.
      </p>
    </div>
  );
}

export function WorkoutWindowHeartRateExperiment({ coolDown, endAt, prescription, startedAt, timerStatus }) {
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [heartRate, setHeartRate] = useState({ status: "idle", samples: [] });

  useEffect(() => {
    if (!startedAt || !canUseNativeAppleHealth()) return undefined;

    let cancelled = false;
    const loadSamples = async () => {
      setHeartRate((current) => ({ ...current, status: "loading" }));

      try {
        const result = await getHeartRateSamples({
          endDate: endAt || new Date().toISOString(),
          startDate: startedAt,
        });
        if (cancelled) return;

        setHeartRate({
          queriedAt: result.queriedAt,
          samples: Array.isArray(result.samples) ? result.samples : [],
          status: "available",
        });
      } catch (error) {
        if (cancelled) return;
        setHeartRate({
          error: error?.message || "Unable to read heart-rate samples from Apple Health.",
          samples: [],
          status: "error",
        });
      }
    };

    void loadSamples();
    return () => {
      cancelled = true;
    };
  }, [endAt, refreshIndex, startedAt]);

  const samples = heartRate.samples || [];
  const latestSample = samples.at(-1);
  const sources = [...new Set(samples.map((sample) => sample.sourceName).filter(Boolean))];
  const refreshLabel = timerStatus === "running"
    ? "Refresh available samples"
    : "Refresh workout-window samples";

  return (
    <div className="cardio-heart-rate-window">
      <div>
        <div className="cardio-heart-rate-window__title">
          <HeartPulse aria-hidden="true" size={17} />
          <strong>Workout-window heart rate</strong>
        </div>
        <p>
          Keep Apple&apos;s Workout app running on your Watch until this timer and
          any optional cool down are finished. Readings are matched by their
          Watch measurement time; delivery to this iPhone can lag.
        </p>
      </div>
      <button
        className="app-secondary-action"
        disabled={heartRate.status === "loading"}
        onClick={() => setRefreshIndex((current) => current + 1)}
        type="button"
      >
        <RefreshCw size={15} />
        {heartRate.status === "loading" ? "Checking Apple Health…" : refreshLabel}
      </button>
      {heartRate.status === "available" && samples.length === 0 && (
        <p className="cardio-heart-rate-window__status">
          No samples for this timer window yet. Keep the Watch workout running,
          then refresh again after it has had time to sync.
        </p>
      )}
      {heartRate.status === "available" && latestSample && (
        <div className="cardio-heart-rate-window__reading">
          <strong>{Math.round(latestSample.beatsPerMinute)} bpm</strong>
          <span>
            Latest of {samples.length} readings · measured {formatHeartRateTimestamp(latestSample.sampledAt)}
          </span>
          <small>
            Last checked {formatHeartRateTimestamp(heartRate.queriedAt)}
            {sources.length > 0 ? ` · ${sources.join(", ")}` : ""}
          </small>
        </div>
      )}
      {timerStatus === "stopped" && samples.length > 0 && (
        <WorkoutHeartRateTimeline
            coolDown={coolDown}
          endAt={endAt}
          phases={getCardioWorkoutPhases(prescription)}
          samples={samples}
          startedAt={startedAt}
        />
      )}
      {heartRate.status === "error" && (
        <p className="cardio-heart-rate-window__status">{heartRate.error}</p>
      )}
      {timerStatus !== "running" && (
        <p className="cardio-heart-rate-window__note">
          The samples available when you complete this workout are saved with
          the completed cardio log. Wait for Watch readings to sync, then
          refresh before saving if needed.
        </p>
      )}
    </div>
  );
}

const DURATION_MINUTES = Array.from({ length: 121 }, (_, index) => index);
const DURATION_SECONDS = Array.from({ length: 60 }, (_, index) => index);
const TREADMILL_SPEEDS = Array.from(
  { length: 71 },
  (_, index) => (3 + index / 10).toFixed(1)
);
const TREADMILL_INCLINES = Array.from(
  { length: 31 },
  (_, index) => (index / 2).toFixed(1)
);
const PHASE_COLOR_OPTIONS = [
  { label: "Red", value: "#dc2626" },
  { label: "Orange", value: "#ea7a17" },
  { label: "Yellow", value: "#ca8a04" },
  { label: "Green", value: "#2f8a6a" },
  { label: "Blue", value: "#3f5f9b" },
  { label: "Purple", value: "#7c5aa6" },
  { label: "Gray", value: "#7b8794" },
];

function formatTreadmillPickerValue(value) {
  if (value === "" || value == null) return "";

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue.toFixed(1) : "";
}

function DurationField({ label, onChange, value }) {
  const totalSeconds = Number(value);
  const isSet = Number.isFinite(totalSeconds) && totalSeconds > 0;
  const minutes = isSet ? Math.floor(totalSeconds / 60) : "";
  const seconds = isSet ? Math.round(totalSeconds % 60) : "";

  const updateDuration = (part, nextValue) => {
    const nextMinutes = Number(part === "minutes" ? nextValue : minutes) || 0;
    const nextSeconds = Number(part === "seconds" ? nextValue : seconds) || 0;
    onChange(nextMinutes * 60 + nextSeconds || "");
  };

  return (
    <CompactField label={label}>
      <span className="cardio-duration-picker">
        <select
          aria-label={`${label}: minutes`}
          onChange={(event) => updateDuration("minutes", event.target.value)}
          value={minutes}
        >
          <option value="">Min</option>
          {DURATION_MINUTES.map((minute) => (
            <option key={minute} value={minute}>{minute}</option>
          ))}
        </select>
        <span>:</span>
        <select
          aria-label={`${label}: seconds`}
          onChange={(event) => updateDuration("seconds", event.target.value)}
          value={seconds}
        >
          <option value="">Sec</option>
          {DURATION_SECONDS.map((second) => (
            <option key={second} value={second}>{String(second).padStart(2, "0")}</option>
          ))}
        </select>
      </span>
    </CompactField>
  );
}

function TreadmillPicker({ label, onChange, options, suffix, value }) {
  return (
    <CompactField label={label}>
      <select onChange={(event) => onChange(event.target.value)} value={value}>
        <option value="">Not set</option>
        {options.map((option) => (
          <option key={option} value={option}>{option}{suffix}</option>
        ))}
      </select>
    </CompactField>
  );
}

function getPrescriptionFormValues(template) {
  const prescription = template?.prescription || {};
  const work = prescription.work || {};
  const recovery = prescription.recovery || {};
  const warmup = prescription.warmup || {};
  const cooldown = prescription.cooldown || {};
  const rest = prescription.rest || {};

  return {
    plannedDistanceMiles: metersToMiles(prescription.plannedDistanceMeters),
    cooldownDurationSeconds:
      cooldown.durationSeconds ?? prescription.cooldownDurationSeconds ?? "",
    cooldownLabel: cooldown.label ?? "",
    cooldownColor: cooldown.color ?? CARDIO_PHASE_DEFAULT_COLORS.cooldown,
    cooldownGradePercent: formatTreadmillPickerValue(cooldown.gradePercent),
    cooldownCadenceRpm: cooldown.cadenceRpm ?? "",
    cooldownPowerWatts: cooldown.powerWatts ?? "",
    cooldownResistance: cooldown.resistance ?? "",
    cooldownSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(cooldown.speedMetersPerSecond)
    ),
    cooldownEndGradePercent: formatTreadmillPickerValue(cooldown.endGradePercent),
    cooldownEndSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(cooldown.endSpeedMetersPerSecond)
    ),
    restDurationSeconds:
      rest.durationSeconds ?? prescription.restDurationSeconds ?? "",
    restLabel: rest.label ?? "",
    restColor: rest.color ?? CARDIO_PHASE_DEFAULT_COLORS.rest,
    restGradePercent: formatTreadmillPickerValue(rest.gradePercent),
    restCadenceRpm: rest.cadenceRpm ?? "",
    restPowerWatts: rest.powerWatts ?? "",
    restResistance: rest.resistance ?? "",
    restSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(rest.speedMetersPerSecond)
    ),
    recoveryDurationSeconds:
      recovery.durationSeconds ?? prescription.recoveryDurationSeconds ?? "",
    recoveryLabel: recovery.label ?? "",
    recoveryColor: recovery.color ?? CARDIO_PHASE_DEFAULT_COLORS.recovery,
    recoveryGradePercent: formatTreadmillPickerValue(recovery.gradePercent),
    recoveryCadenceRpm: recovery.cadenceRpm ?? "",
    recoveryPowerWatts: recovery.powerWatts ?? "",
    recoveryResistance: recovery.resistance ?? "",
    recoverySpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(recovery.speedMetersPerSecond)
    ),
    rounds:
      prescription.rounds ??
      (template?.format === CARDIO_WORKOUT_FORMATS.steady ? 1 : ""),
    warmupDurationSeconds:
      warmup.durationSeconds ?? prescription.warmupDurationSeconds ?? "",
    warmupLabel: warmup.label ?? "",
    warmupColor: warmup.color ?? CARDIO_PHASE_DEFAULT_COLORS.warmup,
    warmupGradePercent: formatTreadmillPickerValue(warmup.gradePercent),
    warmupCadenceRpm: warmup.cadenceRpm ?? "",
    warmupPowerWatts: warmup.powerWatts ?? "",
    warmupResistance: warmup.resistance ?? "",
    warmupSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(warmup.speedMetersPerSecond)
    ),
    warmupEndGradePercent: formatTreadmillPickerValue(warmup.endGradePercent),
    warmupEndSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(warmup.endSpeedMetersPerSecond)
    ),
    workDurationSeconds:
      (work.durationSeconds ??
        prescription.workDurationSeconds ??
        secondsToMinutes(prescription.plannedDurationSeconds) * 60) ||
      "",
    workLabel: work.label ?? "",
    workColor: work.color ?? CARDIO_PHASE_DEFAULT_COLORS.work,
    workGradePercent: formatTreadmillPickerValue(
      work.gradePercent ?? prescription.gradePercent
    ),
    workCadenceRpm: work.cadenceRpm ?? "",
    workPowerWatts: work.powerWatts ?? "",
    workResistance: work.resistance ?? "",
    workSpeedMph: formatTreadmillPickerValue(
      metersPerSecondToMph(
        work.speedMetersPerSecond ?? prescription.speedMetersPerSecond
      )
    ),
  };
}

function getCardioEditorSnapshot({ exerciseId, format, name, values }) {
  return JSON.stringify({
    exerciseId: String(exerciseId || ""),
    format: String(format || ""),
    name: String(name || ""),
    values,
  });
}

function getExerciseTargetMode(exercise) {
  const name = String(exercise?.name || "").toLowerCase();
  if (name.includes("treadmill")) return "treadmill";
  if (name.includes("bike") || name.includes("cycling")) return "bike";
  return "instruction";
}

function getWatchWorkoutActivity(exercise) {
  const name = String(exercise?.name || "").toLowerCase();
  if (name.includes("treadmill")) return "treadmill";
  if (name.includes("bike") || name.includes("cycling")) return "cyclingIndoor";
  if (name.includes("jog") || name.includes("run")) return "runningOutdoor";
  return "other";
}

function getPhaseInstructionSuggestions(phase) {
  if (phase === "warmup" || phase === "cooldown" || phase === "rest") {
    return ["Easy", "Easy walk", "Easy jog", "Easy ride"];
  }

  return phase === "recovery"
    ? ["Walk", "Easy jog", "Easy ride", "Recovery"]
    : ["Easy jog", "Jog", "Run", "Sprint", "Moderate", "Hard"];
}

function getPhaseTitle(phase) {
  return {
    cooldown: "Cool-down",
    recovery: "Recovery",
    rest: "Rest",
    warmup: "Warm-up",
    work: "Working interval",
  }[phase];
}

function PhaseEditor({ mode, onChange, phase, values }) {
  const suggestionId = `cardio-${phase}-instructions`;
  const fieldPrefix = phase;
  const isRestPhase = phase === "rest";
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const phaseColor = values[`${fieldPrefix}Color`] || CARDIO_PHASE_DEFAULT_COLORS[phase];
  const targetFields =
    mode === "bike"
      ? [
          ["Resistance", `${fieldPrefix}Resistance`, "any"],
          ["Cadence (RPM)", `${fieldPrefix}CadenceRpm`, "1"],
          ["Power (watts)", `${fieldPrefix}PowerWatts`, "1"],
        ]
      : [];

  return (
    <div className="cardio-phase-card" style={{ "--cardio-phase-color": phaseColor }}>
      <div className="cardio-phase-card__heading">
        <div className="cardio-phase-card__title">
          <div className="cardio-phase-color-picker">
            <button
              aria-expanded={isColorPickerOpen}
              aria-label={`Choose ${getPhaseTitle(phase).toLowerCase()} color`}
              className="cardio-phase-color-picker__trigger"
              onClick={() => setIsColorPickerOpen((open) => !open)}
              style={{ background: phaseColor }}
              type="button"
            />
            {isColorPickerOpen && (
              <div
                aria-label={`${getPhaseTitle(phase)} color options`}
                className="cardio-phase-color-picker__menu"
                role="group"
              >
                {PHASE_COLOR_OPTIONS.map((option) => (
                  <button
                    aria-label={option.label}
                    aria-pressed={option.value === phaseColor}
                    className="cardio-phase-color-picker__option"
                    key={option.value}
                    onClick={() => {
                      onChange(`${fieldPrefix}Color`, option.value);
                      setIsColorPickerOpen(false);
                    }}
                    style={{ background: option.value }}
                    type="button"
                  />
                ))}
              </div>
            )}
          </div>
          <h3>{getPhaseTitle(phase)}</h3>
        </div>
        <span>{phase === "work" ? "Main effort" : "Optional"}</span>
      </div>
      <div className="cardio-phase-card__fields">
        <DurationField
          label="Duration"
          onChange={(value) => onChange(`${fieldPrefix}DurationSeconds`, value)}
          value={values[`${fieldPrefix}DurationSeconds`]}
        />
        {!isRestPhase && (
          <Field label="Instruction (optional)">
            <input
              list={suggestionId}
              onChange={(event) => onChange(`${fieldPrefix}Label`, event.target.value)}
              placeholder={phase === "work" ? "e.g. Sprint" : "e.g. Easy walk"}
              value={values[`${fieldPrefix}Label`]}
            />
            <datalist id={suggestionId}>
              {getPhaseInstructionSuggestions(phase).map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          </Field>
        )}
      </div>
      {!isRestPhase && mode === "treadmill" && (
        <div className="cardio-phase-card__targets">
          <TreadmillPicker
            label="Speed"
            onChange={(value) => onChange(`${fieldPrefix}SpeedMph`, value)}
            options={TREADMILL_SPEEDS}
            suffix=" mph"
            value={values[`${fieldPrefix}SpeedMph`]}
          />
          <TreadmillPicker
            label="Incline"
            onChange={(value) => onChange(`${fieldPrefix}GradePercent`, value)}
            options={TREADMILL_INCLINES}
            suffix="%"
            value={values[`${fieldPrefix}GradePercent`]}
          />
          {(phase === "warmup" || phase === "cooldown") && (
            <>
              <TreadmillPicker
                label="End speed (optional)"
                onChange={(value) => onChange(`${fieldPrefix}EndSpeedMph`, value)}
                options={TREADMILL_SPEEDS}
                suffix=" mph"
                value={values[`${fieldPrefix}EndSpeedMph`]}
              />
              <TreadmillPicker
                label="End incline (optional)"
                onChange={(value) => onChange(`${fieldPrefix}EndGradePercent`, value)}
                options={TREADMILL_INCLINES}
                suffix="%"
                value={values[`${fieldPrefix}EndGradePercent`]}
              />
            </>
          )}
        </div>
      )}
      {!isRestPhase && targetFields.length > 0 && (
        <div className="cardio-phase-card__targets">
          {targetFields.map(([label, key, step]) => (
            <CompactField key={key} label={label}>
              <input
                inputMode="decimal"
                min="0"
                onChange={(event) => onChange(key, event.target.value)}
                step={step}
                type="number"
                value={values[key]}
              />
            </CompactField>
          ))}
        </div>
      )}
    </div>
  );
}

function WorkoutMetricPlot({ color, formatValue, label, metric, onExpand, phases, totalDuration }) {
  const values = phases.map((phase) => Number(phase.target?.[metric]));
  const targetValues = phases.flatMap((phase, index) => {
    if (Number.isFinite(values[index])) return [values[index]];
    return phase.kind === "rest" ? [0] : [];
  });
  if (targetValues.length === 0) return null;

  const width = 640;
  const height = 190;
  const chartLeft = 48;
  const chartTop = 36;
  const chartBottom = 142;
  const chartWidth = width - chartLeft;
  const maxValue = Math.max(1, ...targetValues);
  const xForElapsed = (elapsedSeconds) => chartLeft + (elapsedSeconds / totalDuration) * chartWidth;
  const yForValue = (value) => chartBottom - (value / maxValue) * (chartBottom - chartTop);
  const axisCandidates = [...new Map(
    targetValues.map((value) => [formatValue(value), value])
  ).entries()]
    .map(([valueLabel, value]) => ({ value, valueLabel, y: yForValue(value) }))
    .sort((left, right) => left.y - right.y);
  const axisLabels = axisCandidates.reduce((labels, candidate) => {
    const previous = labels.at(-1);
    return !previous || candidate.y - previous.y >= 24
      ? [...labels, candidate]
      : labels;
  }, []);
  let elapsed = 0;
  const segments = phases.map((phase, index) => {
    const start = xForElapsed(elapsed);
    elapsed += phase.durationSeconds;
    const end = xForElapsed(elapsed);
    const isSet = Number.isFinite(values[index]);
    const isRest = phase.kind === "rest";
    const value = isSet ? values[index] : 0;
    const y = yForValue(value);
    return { end, isRest, isSet, phaseColor: phase.color, start, y };
  });
  let hasPreviousValue = false;
  const path = segments.map(({ end, isSet, start, y }) => {
    if (!isSet) {
      hasPreviousValue = false;
      return "";
    }
    const command = hasPreviousValue ? "L" : "M";
    hasPreviousValue = true;
    return `${command}${start} ${y} H${end}`;
  }).join(" ");

  const chart = (
    <div className="cardio-metric-plot">
      <div className="cardio-preview__axis-label">{label}</div>
      <svg aria-label={`${label} over time`} role="img" viewBox={`0 0 ${width} ${height}`}>
        {[0, 0.5, 1].map((fraction) => {
          const y = chartBottom - fraction * (chartBottom - chartTop);
          return <line key={fraction} stroke="var(--border)" x1={chartLeft} x2={width} y1={y} y2={y} />;
        })}
        {segments.map(({ end, isRest, isSet, phaseColor, start, y }, index) => (
          <g key={index}>
            <rect
              fill={isSet ? phaseColor : isRest ? phaseColor : "var(--surface-muted)"}
              fillOpacity={isSet ? "0.34" : isRest ? "0.12" : "1"}
              height={chartBottom - y}
              width={Math.max(1, end - start - 2)}
              x={start + 1}
              y={y}
            />
            {isRest && (
              <line
                stroke={phaseColor}
                strokeLinecap="round"
                strokeWidth="5"
                x1={start + 3}
                x2={Math.max(start + 3, end - 3)}
                y1={chartBottom}
                y2={chartBottom}
              />
            )}
          </g>
        ))}
        <path d={path} fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {axisLabels.map(({ valueLabel, y }) => (
          <text fill="var(--text-muted)" fontSize="20" key={valueLabel} textAnchor="end" x={chartLeft - 8} y={y + 7}>
            {valueLabel}
          </text>
        ))}
        <text fill="var(--text-muted)" fontSize="20" x={chartLeft} y="178">Start</text>
        <text fill="var(--text-muted)" fontSize="20" textAnchor="end" x={width} y="178">{formatCardioDuration(totalDuration)}</text>
      </svg>
    </div>
  );

  return onExpand ? (
    <button
      aria-label={`Enlarge ${label} workout chart`}
      className="cardio-metric-plot__button"
      onClick={onExpand}
      type="button"
    >
      {chart}
    </button>
  ) : chart;
}

function PhasePreviewTable({ mode, phases }) {
  const rows = [];
  phases.forEach((phase) => {
    const prior = rows.find((row) => row.kind === phase.kind);
    if (prior) {
      prior.count += 1;
    } else {
      rows.push({ ...phase, count: 1 });
    }
  });

  return (
    <div className="cardio-preview-table-wrap">
      <table className="cardio-preview-table">
        <thead>
          <tr>
            <th>Phase</th>
            <th>Duration</th>
            {mode === "treadmill" && <th>Speed</th>}
            {mode === "treadmill" && <th>Incline</th>}
            <th>Instruction</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((phase) => (
            <tr key={phase.kind}>
              <td>
                <span
                  className="cardio-preview-table__phase-label"
                  style={{ "--cardio-phase-color": phase.color }}
                >
                  {phase.kind === "work" ? "Working" : getPhaseTitle(phase.kind)}
                </span>
              </td>
              <td>{phase.count > 1 ? `${phase.count} × ` : ""}{formatCardioDuration(phase.durationSeconds)}</td>
              {mode === "treadmill" && <td>{phase.target.speedMetersPerSecond != null ? `${metersPerSecondToMph(phase.target.speedMetersPerSecond)} mph` : "—"}</td>}
              {mode === "treadmill" && <td>{phase.target.gradePercent != null ? `${phase.target.gradePercent}%` : "—"}</td>}
              <td>{phase.label}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CardioWorkoutPreview({ mode, prescription }) {
  const phases = getCardioWorkoutPhases(prescription);
  const stages = getCardioWorkoutStageSchedule(prescription).map((stage) => ({
    color: stage.color,
    durationSeconds: stage.elapsedEndSeconds - stage.elapsedStartSeconds,
    kind: stage.parentPhaseKind,
    target: stage.target,
  }));
  const totalDuration = calculateCardioWorkoutDuration(prescription);
  const [isExpanded, setIsExpanded] = useState(false);

  if (!phases.length || !totalDuration) {
    return (
      <div className="cardio-preview__empty">
        Add a duration to any phase to see its workout preview.
      </div>
    );
  }

  const treadmillPlots = (onExpand) => (
    <div className="cardio-metric-plots">
      <WorkoutMetricPlot
        color="#3f5f7d"
        formatValue={metersPerSecondToMph}
        label="Speed (mph)"
        metric="speedMetersPerSecond"
        onExpand={onExpand}
        phases={stages}
        totalDuration={totalDuration}
      />
      <WorkoutMetricPlot
        color="#408d82"
        formatValue={(value) => String(value)}
        label="Incline (%)"
        metric="gradePercent"
        onExpand={onExpand}
        phases={stages}
        totalDuration={totalDuration}
      />
    </div>
  );

  const structure = <PhasePreviewTable mode={mode} phases={phases} />;

  return (
    <>
      <div className="cardio-preview__content">
        {mode === "treadmill" && treadmillPlots(() => setIsExpanded(true))}
        {structure}
      </div>
      {isExpanded && (
        <div
          aria-label="Expanded cardio workout preview"
          aria-modal="true"
          className="cardio-preview-dialog"
          onClick={() => setIsExpanded(false)}
          role="dialog"
        >
          <div className="cardio-preview-dialog__content" onClick={(event) => event.stopPropagation()}>
            <div className="cardio-preview-dialog__header">
              <div>
                <strong>Workout preview</strong>
                <div>{formatCardioDuration(totalDuration)} total</div>
              </div>
              <button aria-label="Close workout preview" onClick={() => setIsExpanded(false)} type="button">
                <X size={18} />
              </button>
            </div>
            {mode === "treadmill" && treadmillPlots()}
            {structure}
          </div>
        </div>
      )}
    </>
  );
}

export function CardioWorkoutEditor({
  exerciseLibrary,
  onCancel,
  onSave,
  template,
}) {
  const cardioExercises = useMemo(
    () => getCardioExercises(exerciseLibrary),
    [exerciseLibrary]
  );
  const [exerciseId, setExerciseId] = useState(
    template?.exercise?.exerciseId ?? cardioExercises[0]?.id ?? ""
  );
  const [format, setFormat] = useState(
    template?.format || CARDIO_WORKOUT_FORMATS.steady
  );
  const [name, setName] = useState(template?.name || "");
  const [values, setValues] = useState(() => getPrescriptionFormValues(template));
  const [error, setError] = useState("");
  const [confirmDiscardChanges, setConfirmDiscardChanges] = useState(false);
  const [initialEditorSnapshot] = useState(() =>
    getCardioEditorSnapshot({
      exerciseId: template?.exercise?.exerciseId ?? cardioExercises[0]?.id ?? "",
      format: template?.format || CARDIO_WORKOUT_FORMATS.steady,
      name: template?.name || "",
      values: getPrescriptionFormValues(template),
    })
  );
  const selectedExercise = cardioExercises.find(
    (exercise) => String(exercise.id) === String(exerciseId)
  );
  const targetMode = getExerciseTargetMode(selectedExercise);
  const previewPrescription = useMemo(
    () => normalizeCardioPrescription({ format, values }),
    [format, values]
  );
  const hasUnsavedChanges =
    getCardioEditorSnapshot({ exerciseId, format, name, values }) !==
    initialEditorSnapshot;

  const updateValue = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  function handleSave() {
    if (!selectedExercise) {
      setError("Choose a cardio exercise before saving.");
      return;
    }

    for (const phase of ["warmup", "cooldown"]) {
      const startSpeed = values[`${phase}SpeedMph`];
      const endSpeed = values[`${phase}EndSpeedMph`];
      const startIncline = values[`${phase}GradePercent`];
      const endIncline = values[`${phase}EndGradePercent`];
      const duration = Number(values[`${phase}DurationSeconds`]) || 0;
      const hasSpeedProgression =
        endSpeed !== "" &&
        (startSpeed === "" || Number(startSpeed) !== Number(endSpeed));
      const hasInclineProgression =
        endIncline !== "" &&
        (startIncline === "" || Number(startIncline) !== Number(endIncline));

      if (
        (endSpeed !== "" && startSpeed === "") ||
        (endIncline !== "" && startIncline === "")
      ) {
        setError(`Set a starting target before adding an end target for ${getPhaseTitle(phase).toLowerCase()}.`);
        return;
      }

      if ((hasSpeedProgression || hasInclineProgression) && duration < 60) {
        setError(`${getPhaseTitle(phase)} needs at least 60 seconds for a progressive target.`);
        return;
      }
    }

    onSave({
      createdAt: template?.createdAt || null,
      exercise: createCardioExerciseSnapshot(selectedExercise),
      format,
      id: template?.id || null,
      name: name.trim() || getDefaultCardioWorkoutName(selectedExercise, format),
      prescription: values,
      updatedAt: null,
    });
  }

  function requestCancel() {
    if (!hasUnsavedChanges) {
      onCancel();
      return;
    }

    void triggerNativeWarningHaptic();
    setConfirmDiscardChanges(true);
  }

  if (cardioExercises.length === 0) {
    return (
      <section style={{ padding: "20px" }}>
        <h1>No cardio exercises yet</h1>
        <p style={{ color: "var(--text-muted)", lineHeight: 1.5 }}>
          Add or tag an active exercise with the cardio modality first, then
          return here to create a cardio workout.
        </p>
        <button onClick={onCancel} type="button">Back</button>
      </section>
    );
  }

  return (
    <section style={{ display: "grid", gap: "16px", padding: "20px" }}>
      <div>
        <button
          onClick={requestCancel}
          style={{ alignItems: "center", display: "inline-flex", gap: "5px" }}
          type="button"
        >
          <ChevronLeft size={17} /> Cancel
        </button>
        <h1 style={{ marginBottom: "5px" }}>
          {template ? "Edit cardio workout" : "New cardio workout"}
        </h1>
      </div>

      <div className="app-section-card" style={{ display: "grid", gap: "14px" }}>
        <CompactField label="Workout name">
          <input
            autoCapitalize="words"
            onChange={(event) => setName(event.target.value)}
            placeholder={getDefaultCardioWorkoutName(selectedExercise, format)}
            value={name}
          />
        </CompactField>

        <CompactField label="Cardio exercise">
          <select onChange={(event) => setExerciseId(event.target.value)} value={exerciseId}>
            {cardioExercises.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>
                {exercise.name}
              </option>
            ))}
          </select>
        </CompactField>

        <CompactField label="Workout type">
          <select
            onChange={(event) => {
              const nextFormat = event.target.value;
              setFormat(nextFormat);
              if (nextFormat === CARDIO_WORKOUT_FORMATS.steady) {
                updateValue("rounds", "1");
              }
            }}
            value={format}
          >
            <option value={CARDIO_WORKOUT_FORMATS.steady}>Steady state</option>
            <option value={CARDIO_WORKOUT_FORMATS.hiit}>HIIT</option>
          </select>
        </CompactField>

      </div>

      <div className="app-section-card" style={{ display: "grid", gap: "14px" }}>
        <div>
          <h2 style={{ fontSize: "17px", margin: 0 }}>Workout structure</h2>
        </div>

        <div className="cardio-total-duration">
          <span>Total duration</span>
          <strong>
            {formatCardioDuration(
              calculateCardioWorkoutDuration(previewPrescription)
            ) || "Add phase times"}
          </strong>
        </div>

        <PhaseEditor mode={targetMode} onChange={updateValue} phase="warmup" values={values} />

        {format === CARDIO_WORKOUT_FORMATS.hiit ? (
          <div className="cardio-interval-pair-group">
            <div className="cardio-interval-pair-group__label">
              HIIT interval pair
            </div>
            <CompactField label="Repeat working / recovery pair">
              <span className="cardio-rounds-control">
                <input
                  inputMode="numeric"
                  min="1"
                  onChange={(event) => updateValue("rounds", event.target.value)}
                  step="1"
                  type="number"
                  value={values.rounds}
                />
                <span>times</span>
              </span>
            </CompactField>
            <PhaseEditor mode={targetMode} onChange={updateValue} phase="work" values={values} />
            <PhaseEditor mode={targetMode} onChange={updateValue} phase="recovery" values={values} />
          </div>
        ) : (
          <PhaseEditor mode={targetMode} onChange={updateValue} phase="work" values={values} />
        )}
        <PhaseEditor mode={targetMode} onChange={updateValue} phase="cooldown" values={values} />
        <PhaseEditor mode={targetMode} onChange={updateValue} phase="rest" values={values} />
      </div>

      <div className="app-section-card cardio-preview" style={{ display: "grid", gap: "10px" }}>
        <div>
          <h2 style={{ fontSize: "17px", margin: 0 }}>Workout preview</h2>
        </div>
        <CardioWorkoutPreview mode={targetMode} prescription={previewPrescription} />
      </div>

      {error && <div role="alert" style={{ color: "var(--danger-text)" }}>{error}</div>}
      <button className="app-primary-action" onClick={handleSave} type="button">
        <Save size={17} /> Save cardio workout
      </button>

      {confirmDiscardChanges && (
        <div
          aria-label="Discard cardio workout changes"
          aria-modal="true"
          className="template-view__discard-backdrop"
          onClick={() => setConfirmDiscardChanges(false)}
          role="dialog"
        >
          <div
            className="template-view__discard-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <strong>Discard cardio workout changes?</strong>
            <span>
              Changes made since opening this editor will be lost.
            </span>
            <div className="template-view__discard-actions">
              <button
                onClick={() => setConfirmDiscardChanges(false)}
                type="button"
              >
                Keep Editing
              </button>
              <button
                className="template-view__discard-confirm"
                onClick={onCancel}
                type="button"
              >
                Discard Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function CardioWorkoutDetail({ companionMode = false, ...props }) {
  const [sessionStarted, setSessionStarted] = useState(false);

  if (sessionStarted) {
    return <CardioWorkoutSession companionMode={companionMode} {...props} />;
  }

  return (
    <CardioWorkoutTemplateView
      companionMode={companionMode}
      onEdit={props.onEdit}
      onStart={() => setSessionStarted(true)}
      template={props.template}
    />
  );
}

function CardioWorkoutTemplateView({ companionMode, onEdit, onStart, template }) {
  const targetMode = getExerciseTargetMode(template.exercise);

  return (
    <section
      className={`cardio-workout-detail${
        companionMode ? " cardio-companion-workout" : ""
      }`}
    >
      <AppPageHeader
        action={
          onEdit ? (
            <button
              className="app-secondary-action cardio-workout-detail__edit-action"
              onClick={onEdit}
              type="button"
            >
              <Pencil size={16} /> Edit Workout
            </button>
          ) : null
        }
        subtitle={`${template.exercise.name}${template.exercise.equipment ? ` · ${template.exercise.equipment}` : ""} · ${getCardioWorkoutFormatLabel(template.format)}`}
        title={template.name}
      />

      <AppSectionCard className="cardio-workout-detail__summary" tone="accent">
        <AppSectionHeading
          eyebrow="Workout prescription"
          subtitle={getCardioWorkoutSummary(template)}
          title="Ready when you are"
        />
      </AppSectionCard>

      <div className="app-section-card cardio-preview" style={{ display: "grid", gap: "10px" }}>
        <div>
          <h2 style={{ fontSize: "17px", margin: 0 }}>Workout preview</h2>
          <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: "4px 0 0" }}>
            {targetMode === "instruction"
              ? "Reference timeline for this workout."
              : "Reference timeline and machine settings for this workout."}
          </p>
        </div>
        <CardioWorkoutPreview mode={targetMode} prescription={template.prescription} />
      </div>

      {canUseNativeAppleHealth() && <AppleHealthHeartRateExperiment />}
      {canUseNativeExternalHeartRate() && <ExternalHeartRateExperiment />}

      <div className="template-view__start-bar">
        <button
          className="app-primary-action template-view__start-button"
          onClick={onStart}
          type="button"
        >
          <Play size={18} /> Start Workout
        </button>
      </div>
    </section>
  );
}

function CardioWorkoutSession({
  bodyWeightEntries = [],
  companionMode,
  onActiveChange,
  onComplete,
  onEnd,
  template,
}) {
  const initialStartedAtRef = useRef(new Date().toISOString());
  const [startedAt, setStartedAt] = useState(initialStartedAtRef.current);
  const [timerStatus, setTimerStatus] = useState("running");
  const [timerStartedAt, setTimerStartedAt] = useState(initialStartedAtRef.current);
  const [timerStoppedAt, setTimerStoppedAt] = useState(null);
  const [elapsedBeforeRunSeconds, setElapsedBeforeRunSeconds] = useState(0);
  // The display timer may jump to the next prescribed phase. Keep a separate
  // active-time clock so persisted phase timing never treats that jump as time
  // actually exercised.
  const [actualElapsedBeforeRunSeconds, setActualElapsedBeforeRunSeconds] = useState(0);
  const [timerNow, setTimerNow] = useState(() => new Date(initialStartedAtRef.current).getTime());
  const [isSaving, setIsSaving] = useState(false);
  const [keepScreenAwake, setKeepScreenAwake] = useState(true);
  const [workoutControlsOpen, setWorkoutControlsOpen] = useState(false);
  const [spotifyControlsOpen, setSpotifyControlsOpen] = useState(false);
  const [spotifyState, setSpotifyState] = useState({
    available: false,
    authorized: false,
    connected: false,
  });
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [completionDetailsOpen, setCompletionDetailsOpen] = useState(false);
  const [confirmExitWorkout, setConfirmExitWorkout] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const wakeLockRef = useRef(null);
  const intervalTimerPhaseRef = useRef(null);
  const phaseExecutionRef = useRef({ entries: [], runId: null });
  const externalHeartRateSamplesRef = useRef([]);
  const lastExternalHeartRateNativeSequenceRef = useRef(null);
  const externalHeartRateDiagnosticsRef = useRef(
    createExternalHeartRateDiagnostics(initialStartedAtRef.current)
  );
  const timerRunIntervalsRef = useRef({
    current: {
      activeElapsedStartSeconds: 0,
      startedAt: initialStartedAtRef.current,
    },
    entries: [],
  });
  const timerWindowRef = useRef(null);
  const [notes, setNotes] = useState("");
  const [subjectiveFeedback, setSubjectiveFeedback] = useState({
    cardiovascularRpe: "",
    lowerBodyFatigue: "",
    notes: "",
    talkTest: "",
  });
  const [recoveryPosture, setRecoveryPosture] = useState("unknown");
  const [results, setResults] = useState(() =>
    createCardioCompletionDefaults(template.prescription)
  );
  const [hasManualDurationOverride, setHasManualDurationOverride] = useState(false);
  const [hasManualMovingDurationOverride, setHasManualMovingDurationOverride] = useState(false);
  const updateSpotifyState = useCallback((nextState) => {
    setSpotifyState((current) => {
      const next = {
        ...current,
        ...nextState,
        playbackStateReceivedAtMs: Date.now(),
      };

      if (nextState.connected && !nextState.error) {
        delete next.error;
      }

      return next;
    });
  }, []);
  const updateResult = (key, value) => {
    if (key === "durationMinutes") setHasManualDurationOverride(value !== "");
    if (key === "movingDurationMinutes") setHasManualMovingDurationOverride(value !== "");
    setResults((current) => ({ ...current, [key]: value }));
  };
  timerWindowRef.current = {
    actualElapsedBeforeRunSeconds,
    elapsedBeforeRunSeconds,
    timerStartedAt,
    timerStatus,
  };
  const recordExternalHeartRateSample = useCallback((sample) => {
    const diagnostics = externalHeartRateDiagnosticsRef.current;
    diagnostics.javascript.receivedSamples += 1;
    const nativeSequence = Number(sample?.nativeSequence);
    if (Number.isInteger(nativeSequence) && nativeSequence > 0) {
      const previousSequence = lastExternalHeartRateNativeSequenceRef.current;
      if (Number.isInteger(previousSequence)) {
        if (nativeSequence > previousSequence + 1) {
          diagnostics.javascript.nativeSequenceGaps += nativeSequence - previousSequence - 1;
        } else if (nativeSequence <= previousSequence) {
          diagnostics.javascript.nativeSequenceOutOfOrder += 1;
        }
      }
      lastExternalHeartRateNativeSequenceRef.current = nativeSequence;
    }
    const beatsPerMinute = Number(sample?.beatsPerMinute);
    const sampledAt = Date.parse(sample?.sampledAt || "");
    const timerWindow = timerWindowRef.current;
    const timerRunStartedAt = Date.parse(timerWindow?.timerStartedAt || "");
    if (
      timerWindow?.timerStatus !== "running" ||
      !Number.isFinite(beatsPerMinute) ||
      beatsPerMinute <= 0 ||
      !Number.isFinite(sampledAt) ||
      !Number.isFinite(timerRunStartedAt)
    ) {
      if (timerWindow?.timerStatus !== "running") diagnostics.javascript.rejectedSamples.timerNotRunning += 1;
      else if (!Number.isFinite(beatsPerMinute) || beatsPerMinute <= 0) diagnostics.javascript.rejectedSamples.invalidBpm += 1;
      else diagnostics.javascript.rejectedSamples.invalidTimestamp += 1;
      return null;
    }

    const recordedSample = {
      beatsPerMinute,
      elapsedSeconds: timerWindow.actualElapsedBeforeRunSeconds + Math.max(
        0,
        (sampledAt - timerRunStartedAt) / 1000
      ),
      sampledAt: new Date(sampledAt).toISOString(),
      ...(sample?.sourceName ? { sourceName: sample.sourceName } : {}),
    };
    externalHeartRateSamplesRef.current.push(recordedSample);
    diagnostics.javascript.acceptedSamples += 1;
    return recordedSample;
  }, []);
  const recordExternalHeartRateDiagnostic = useCallback((event) => {
    const diagnostics = externalHeartRateDiagnosticsRef.current;
    const normalizedEvent = {
      ...event,
      at: event?.at || new Date().toISOString(),
    };
    appendExternalHeartRateDiagnosticEvent(diagnostics, normalizedEvent);

    const intervals = diagnostics.signalInterruptions;
    const activeInterval = intervals.at(-1);
    if (normalizedEvent.type === "stale") {
      if (!activeInterval || activeInterval.endedAt) {
        intervals.push({
          detectedAt: normalizedEvent.at,
          startedAt: normalizedEvent.lastValidAt || normalizedEvent.at,
        });
      }
      return;
    }
    if (
      normalizedEvent.type === "unavailable" ||
      (normalizedEvent.type === "disconnected" && normalizedEvent.source !== "native")
    ) {
      const interval = activeInterval && !activeInterval.endedAt
        ? activeInterval
        : {
            detectedAt: normalizedEvent.at,
            startedAt: normalizedEvent.lastValidAt || normalizedEvent.at,
          };
      if (interval !== activeInterval) intervals.push(interval);
      interval.alertedAt ??= normalizedEvent.at;
      if (normalizedEvent.type === "disconnected") interval.disconnectedAt ??= normalizedEvent.at;
      return;
    }
    if (normalizedEvent.type === "restored") {
      if (activeInterval && !activeInterval.endedAt) {
        activeInterval.restoredAt = normalizedEvent.at;
        activeInterval.endedAt = normalizedEvent.at;
      }
    }
  }, []);
  useEffect(() => {
    const handleVisibilityChange = () => {
      appendExternalHeartRateDiagnosticEvent(externalHeartRateDiagnosticsRef.current, {
        at: new Date().toISOString(),
        type: document.visibilityState === "hidden" ? "appBackgrounded" : "appForegrounded",
      });
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);
  useEffect(() => {
    if (!canUseNativeSpotifyPlayback()) {
      return undefined;
    }

    let disposed = false;
    let listenerHandle;

    void getSpotifyPlaybackState()
      .then((state) => {
        if (!disposed) updateSpotifyState(state);
      })
      .catch((error) => {
        if (!disposed) {
          setSpotifyState((state) => ({
            ...state,
            available: true,
            error: error?.message || "Unable to read Spotify playback state.",
          }));
        }
      });

    void addSpotifyPlaybackListener((state) => {
      if (!disposed) {
        updateSpotifyState(state);
        setSpotifyBusy(false);
      }
    }).then((handle) => {
      listenerHandle = handle;
      if (disposed) void handle.remove();
    });

    return () => {
      disposed = true;
      if (listenerHandle) void listenerHandle.remove();
    };
  }, [updateSpotifyState]);

  async function handleSpotifyPlayback() {
    if (spotifyBusy) return;

    setSpotifyBusy(true);
    try {
      const state = spotifyState.connected
        ? await toggleSpotifyPlayback()
        : await connectSpotifyPlayback();
      updateSpotifyState(state);
    } catch (error) {
      setSpotifyState((state) => ({
        ...state,
        error: error?.message || "Spotify playback control failed.",
      }));
    } finally {
      setSpotifyBusy(false);
    }
  }

  async function handleSpotifySkip(direction) {
    if (spotifyBusy || !spotifyState.connected) return;

    setSpotifyBusy(true);
    try {
      const state = direction === "next"
        ? await skipSpotifyNext()
        : await skipSpotifyPrevious();
      updateSpotifyState(state);
    } catch (error) {
      setSpotifyState((state) => ({
        ...state,
        error: error?.message || "Spotify skip control failed.",
      }));
    } finally {
      setSpotifyBusy(false);
    }
  }
  const getElapsedTimerSeconds = (now = Date.now()) => {
    if (timerStatus !== "running" || !timerStartedAt) {
      return elapsedBeforeRunSeconds;
    }

    return elapsedBeforeRunSeconds + Math.max(
      0,
      Math.floor((now - new Date(timerStartedAt).getTime()) / 1000)
    );
  };
  const getActualElapsedTimerSeconds = (now = Date.now()) => {
    if (timerStatus !== "running" || !timerStartedAt) {
      return actualElapsedBeforeRunSeconds;
    }

    return actualElapsedBeforeRunSeconds + Math.max(
      0,
      (now - new Date(timerStartedAt).getTime()) / 1000
    );
  };
  const closeTimerRunInterval = (now, activeElapsedEndSeconds) => {
    const current = timerRunIntervalsRef.current.current;
    if (!current) return;

    timerRunIntervalsRef.current.entries.push({
      activeElapsedEndSeconds,
      activeElapsedStartSeconds: current.activeElapsedStartSeconds,
      endedAt: new Date(now).toISOString(),
      startedAt: current.startedAt,
    });
    timerRunIntervalsRef.current.current = null;
  };
  const openTimerRunInterval = (now, activeElapsedStartSeconds) => {
    timerRunIntervalsRef.current.current = {
      activeElapsedStartSeconds,
      startedAt: new Date(now).toISOString(),
    };
  };
  const getTimerRunIntervalSnapshot = () => [
    ...timerRunIntervalsRef.current.entries.map((entry) => ({ ...entry })),
  ];
  const elapsedTimerSeconds = getElapsedTimerSeconds(timerNow);
  const isStarted = timerStatus !== "idle";
  const targetMode = getExerciseTargetMode(template.exercise);
  const workoutPhases = useMemo(
    () => getCardioWorkoutPhases(template.prescription),
    [template.prescription]
  );
  const getPhaseExecutionSnapshot = () =>
    phaseExecutionRef.current.entries.map((entry) => ({ ...entry }));
  const startPhaseExecution = (phaseIndex, actualElapsedSeconds, startedAtTimestamp) => {
    if (!Number.isInteger(phaseIndex) || phaseIndex < 0 || phaseIndex >= workoutPhases.length) {
      return;
    }

    const entries = phaseExecutionRef.current.entries;
    const current = entries.at(-1);
    if (current && current.phaseIndex === phaseIndex && current.actualElapsedEndSeconds == null) {
      return;
    }

    entries.push({
      actualElapsedStartSeconds: Math.max(
        0,
        Math.round(actualElapsedSeconds * 1000) / 1000
      ),
      actualStartedAt: startedAtTimestamp,
      phaseIndex,
    });
  };
  const finishPhaseExecution = (actualElapsedSeconds, endedAtTimestamp) => {
    const current = phaseExecutionRef.current.entries.at(-1);
    if (!current || current.actualElapsedEndSeconds != null) return;

    current.actualElapsedEndSeconds = Math.max(
      current.actualElapsedStartSeconds,
      Math.round(actualElapsedSeconds * 1000) / 1000
    );
    current.actualEndedAt = endedAtTimestamp;
  };
  const updateMovingDurationFromExecution = (executions) => {
    if (hasManualMovingDurationOverride) return;

    const segments = workoutPhases.map((phase, phaseIndex) => {
      const execution = executions.find((entry) => entry.phaseIndex === phaseIndex);
      return {
        phaseKind: phase.kind,
        results: execution?.actualElapsedEndSeconds != null
          ? {
            actualDurationSeconds: Math.max(
              0,
              execution.actualElapsedEndSeconds - execution.actualElapsedStartSeconds
            ),
          }
          : {},
      };
    });
    setResults((current) => ({
      ...current,
      movingDurationMinutes: secondsToMinutes(
        getActualCardioMovingDurationSeconds(segments)
      ),
    }));
  };
  const intervalTimerState = useMemo(
    () => getCardioIntervalTimerState(template.prescription, elapsedTimerSeconds),
    [elapsedTimerSeconds, template.prescription]
  );
  const prescribedStageSchedule = useMemo(
    () => getCardioWorkoutStageSchedule(template.prescription),
    [template.prescription]
  );
  const intervalPhase = intervalTimerState.phase;
  const currentStage = prescribedStageSchedule.find(
    (stage) =>
      elapsedTimerSeconds >= stage.elapsedStartSeconds &&
      elapsedTimerSeconds < stage.elapsedEndSeconds
  ) || null;
  const nextMeaningfulAdjustment = getNextMeaningfulCardioAdjustment(
    prescribedStageSchedule,
    currentStage
  );
  const intervalTimerLabel = intervalTimerState.completed
    ? "Interval timer"
    : intervalPhase
      ? `${intervalPhase.label}${
          currentStage?.stageCount > 1
            ? ` · stage ${currentStage.stageIndex + 1} of ${currentStage.stageCount}`
            : ""
        } timer`
      : "Interval timer";
  const intervalTimerColor = intervalPhase?.color || "var(--text-muted)";
  const currentActivity = formatCurrentCardioActivity(
    currentStage ? { ...intervalPhase, target: currentStage.target } : intervalPhase,
    targetMode
  );
  const nextPhase = intervalTimerState.completed
    ? null
    : workoutPhases[intervalTimerState.phaseIndex + 1] || null;
  const nextPhaseActivity = nextPhase
    ? formatCurrentCardioActivity(nextPhase, targetMode)
    : null;
  const nextPhaseCardColor = nextPhase?.color || "#16a34a";
  const prescribedDuration = formatCardioDuration(
    calculateCardioWorkoutDuration(template.prescription)
  );
  const spotifyCompactLabel = spotifyBusy
    ? "Spotify connecting"
    : spotifyState.error
      ? "Spotify needs attention"
      : spotifyState.connected
        ? spotifyState.isPaused
          ? "Spotify paused"
          : "Spotify playing"
        : "Spotify disconnected";
  const spotifyStatusColor = spotifyState.error
    ? "#dc2626"
    : spotifyBusy
      ? "#d6a100"
      : spotifyState.connected && spotifyState.isPaused === false
        ? "#1db954"
        : "var(--text-muted)";
  const canUseSpotifyPlayback = canUseNativeSpotifyPlayback();
  const workoutTimerLabel = timerStatus === "running"
    ? "Running"
    : timerStatus === "paused"
      ? "Paused"
      : "Stopped";
  const liveHeartRateEndAt = new Date(
    new Date(startedAt).getTime() + elapsedTimerSeconds * 1000
  ).toISOString();
  useEffect(() => {
    if (timerStatus !== "running") return undefined;

    setTimerNow(Date.now());
    const intervalId = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [timerStatus]);

  useEffect(() => {
    if (!canUseNativeAppleHealth()) return;

    void startWatchWorkout({ activity: getWatchWorkoutActivity(template.exercise) }).catch(() => {
      // The phone timer remains usable when the paired Watch is unavailable.
    });
  }, [template.exercise]);

  useEffect(() => {
    onActiveChange?.(isStarted);

    return () => onActiveChange?.(false);
  }, [isStarted, onActiveChange]);

  useEffect(() => {
    if (!isStarted) return undefined;

    if (canUseNativeWorkoutIdleTimer()) {
      void setNativeWorkoutAutoLockEnabled(!keepScreenAwake);

      return () => {
        void setNativeWorkoutAutoLockEnabled(true);
      };
    }

    if (!keepScreenAwake) {
      wakeLockRef.current?.release();
      wakeLockRef.current = null;
      return undefined;
    }

    async function requestWakeLock() {
      try {
        if ("wakeLock" in navigator && !wakeLockRef.current) {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        }
      } catch (error) {
        console.error("Wake lock failed:", error);
      }
    }

    void requestWakeLock();

    const handleVisibilityChange = async () => {
      if (
        keepScreenAwake &&
        document.visibilityState === "visible" &&
        "wakeLock" in navigator
      ) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        } catch (error) {
          console.error("Wake lock re-request failed:", error);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      wakeLockRef.current?.release();
      wakeLockRef.current = null;
    };
  }, [isStarted, keepScreenAwake]);

  useEffect(() => {
    if (!startedAt) return;

    const timeline = phaseExecutionRef.current;
    if (timeline.runId !== startedAt) {
      timeline.runId = startedAt;
      timeline.entries = [];
      if (!intervalTimerState.completed && intervalTimerState.phaseIndex < workoutPhases.length) {
        startPhaseExecution(
          intervalTimerState.phaseIndex,
          // The timer and its authoritative run interval begin at startedAt.
          // Do not let the first effect's render delay create a leading gap.
          0,
          startedAt
        );
      }
      return;
    }

    const activeEntry = timeline.entries.at(-1);
    const nextPhaseIndex = intervalTimerState.completed
      ? null
      : intervalTimerState.phaseIndex;

    if (activeEntry?.actualElapsedEndSeconds == null &&
      (nextPhaseIndex == null || activeEntry.phaseIndex !== nextPhaseIndex)) {
      finishPhaseExecution(getActualElapsedTimerSeconds(), new Date().toISOString());
    }

    if (nextPhaseIndex != null &&
      (!activeEntry || activeEntry.phaseIndex !== nextPhaseIndex || activeEntry.actualElapsedEndSeconds != null)) {
      startPhaseExecution(
        nextPhaseIndex,
        getActualElapsedTimerSeconds(),
        new Date().toISOString()
      );
    }
  }, [
    actualElapsedBeforeRunSeconds,
    intervalTimerState.completed,
    intervalTimerState.phaseIndex,
    startedAt,
    timerStatus,
    workoutPhases.length,
  ]);

  useEffect(() => {
    if (!startedAt) {
      intervalTimerPhaseRef.current = null;
      return;
    }

    const phaseKey = intervalTimerState.completed
      ? "complete"
      : intervalPhase
        ? String(intervalTimerState.phaseIndex)
        : "unconfigured";
    const previous = intervalTimerPhaseRef.current;
    const stagePosition = currentStage?.position ?? null;

    if (!previous || previous.runId !== startedAt) {
      intervalTimerPhaseRef.current = { phaseKey, runId: startedAt, stagePosition };
      return;
    }

    if (previous.phaseKey === phaseKey && previous.stagePosition === stagePosition) {
      return;
    }

    const phaseChanged = previous.phaseKey !== phaseKey;
    const meaningfulStageChange =
      previous.stagePosition !== stagePosition && currentStage?.workloadChanges;
    intervalTimerPhaseRef.current = { phaseKey, runId: startedAt, stagePosition };
    // The final phase stops the timer in the same transition. Keep it eligible
    // after that stop, but give workout completion its distinct three-whistle
    // alert instead of the ordinary two-whistle phase-boundary signal.
    if (
      phaseKey !== "unconfigured" &&
      (phaseChanged || meaningfulStageChange) &&
      (timerStatus === "running" || phaseKey === "complete")
    ) {
      void (phaseKey === "complete"
        ? triggerNativeWorkoutCompletionAlert()
        : phaseChanged
          ? triggerNativeIntervalBoundaryAlert()
          : triggerNativeStageBoundaryAlert());
    }
  }, [
    intervalPhase,
    intervalTimerState.completed,
    intervalTimerState.phaseIndex,
    currentStage?.position,
    currentStage?.workloadChanges,
    startedAt,
    timerStatus,
  ]);

  const pauseOrStopTimer = (
    nextStatus,
    { openCompletionDetails = false, openWorkoutControls = false } = {}
  ) => {
    const now = Date.now();
    setElapsedBeforeRunSeconds(getElapsedTimerSeconds(now));
    const actualElapsedSeconds = getActualElapsedTimerSeconds(now);
    closeTimerRunInterval(now, actualElapsedSeconds);
    setActualElapsedBeforeRunSeconds(actualElapsedSeconds);
    setTimerNow(now);
    setTimerStartedAt(null);
    if (nextStatus === "stopped") {
      const stoppedAt = new Date(now).toISOString();
      finishPhaseExecution(actualElapsedSeconds, stoppedAt);
      updateMovingDurationFromExecution(getPhaseExecutionSnapshot());
      setTimerStoppedAt(stoppedAt);
      if (canUseNativeAppleHealth()) {
        void stopWatchWorkout().catch(() => {
          // The phone timer remains usable when the paired Watch is unavailable.
        });
      }
      if (openWorkoutControls) {
        setCompletionDetailsOpen(false);
        setWorkoutControlsOpen(true);
      } else if (openCompletionDetails) {
        setCompletionDetailsOpen(true);
      }
    }
    setTimerStatus(nextStatus);
  };

  const advanceToNextPhase = () => {
    if (!intervalPhase || intervalTimerState.completed) {
      pauseOrStopTimer("stopped", { openWorkoutControls: true });
      return;
    }

    const now = Date.now();
    const nextElapsedSeconds = intervalTimerState.phaseEndSeconds;
    const actualElapsedSeconds = getActualElapsedTimerSeconds(now);
    const timestamp = new Date(now).toISOString();
    const isFinalPhase = intervalTimerState.phaseIndex === workoutPhases.length - 1;

    finishPhaseExecution(actualElapsedSeconds, timestamp);
    setElapsedBeforeRunSeconds(nextElapsedSeconds);
    setActualElapsedBeforeRunSeconds(actualElapsedSeconds);
    setTimerNow(now);
    setTimerStoppedAt(null);

    if (isFinalPhase) {
      closeTimerRunInterval(now, actualElapsedSeconds);
      setTimerStartedAt(null);
      setTimerStoppedAt(timestamp);
      updateMovingDurationFromExecution(getPhaseExecutionSnapshot());
      setTimerStatus("stopped");
      setCompletionDetailsOpen(false);
      setWorkoutControlsOpen(true);
      if (canUseNativeAppleHealth()) {
        void stopWatchWorkout().catch(() => {
          // The phone timer remains usable when the paired Watch is unavailable.
        });
      }
      return;
    }

    startPhaseExecution(intervalTimerState.phaseIndex + 1, actualElapsedSeconds, timestamp);
    setTimerStartedAt(new Date(now).toISOString());
    setTimerStatus("running");
  };

  useEffect(() => {
    if (
      timerStatus !== "running" ||
      !intervalTimerState.completed ||
      workoutPhases.length === 0
    ) {
      return;
    }

    pauseOrStopTimer("stopped", { openWorkoutControls: true });
    // This transition is intentionally driven by the final phase boundary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalTimerState.completed, timerStatus, workoutPhases.length]);

  const resumeTimer = () => {
    const now = new Date();
    openTimerRunInterval(now.getTime(), actualElapsedBeforeRunSeconds);
    setTimerNow(now.getTime());
    setTimerStartedAt(now.toISOString());
    setTimerStatus("running");
  };

  const restartTimer = () => {
    const now = new Date();
    setStartedAt(now.toISOString());
    setElapsedBeforeRunSeconds(0);
    setActualElapsedBeforeRunSeconds(0);
    setTimerNow(now.getTime());
    setTimerStartedAt(now.toISOString());
    setTimerStoppedAt(null);
    setCompletionDetailsOpen(false);
    setConfirmComplete(false);
    externalHeartRateSamplesRef.current = [];
    lastExternalHeartRateNativeSequenceRef.current = null;
    externalHeartRateDiagnosticsRef.current = createExternalHeartRateDiagnostics(now.toISOString());
    phaseExecutionRef.current = { entries: [], runId: null };
    timerRunIntervalsRef.current = {
      current: { activeElapsedStartSeconds: 0, startedAt: now.toISOString() },
      entries: [],
    };
    setTimerStatus("running");
  };

  const endWorkoutWithoutSaving = () => {
    setConfirmExitWorkout(false);
    if (timerStatus === "running") {
      closeTimerRunInterval(Date.now(), getActualElapsedTimerSeconds());
    }

    if (canUseNativeAppleHealth()) {
      void stopWatchWorkout().catch(() => {
        // Ending the phone workout must still work when the Watch is unavailable.
      });
    }

    onEnd?.();
  };

  const completeWorkout = async () => {
    if (isSaving) return;

    setIsSaving(true);
    let heartRateSamples = [...externalHeartRateSamplesRef.current];
    const diagnostics = externalHeartRateDiagnosticsRef.current;
    diagnostics.signalInterruptions.forEach((interval) => {
      if (!interval.endedAt) interval.unresolvedAtCompletion = true;
    });
    let nativeDiagnostics = {};
    try { nativeDiagnostics = await getExternalHeartRateDiagnostics(); } catch {}

    if (canUseNativeAppleHealth()) {
      try {
        await stopWatchWorkout();
      } catch {
        // Continue saving the phone workout when the Watch cannot be reached.
      }
    }

    if (heartRateSamples.length === 0 && canUseNativeAppleHealth() && startedAt) {
      try {
        const heartRateEndAt = timerStoppedAt || new Date().toISOString();
        const result = await getHeartRateSamples({
          endDate: heartRateEndAt,
          startDate: startedAt,
        });
        heartRateSamples = Array.isArray(result.samples) ? result.samples : [];
      } catch {
        // The cardio workout itself remains valid if Apple Health is
        // unavailable or Watch samples have not reached the iPhone yet.
      }
    }

    const normalizedResults = normalizeCardioResults(results);
    const durationSecondsForCalories = hasManualDurationOverride
      ? normalizedResults.durationSeconds
      : getActualElapsedTimerSeconds();
    const calorieEstimate = results.caloriesKilocalories
      ? null
      : estimateCardioCalories({
        averageSpeedMetersPerSecond: normalizedResults.averageSpeedMetersPerSecond,
        bodyWeightEntries,
        durationSeconds: durationSecondsForCalories,
        exercise: template.exercise,
        powerWatts: normalizedResults.powerWatts,
      });
    const resultsForSave = calorieEstimate
      ? {
          ...results,
          caloriesEstimated: true,
          calorieEstimateMethod: calorieEstimate.method,
          caloriesKilocalories: calorieEstimate.kilocalories,
          calorieEstimateMetadata: calorieEstimate.metadata,
        }
      : results;

    await onComplete?.(createCardioWorkoutLog(
      template,
      resultsForSave,
      notes,
      startedAt,
      hasManualDurationOverride
        ? null
        : getActualElapsedTimerSeconds(),
      heartRateSamples,
      {
        actualPhaseExecutions: getPhaseExecutionSnapshot(),
        endedAt: timerStoppedAt || null,
        heartRateEndAt: timerStoppedAt || null,
        heartRateDiagnostics: finishExternalHeartRateDiagnostics(
          externalHeartRateDiagnosticsRef.current,
          { endedAt: timerStoppedAt || new Date().toISOString(), native: nativeDiagnostics }
        ),
        movingDurationIsUserConfirmed: hasManualMovingDurationOverride,
        recoveryPosture,
        subjectiveFeedback,
        timerRunIntervals: getTimerRunIntervalSnapshot(),
      }
    ));
  };

  return (
    <section
      className={`cardio-workout-detail${
        companionMode ? " cardio-companion-workout" : ""
      }`}
    >
      <header
        className="cardio-workout-session__header"
        style={{
          background: "var(--surface)",
          borderBottom: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          margin: "-20px -20px 0",
          padding: "20px",
          position: "sticky",
          top: 0,
          zIndex: 10,
        }}
      >
        <div
          className="cardio-workout-session__title-row"
          style={{
            alignItems: "center",
            display: "grid",
            gap: "6px",
            gridTemplateColumns: "32px minmax(0, 1fr) 44px",
            justifyItems: "center",
            marginInline: "-8px",
            order: 3,
          }}
        >
          <span />
          <button
            aria-label={`Open workout controls: ${template.name}`}
            className="cardio-workout-session__name"
            onClick={() => setWorkoutControlsOpen(true)}
            style={{
              alignItems: "center",
              background: timerStatus === "paused" ? "var(--text-h)" : "transparent",
              border: timerStatus === "paused" ? "1px solid var(--text-h)" : "none",
              borderRadius: timerStatus === "paused" ? "999px" : 0,
              color: timerStatus === "paused" ? "var(--surface-raised)" : "var(--text-h)",
              display: "inline-flex",
              fontSize: timerStatus === "paused" ? "clamp(15px, 4.6vw, 18px)" : "20px",
              fontWeight: timerStatus === "paused" ? 900 : "bold",
              gap: "6px",
              justifyContent: "center",
              lineHeight: 1.15,
              maxWidth: "100%",
              minWidth: 0,
              overflow: "hidden",
              padding: timerStatus === "paused" ? "5px 10px" : "0 6px",
              textAlign: "center",
              textOverflow: "ellipsis",
              transition: "background 160ms ease, border-color 160ms ease, color 160ms ease",
              whiteSpace: "nowrap",
              width: "100%",
            }}
            title={template.name}
            type="button"
          >
            {timerStatus === "paused" && <Pause aria-hidden="true" size={16} />}
            <span
              style={{
                display: "block",
                flex: "1 1 0",
                maxWidth: "100%",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {template.name}
            </span>
          </button>
          <button
            aria-label={`Open workout controls: ${template.name}`}
            className="cardio-workout-session__controls-button"
            onClick={() => setWorkoutControlsOpen(true)}
            title="Workout controls"
            type="button"
            style={{
              alignItems: "center",
              background: "var(--surface-raised)",
              border: "1px solid var(--border)",
              borderRadius: "999px",
              color: "var(--text)",
              display: "inline-flex",
              height: "44px",
              justifyContent: "center",
              padding: 0,
              width: "44px",
            }}
          >
            <SlidersHorizontal size={21} />
          </button>
        </div>
        <div
          className="cardio-workout-session__subtitle"
          style={{
            color: "var(--text-muted)",
            fontSize: "12px",
            marginTop: "6px",
            order: 4,
            textAlign: "center",
          }}
        >
          {[
            template.exercise.name,
            getCardioWorkoutFormatLabel(template.format),
            prescribedDuration ? `${prescribedDuration} prescribed` : null,
          ].filter(Boolean).join(" · ")}
        </div>
        <div
            className="cardio-workout-session__timer-row"
            style={{
              alignItems: "center",
              display: "flex",
              gap: "6px",
              justifyContent: "center",
              marginTop: "10px",
              order: 1,
            }}
          >
            <div
              aria-label="Workout timer controls"
              className="cardio-workout-session__timer-controls"
              style={{
                alignItems: "center",
                background: timerStatus === "paused"
                  ? "color-mix(in srgb, var(--accent) 14%, var(--surface-raised))"
                  : timerStatus === "running"
                    ? "var(--warning-bg, rgba(255, 193, 7, .18))"
                    : "var(--surface-raised)",
                border: timerStatus === "paused"
                  ? "1px solid var(--accent)"
                  : timerStatus === "running"
                    ? "1px solid #d6a100"
                    : "1px solid var(--border)",
                borderRadius: "999px",
                color: "var(--text)",
                display: "inline-flex",
                minHeight: "44px",
                overflow: "hidden",
                padding: "2px",
              }}
            >
              <div
                aria-label={`${workoutTimerLabel}, ${formatWorkoutTimer(elapsedTimerSeconds)}`}
                style={{
                  alignItems: "center",
                  display: "inline-flex",
                  fontSize: "13px",
                  fontWeight: 700,
                  gap: "6px",
                  minHeight: "40px",
                  padding: "3px 5px",
                }}
              >
                <Timer aria-hidden="true" size={21} strokeWidth={2.25} />
                <span
                  style={{
                    display: "grid",
                    lineHeight: 1.05,
                    minWidth: "45px",
                  }}
                >
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 800,
                      letterSpacing: ".02em",
                      textTransform: "uppercase",
                    }}
                  >
                    {workoutTimerLabel}
                  </span>
                  <span style={{ fontSize: "13px", fontVariantNumeric: "tabular-nums" }}>
                    {formatWorkoutTimer(elapsedTimerSeconds)}
                  </span>
                </span>
              </div>
              <button
                aria-label={timerStatus === "running" ? "Pause workout timer" : "Resume workout timer"}
                onClick={() => {
                  if (timerStatus === "running") {
                    pauseOrStopTimer("paused");
                  } else if (timerStatus === "paused") {
                    resumeTimer();
                  } else {
                    restartTimer();
                  }
                }}
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  color: "inherit",
                  display: "inline-flex",
                  height: "40px",
                  justifyContent: "center",
                  padding: "4px",
                  width: "40px",
                }}
                type="button"
              >
                {timerStatus === "running" ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                aria-label="Reset workout timer"
                onClick={restartTimer}
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  color: "inherit",
                  display: "inline-flex",
                  height: "40px",
                  justifyContent: "center",
                  padding: "4px",
                  width: "40px",
                }}
                type="button"
              >
                <RotateCcw size={15} />
              </button>
            </div>
            {canUseSpotifyPlayback && (
              <div
              aria-label="Spotify playback controls"
              className="cardio-workout-session__spotify-controls"
              style={{
                alignItems: "center",
                background: spotifyControlsOpen
                  ? "color-mix(in srgb, #1db954 12%, var(--surface-raised))"
                  : "var(--surface-raised)",
                border: "1px solid var(--border)",
                borderRadius: "999px",
                color: "var(--text)",
                display: "inline-flex",
                minHeight: "44px",
                overflow: "hidden",
                padding: "2px",
                position: "relative",
              }}
            >
              <button
                aria-expanded={spotifyControlsOpen}
                aria-label={`${spotifyCompactLabel}. ${
                  spotifyControlsOpen
                    ? "Collapse Spotify controls"
                    : "Show Spotify controls"
                }`}
                onClick={() => setSpotifyControlsOpen((current) => !current)}
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  color: "inherit",
                  display: "inline-flex",
                  height: "40px",
                  justifyContent: "center",
                  padding: "4px",
                  position: "relative",
                  width: "40px",
                }}
                title={spotifyCompactLabel}
                type="button"
              >
                <span
                  style={{
                    display: "inline-flex",
                    height: "21px",
                    position: "relative",
                    width: "21px",
                  }}
                >
                  <SpotifyIcon size={21} />
                  <span
                    aria-hidden="true"
                    style={{
                      background: spotifyStatusColor,
                      border: "2px solid var(--surface-raised)",
                      borderRadius: "999px",
                      bottom: "-3px",
                      height: "8px",
                      position: "absolute",
                      right: "-3px",
                      width: "8px",
                    }}
                  />
                </span>
              </button>
              {!spotifyControlsOpen && (
                <div
                  style={{
                    alignItems: "center",
                    display: "inline-flex",
                    gap: "1px",
                  }}
                >
                  <button
                    aria-label="Previous Spotify track"
                    disabled={
                      spotifyBusy ||
                      !spotifyState.connected ||
                      !spotifyState.canSkipPrevious
                    }
                    onClick={() => void handleSpotifySkip("previous")}
                    style={{
                      alignItems: "center",
                      background: "transparent",
                      border: 0,
                      color: "inherit",
                      display: "inline-flex",
                      height: "40px",
                      justifyContent: "center",
                      opacity:
                        spotifyBusy ||
                        !spotifyState.connected ||
                        !spotifyState.canSkipPrevious
                          ? 0.38
                          : 1,
                      padding: "4px",
                      width: "40px",
                    }}
                    type="button"
                  >
                    <SkipBack size={15} />
                  </button>
                  <button
                    aria-label={
                      spotifyState.connected
                        ? spotifyState.isPaused
                          ? "Resume Spotify"
                          : "Pause Spotify"
                        : "Connect Spotify"
                    }
                    disabled={spotifyBusy}
                    onClick={() => void handleSpotifyPlayback()}
                    style={{
                      alignItems: "center",
                      background: "transparent",
                      border: 0,
                      color: "inherit",
                      display: "inline-flex",
                      height: "40px",
                      justifyContent: "center",
                      opacity: spotifyBusy ? 0.38 : 1,
                      padding: "4px",
                      width: "40px",
                    }}
                    type="button"
                  >
                    {spotifyState.connected && spotifyState.isPaused === false ? (
                      <Pause size={16} />
                    ) : (
                      <Play size={16} />
                    )}
                  </button>
                  <button
                    aria-label="Next Spotify track"
                    disabled={
                      spotifyBusy ||
                      !spotifyState.connected ||
                      !spotifyState.canSkipNext
                    }
                    onClick={() => void handleSpotifySkip("next")}
                    style={{
                      alignItems: "center",
                      background: "transparent",
                      border: 0,
                      color: "inherit",
                      display: "inline-flex",
                      height: "40px",
                      justifyContent: "center",
                      opacity:
                        spotifyBusy ||
                        !spotifyState.connected ||
                        !spotifyState.canSkipNext
                          ? 0.38
                          : 1,
                      padding: "4px",
                      width: "40px",
                    }}
                    type="button"
                  >
                    <SkipForward size={15} />
                  </button>
                </div>
              )}
              {!spotifyControlsOpen && (
                <div
                  style={{
                    bottom: "3px",
                    left: "12px",
                    pointerEvents: "none",
                    position: "absolute",
                    right: "12px",
                  }}
                >
                  <CardioSpotifyTrackProgress compact spotifyState={spotifyState} />
                </div>
              )}
              </div>
            )}
          </div>
        {canUseSpotifyPlayback && spotifyControlsOpen && (
          <div style={{ order: 2 }}>
            <CardioSpotifyExpandedControls
              busy={spotifyBusy}
              onPlayback={handleSpotifyPlayback}
              onSkip={handleSpotifySkip}
              spotifyState={spotifyState}
            />
          </div>
        )}
      </header>

      <>
          <CardioPhaseRibbon
            completed={intervalTimerState.completed}
            phaseIndex={intervalTimerState.phaseIndex}
            phases={workoutPhases}
            timerStatus={timerStatus}
            workoutFormat={template.format}
          />
          <div
            aria-live="polite"
            className="app-section-card cardio-workout-timer"
            style={{ "--interval-phase-color": intervalTimerColor }}
          >
            <div className="cardio-workout-timer__phase-details">
              <span>{intervalTimerLabel}</span>
              <div className="cardio-workout-timer__countdown-row">
                <strong>{formatWorkoutTimer(intervalTimerState.remainingSeconds)}</strong>
                <button
                  className="app-secondary-action"
                  disabled={
                    timerStatus !== "running" ||
                    (!intervalPhase && !intervalTimerState.completed)
                  }
                  onClick={advanceToNextPhase}
                  type="button"
                >
                  <SkipForward size={16} /> Next
                </button>
              </div>
              <CardioPhaseActivityDescription>
                {currentActivity}
              </CardioPhaseActivityDescription>
            </div>
          </div>
          <div
            aria-live="polite"
            className="app-section-card cardio-next-phase-card"
            style={{ "--next-phase-color": nextPhaseCardColor }}
          >
            {nextMeaningfulAdjustment ? (
              <>
                <span className="cardio-next-phase-card__eyebrow">Next adjustment</span>
                <strong>{nextMeaningfulAdjustment.parentPhaseLabel}</strong>
                <span className="cardio-next-phase-card__prescription">
                  {formatCurrentCardioActivity(
                    { target: nextMeaningfulAdjustment.target },
                    targetMode
                  )}
                  {` · in ${formatWorkoutTimer(
                    Math.max(
                      0,
                      nextMeaningfulAdjustment.elapsedStartSeconds - elapsedTimerSeconds
                    )
                  )}`}
                </span>
              </>
            ) : nextPhase ? (
              <>
                <span className="cardio-next-phase-card__eyebrow">Next phase</span>
                <strong>{nextPhase.label}</strong>
                <span className="cardio-next-phase-card__prescription">
                  {nextPhaseActivity}
                  {nextPhase.durationSeconds
                    ? ` · ${formatCardioDuration(nextPhase.durationSeconds)}`
                    : ""}
                </span>
              </>
            ) : (
              <>
                <span className="cardio-next-phase-card__eyebrow">Workout complete</span>
                <strong>Final phase</strong>
                <span className="cardio-next-phase-card__prescription">
                  No further prescribed phases
                </span>
              </>
            )}
          </div>
          {canUseNativeExternalHeartRate() && (
            <ExternalHeartRateSessionDisplay
              onDiagnostic={recordExternalHeartRateDiagnostic}
              onSample={recordExternalHeartRateSample}
              phases={getCardioWorkoutPhases(template.prescription)}
              startedAt={startedAt}
              timerStatus={timerStatus}
              timelineEndAt={liveHeartRateEndAt}
            />
          )}
          {completionDetailsOpen && (
          <div className="app-section-card" style={{ display: "grid", gap: "14px" }}>
            <div>
              <h2 style={{ fontSize: "17px", margin: 0 }}>Completion details</h2>
              <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: "4px 0 0" }}>
                Planned values are prefilled from this workout&apos;s prescription. Edit them to reflect what you actually did.
              </p>
            </div>
            <div className="cardio-field-grid">
              <NumericField label="Manual duration override (minutes)" onChange={(value) => updateResult("durationMinutes", value)} value={results.durationMinutes} />
              <NumericField label="Moving time (minutes)" onChange={(value) => updateResult("movingDurationMinutes", value)} value={results.movingDurationMinutes} />
              <NumericField label="Distance (miles)" onChange={(value) => updateResult("distanceMiles", value)} value={results.distanceMiles} />
              <NumericField label="Average speed (mph)" onChange={(value) => updateResult("averageSpeedMph", value)} value={results.averageSpeedMph} />
              <NumericField label="Maximum speed (mph)" onChange={(value) => updateResult("maxSpeedMph", value)} value={results.maxSpeedMph} />
              <NumericField label="Minimum moving speed (mph)" onChange={(value) => updateResult("minimumMovingSpeedMph", value)} value={results.minimumMovingSpeedMph} />
              <NumericField label="Power (watts)" onChange={(value) => updateResult("powerWatts", value)} value={results.powerWatts} />
              <NumericField label="Cadence (RPM)" onChange={(value) => updateResult("cadenceRpm", value)} value={results.cadenceRpm} />
              <NumericField label="Incline / grade (%)" onChange={(value) => updateResult("gradePercent", value)} value={results.gradePercent} />
              <NumericField label="Resistance" onChange={(value) => updateResult("resistance", value)} value={results.resistance} />
              <NumericField label="Calories" onChange={(value) => updateResult("caloriesKilocalories", value)} value={results.caloriesKilocalories} />
              <NumericField label="Elevation gained (feet)" onChange={(value) => updateResult("elevationGainFeet", value)} value={results.elevationGainFeet} />
              <NumericField label="Elevation lost (feet)" onChange={(value) => updateResult("elevationLossFeet", value)} value={results.elevationLossFeet} />
              <Field label="Location">
                <select onChange={(event) => updateResult("location", event.target.value)} value={results.location}>
                  <option value="">Not specified</option>
                  <option value="indoor">Indoor</option>
                  <option value="outdoor">Outdoor</option>
                </select>
              </Field>
            </div>
            {workoutPhases.some((phase) => phase.kind === "rest") && (
              <Field label="Passive recovery posture">
                <select
                  onChange={(event) => setRecoveryPosture(event.target.value)}
                  value={recoveryPosture}
                >
                  <option value="unknown">Unknown</option>
                  <option value="supine">Supine</option>
                  <option value="seated">Seated</option>
                  <option value="standing">Standing</option>
                  <option value="mixed">Mixed</option>
                </select>
              </Field>
            )}
            <div style={{ display: "grid", gap: "10px" }}>
              <div>
                <h3 style={{ fontSize: "15px", margin: 0 }}>Subjective feedback</h3>
                <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: "4px 0 0" }}>
                  Optional ratings help compare effort across sessions.
                </p>
              </div>
              <div className="cardio-field-grid">
                <NumericField
                  label="Cardiovascular RPE (0–10)"
                  max="10"
                  onChange={(value) => setSubjectiveFeedback((current) => ({
                    ...current,
                    cardiovascularRpe: value,
                  }))}
                  step="0.5"
                  value={subjectiveFeedback.cardiovascularRpe}
                />
                <NumericField
                  label="Lower-body fatigue (0–10)"
                  max="10"
                  onChange={(value) => setSubjectiveFeedback((current) => ({
                    ...current,
                    lowerBodyFatigue: value,
                  }))}
                  step="0.5"
                  value={subjectiveFeedback.lowerBodyFatigue}
                />
                <Field label="Talk test">
                  <select
                    onChange={(event) => setSubjectiveFeedback((current) => ({
                      ...current,
                      talkTest: event.target.value,
                    }))}
                    value={subjectiveFeedback.talkTest}
                  >
                    <option value="">Not recorded</option>
                    <option value="normalConversation">Normal conversation</option>
                    <option value="occasionalPauses">Occasional pauses</option>
                    <option value="shortSentences">Short sentences</option>
                    <option value="fewWordsOnly">Few words only</option>
                  </select>
                </Field>
              </div>
              <Field label="Feedback notes">
                <textarea
                  onChange={(event) => setSubjectiveFeedback((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))}
                  rows="3"
                  value={subjectiveFeedback.notes}
                />
              </Field>
            </div>
            <Field label="Session notes">
              <textarea onChange={(event) => setNotes(event.target.value)} rows="3" value={notes} />
            </Field>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", justifyContent: "flex-end" }}>
              <button
                className="app-secondary-action"
                onClick={() => setCompletionDetailsOpen(false)}
                type="button"
              >
                Back to workout
              </button>
              <button
                className="app-primary-action"
                disabled={isSaving}
                onClick={() => setConfirmComplete(true)}
                type="button"
              >
                <Save size={17} /> Complete and save workout
              </button>
            </div>
          </div>
          )}
          {!completionDetailsOpen && timerStatus === "stopped" && (
            <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: 0 }}>
              Use Workout controls to review completion details and save this workout.
            </p>
          )}
      </>

      {workoutControlsOpen && createPortal(
        <div
          aria-label="Workout controls"
          aria-modal="true"
          onClick={() => setWorkoutControlsOpen(false)}
          role="dialog"
          style={{
            background: "rgba(0,0,0,.45)",
            boxSizing: "border-box",
            inset: 0,
            position: "fixed",
            zIndex: 2200,
          }}
        >
          <div
            className="cardio-workout-actions-sheet"
            onClick={(event) => event.stopPropagation()}
            style={{
              background: "var(--surface-raised)",
              borderRadius: "18px 18px 0 0",
              bottom: 0,
              boxShadow: "0 -8px 28px rgba(0,0,0,.22)",
              boxSizing: "border-box",
              display: "grid",
              gap: "12px",
              left: "env(safe-area-inset-left)",
              margin: "0 auto",
              maxWidth: "520px",
              maxHeight: "calc(100dvh - 12px)",
              minWidth: 0,
              overflowX: "hidden",
              overflowY: "auto",
              padding: "16px 16px calc(16px + env(safe-area-inset-bottom))",
              position: "absolute",
              right: "env(safe-area-inset-right)",
              width: "auto",
            }}
          >
            <div style={{ alignItems: "center", display: "flex", gap: "12px", justifyContent: "space-between", minWidth: 0 }}>
              <div style={{ flex: "1 1 0", minWidth: 0, overflow: "hidden", width: 0 }}>
                <h2
                  style={{
                    fontSize: "18px",
                    lineHeight: 1.15,
                    margin: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {template.name}
                </h2>
                <div style={{ color: "var(--text-muted)", fontSize: "12px", marginTop: "3px" }}>
                  Workout controls
                </div>
              </div>
              <button
                aria-label="Close workout controls"
                onClick={() => setWorkoutControlsOpen(false)}
                title="Close workout controls"
                style={{
                  alignItems: "center",
                  background: "var(--surface-raised)",
                  border: "1px solid var(--border)",
                  borderRadius: "999px",
                  color: "var(--text)",
                  display: "inline-flex",
                  flex: "0 0 36px",
                  height: "36px",
                  justifyContent: "center",
                  lineHeight: 1,
                  padding: 0,
                  width: "36px",
                }}
                type="button"
              >
                <X size={18} />
              </button>
            </div>

            <button
              onClick={() => setKeepScreenAwake((value) => !value)}
              type="button"
              style={{
                alignItems: "center",
                background: "var(--surface-muted)",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                color: "var(--text)",
                display: "flex",
                fontSize: "15px",
                fontWeight: 700,
                justifyContent: "space-between",
                minHeight: "44px",
                padding: "10px 12px",
                textAlign: "left",
              }}
            >
              <span>Auto-Lock</span>
              <span>{keepScreenAwake ? "Off" : "On"}</span>
            </button>

            <button
              onClick={() => {
                setWorkoutControlsOpen(false);
                void triggerNativeWarningHaptic();
                setConfirmExitWorkout(true);
              }}
              type="button"
              style={{
                alignItems: "center",
                background: "var(--danger-bg)",
                border: "1px solid #c66",
                borderRadius: "8px",
                color: "var(--danger-text)",
                display: "flex",
                fontSize: "15px",
                fontWeight: 700,
                justifyContent: "space-between",
                minHeight: "44px",
                padding: "10px 12px",
                textAlign: "left",
              }}
            >
              <span>End Workout</span>
              <AlertTriangle size={18} />
            </button>

            <button
              disabled={isSaving || timerStatus !== "stopped"}
              onClick={() => {
                setWorkoutControlsOpen(false);
                setCompletionDetailsOpen(true);
              }}
              type="button"
              style={{
                alignItems: "center",
                background: "color-mix(in srgb, #4caf50 16%, var(--surface-muted))",
                border: "3px solid #4caf50",
                borderRadius: "8px",
                color: "var(--text)",
                cursor: isSaving || timerStatus !== "stopped" ? "not-allowed" : "pointer",
                display: "flex",
                fontSize: "15px",
                fontWeight: 800,
                justifyContent: "space-between",
                minHeight: "44px",
                opacity: isSaving || timerStatus !== "stopped" ? 0.5 : 1,
                padding: "10px 12px",
                textAlign: "left",
              }}
            >
              <span>{isSaving ? "Saving workout…" : "Complete and save workout"}</span>
              <Save size={18} />
            </button>
          </div>
        </div>,
        document.body
      )}

      {confirmExitWorkout && createPortal(
        <div
          aria-label="End workout confirmation"
          aria-modal="true"
          role="dialog"
          style={{
            alignItems: "center",
            background: "rgba(0,0,0,.45)",
            display: "flex",
            inset: 0,
            justifyContent: "center",
            padding: "16px",
            position: "fixed",
            zIndex: 2300,
          }}
        >
          <div style={{ background: "var(--danger-bg)", border: "2px solid #c66", borderRadius: "12px", boxShadow: "0 0 20px rgba(0,0,0,.35)", color: "var(--danger-text)", maxWidth: "320px", padding: "20px", width: "100%" }}>
            <div style={{ alignItems: "center", display: "flex", fontWeight: 700, gap: "8px", marginBottom: "12px" }}>
              <AlertTriangle size={22} />
              <span>End Workout?</span>
            </div>
            <p style={{ margin: "0 0 16px" }}>Any entered info will be lost.</p>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmExitWorkout(false)} type="button">Cancel</button>
              <button onClick={endWorkoutWithoutSaving} type="button">End workout</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {confirmComplete && createPortal(
        <div
          aria-label="Complete workout confirmation"
          aria-modal="true"
          role="dialog"
          style={{
            alignItems: "center",
            background: "rgba(0,0,0,.45)",
            display: "flex",
            inset: 0,
            justifyContent: "center",
            padding: "16px",
            position: "fixed",
            zIndex: 2300,
          }}
        >
          <div style={{ background: "var(--success-bg)", border: "2px solid #5aa469", borderRadius: "12px", boxShadow: "0 0 20px rgba(0,0,0,.35)", color: "var(--success-text)", maxWidth: "320px", padding: "20px", width: "100%" }}>
            <div style={{ alignItems: "center", display: "flex", fontWeight: 700, gap: "8px", marginBottom: "12px" }}>
              <Check size={22} />
              <span>Complete Workout?</span>
            </div>
            <p style={{ margin: "0 0 16px" }}>Save the workout and its completion details?</p>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button disabled={isSaving} onClick={() => setConfirmComplete(false)} type="button">Cancel</button>
              <button disabled={isSaving} onClick={completeWorkout} type="button">
                {isSaving ? "Saving…" : "Complete workout"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}

export function CompletedCardioWorkoutSheet({
  bodyWeightEntries = [],
  onClose,
  workout,
  zIndex = 2200,
}) {
  const [exportStatus, setExportStatus] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  if (!workout) {
    return null;
  }

  const exportWorkout = async () => {
    if (isExporting) return;

    setIsExporting(true);
    setExportStatus("");
    try {
      const result = await exportJsonFile({
        fileName: getCardioWorkoutExportFilename(workout),
        payload: createCardioWorkoutExport(workout, new Date(), {
          latestBodyWeightMeasurement: getLatestBodyWeightMeasurement(
            bodyWeightEntries
          ),
        }),
        title: "Export cardio workout JSON",
      });
      setExportStatus(
        result === "shared"
          ? "JSON ready. Choose Save to Files or an app to share it."
          : "JSON file downloaded."
      );
    } catch (error) {
      console.error("Cardio workout JSON export failed:", error);
      setExportStatus("JSON export did not complete. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const results = workout.results || {};
  const targetMode = getExerciseTargetMode(workout.exercise);
  const heartRate = results.heartRate || null;
  const coolDownHeartRate = results.coolDownHeartRate || null;
  const heartRateTimelineSamples = [
    ...(Array.isArray(heartRate?.samples) ? heartRate.samples : []),
    ...(Array.isArray(coolDownHeartRate?.samples) ? coolDownHeartRate.samples : []),
  ].sort((left, right) => String(left.sampledAt).localeCompare(String(right.sampledAt)));
  const heartRateSources = [...new Set(
    heartRateTimelineSamples.map((sample) => sample.sourceName).filter(Boolean)
  )];
  const heartRateSummary = formatHeartRateSummary(heartRate);
  const coolDownHeartRateSummary = formatCoolDownHeartRateSummary(coolDownHeartRate);
  const formatSplit = (split, targetDistanceMiles) => {
    const distanceLabel = targetDistanceMiles === 0.5 ? "½ mi" : "1 mi";
    const label = split?.isPartial
      ? `Partial ${Number(split.distanceMiles).toFixed(2)} mi`
      : `${distanceLabel} ${split.splitNumber}`;
    return `${label}: ${formatPacePerMile(split?.paceSecondsPerMile)}`;
  };
  const selectedSplitDistanceMiles = results.splitDistanceMiles ||
    results.splits?.[0]?.targetDistanceMiles || results.splits?.[0]?.distanceMiles;
  const resultDetails = [
    ["Duration", formatCardioDuration(results.durationSeconds)],
    ["Moving time", formatCardioDuration(results.movingDurationSeconds)],
    [
      "Distance",
      results.distanceMeters ? `${metersToMiles(results.distanceMeters)} mi` : null,
    ],
    [
      "Average speed",
      results.averageSpeedMetersPerSecond
        ? `${metersPerSecondToMph(results.averageSpeedMetersPerSecond)} mph`
        : null,
    ],
    ["Average pace", formatPacePerMile(results.averagePaceSecondsPerMile)],
    [
      "Splits",
      Array.isArray(results.splits) && results.splits.length > 0
        ? [
          ...results.splits.map((split) => formatSplit(split, selectedSplitDistanceMiles)),
          ...(selectedSplitDistanceMiles === 0.5 && Array.isArray(results.mileSplits)
            ? results.mileSplits.map((split) => formatSplit(split, 1))
            : []),
        ].join(" · ")
        : null,
    ],
    [
      "Maximum speed",
      results.maxSpeedMetersPerSecond
        ? `${metersPerSecondToMph(results.maxSpeedMetersPerSecond)} mph`
        : null,
    ],
    [
      "Minimum moving speed",
      results.minimumMovingSpeedMetersPerSecond
        ? `${metersPerSecondToMph(results.minimumMovingSpeedMetersPerSecond)} mph`
        : null,
    ],
    ["Power", results.powerWatts ? `${results.powerWatts} W` : null],
    ["Cadence", results.cadenceRpm ? `${results.cadenceRpm} RPM` : null],
    ["Incline / grade", results.gradePercent != null ? `${results.gradePercent}%` : null],
    ["Resistance", results.resistance != null ? String(results.resistance) : null],
    [results.caloriesEstimated ? "Estimated calories" : "Calories", results.caloriesKilocalories ? `${results.caloriesKilocalories} cal` : null],
    ["Calorie basis", results.caloriesEstimated ? results.calorieEstimateMethod : null],
    [
      "Elevation gained",
      results.elevationGainMeters != null
        ? `${metersToFeet(results.elevationGainMeters)} ft`
        : null,
    ],
    [
      "Elevation lost",
      results.elevationLossMeters != null
        ? `${metersToFeet(results.elevationLossMeters)} ft`
        : null,
    ],
    ["Location", results.location ? `${results.location[0].toUpperCase()}${results.location.slice(1)}` : null],
    ["Heart rate", heartRateSummary],
    ["Heart-rate source", heartRateSources.join(", ") || null],
  ].filter(([, value]) => value);
  const completedAt = new Date(workout.completedAt || workout.completed_at);

  return (
    <div
      aria-label="Completed cardio workout details"
      aria-modal="true"
      className="completed-cardio-workout-sheet__backdrop"
      onClick={onClose}
      role="dialog"
      style={{
        alignItems: "flex-end",
        background: "rgba(0,0,0,.45)",
        display: "flex",
        inset: 0,
        justifyContent: "center",
        position: "fixed",
        zIndex,
      }}
    >
      <div
        className="completed-cardio-workout-sheet"
        onClick={(event) => event.stopPropagation()}
        style={{
          background: "var(--surface-raised)",
          borderRadius: "18px 18px 0 0",
          boxShadow: "0 -8px 28px rgba(0,0,0,.22)",
          boxSizing: "border-box",
          display: "grid",
          gap: "14px",
          maxHeight: "76vh",
          maxWidth: "560px",
          overflowY: "auto",
          padding: "16px 16px calc(16px + env(safe-area-inset-bottom))",
          width: "100%",
        }}
      >
        <div
          className="completed-cardio-workout-sheet__header"
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <div className="completed-cardio-workout-sheet__header-copy" style={{ minWidth: 0 }}>
            <h2
              className="completed-cardio-workout-sheet__title"
              style={{
                alignItems: "center",
                display: "flex",
                fontSize: "18px",
                gap: "8px",
                lineHeight: 1.15,
                margin: 0,
              }}
            >
              <img
                alt=""
                aria-hidden="true"
                src="/cardio-workouts-icon.png"
                style={{ height: "25px", objectFit: "contain", width: "25px" }}
              />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {workout.templateName || workout.exercise?.name || "Cardio workout"}
              </span>
            </h2>
            <div
              className="completed-cardio-workout-sheet__subtitle"
              style={{
                color: "var(--text-muted)",
                fontSize: "12px",
                marginTop: "3px",
              }}
            >
              {Number.isFinite(completedAt.getTime())
                ? completedAt.toLocaleString()
                : "Completed cardio workout"}
              {workout.exercise?.name ? ` · ${workout.exercise.name}` : ""}
              {workout.format ? ` · ${getCardioWorkoutFormatLabel(workout.format)}` : ""}
            </div>
          </div>
          <div
            className="completed-cardio-workout-sheet__actions"
            style={{ alignItems: "center", display: "flex", gap: "8px" }}
          >
            <button
              className="app-secondary-action completed-cardio-workout-sheet__export"
              disabled={isExporting}
              onClick={exportWorkout}
              style={{ minHeight: "36px", padding: "6px 10px" }}
              type="button"
            >
              <Download size={15} />
              <span>{isExporting ? "Exporting…" : "Export JSON"}</span>
            </button>
            <button
              aria-label="Close completed cardio workout details"
              onClick={onClose}
              style={{
                alignItems: "center",
                display: "inline-flex",
                justifyContent: "center",
                minHeight: "36px",
                minWidth: "36px",
                padding: 0,
              }}
              type="button"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {exportStatus && (
          <div
            aria-live="polite"
            className="completed-cardio-workout-sheet__export-status"
            style={{ color: "var(--text-muted)", fontSize: "13px" }}
          >
            {exportStatus}
          </div>
        )}

        <div
          className="completed-cardio-workout-sheet__prescription"
          style={{
            background: "var(--surface-muted)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            color: "var(--text-muted)",
            fontSize: "13px",
            padding: "10px",
          }}
        >
          <strong style={{ color: "var(--text-h)" }}>Prescription</strong>
          <div style={{ marginTop: "4px" }}>
            {getCardioWorkoutSummary(workout)}
          </div>
        </div>

        <div
          className="cardio-preview completed-cardio-workout-sheet__timeline"
          style={{
            background: "var(--surface-muted)",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            display: "grid",
            gap: "10px",
            padding: "10px",
          }}
        >
          <strong>Prescription timeline</strong>
          <CardioWorkoutPreview
            mode={targetMode}
            prescription={workout.prescription}
          />
        </div>

        <div className="completed-cardio-workout-sheet__details">
          <strong>Completed details</strong>
          {resultDetails.length > 0 ? (
            <div
              className="completed-cardio-workout-sheet__metrics"
              style={{
                display: "grid",
                gap: "8px",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                marginTop: "8px",
              }}
            >
              {resultDetails.map(([label, value]) => (
                <div
                  className="completed-cardio-workout-sheet__metric"
                  key={label}
                  style={{
                    background: "var(--surface-muted)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    display: "grid",
                    gap: "3px",
                    padding: "10px",
                  }}
                >
                  <span style={{ color: "var(--text-muted)", fontSize: "11px" }}>
                    {label}
                  </span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: "var(--text-muted)", fontSize: "13px", marginTop: "5px" }}>
              Completed; no optional results were recorded.
            </div>
          )}
        </div>

        {heartRateTimelineSamples.length > 0 && !workout.outdoor && (
          <WorkoutHeartRateTimeline
            coolDown={coolDownHeartRate}
            endAt={coolDownHeartRate?.endedAt || workout.completedAt || workout.completed_at}
            phases={getCardioWorkoutPhases(workout.prescription)}
            samples={heartRateTimelineSamples}
            startedAt={workout.startedAt || workout.started_at}
          />
        )}

        {workout.outdoor && <OutdoorWorkoutAnalysis workout={workout} />}

        {coolDownHeartRateSummary && (
          <div className="completed-cardio-workout-sheet__cooldown">
            <strong>Cool down heart rate</strong>
            <div
              style={{
                background: "var(--surface-muted)",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                display: "grid",
                gap: "3px",
                marginTop: "8px",
                padding: "10px",
              }}
            >
              <strong>{coolDownHeartRateSummary}</strong>
              <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>
                Recorded separately from workout heart-rate metrics.
              </span>
            </div>
          </div>
        )}

        {workout.notes && (
          <div className="completed-cardio-workout-sheet__notes">
            <strong>Notes</strong>
            <div style={{ color: "var(--text-muted)", marginTop: "5px", whiteSpace: "pre-wrap" }}>
              {workout.notes}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function CardioWorkoutHistory({
  companionMode = false,
  history = [],
  onBack,
  onDeleteLog,
  onOpenLog,
  template,
}) {
  const templateHistory = history
    .filter((log) => String(log.templateId) === String(template.id))
    .sort((left, right) =>
      String(right.completedAt || "").localeCompare(String(left.completedAt || ""))
    );

  return (
    <section
      className={`workout-history-view${
        companionMode ? " cardio-companion-history" : ""
      }`}
    >
      <AppPageHeader
        action={
          <button
            aria-label="Return to Home"
            className="workout-history-view__back"
            onClick={onBack}
            type="button"
          >
            <ArrowLeft size={18} /> <span>Home</span>
          </button>
        }
        icon={
          <span
            aria-hidden="true"
            style={{
              background: "#3f5f7d",
              display: "block",
              height: "25px",
              mask: "url('/cardio-workouts-icon.png') center / contain no-repeat",
              WebkitMask:
                "url('/cardio-workouts-icon.png') center / contain no-repeat",
              width: "25px",
            }}
          />
        }
        subtitle={`${templateHistory.length} completed ${templateHistory.length === 1 ? "workout" : "workouts"}`}
        title={`${template.name} history`}
      />

      {templateHistory.length === 0 ? (
        <div className="app-section-card" style={{ color: "var(--text-muted)" }}>
          No completed workouts for this template yet.
        </div>
      ) : (
        templateHistory.map((log) => {
          const resultDetails = [
            formatCardioDuration(log.results?.durationSeconds),
            log.results?.distanceMeters
              ? `${metersToMiles(log.results.distanceMeters)} mi`
              : null,
            log.results?.averageSpeedMetersPerSecond
              ? `${metersPerSecondToMph(log.results.averageSpeedMetersPerSecond)} mph avg`
              : null,
            log.results?.powerWatts ? `${log.results.powerWatts} W` : null,
            formatHeartRateSummary(log.results?.heartRate),
          ].filter(Boolean);

          return (
            <div
              className="app-section-card"
              key={log.id}
              style={{
                alignItems: "center",
                display: "grid",
                gap: "10px",
                gridTemplateColumns: "minmax(0, 1fr) auto",
              }}
            >
              <button
                aria-label={`Open completed ${template.name} workout`}
                onClick={() => onOpenLog?.(log)}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "var(--text)",
                  display: "grid",
                  gap: "8px",
                  minHeight: "44px",
                  padding: 0,
                  textAlign: "left",
                  width: "100%",
                }}
                type="button"
              >
                <strong>{new Date(log.completedAt).toLocaleString()}</strong>
                <div style={{ color: "var(--text-muted)", fontSize: "14px" }}>
                  {resultDetails.length > 0 ? resultDetails.join(" · ") : "Completed"}
                </div>
                {log.notes ? <div style={{ color: "var(--text-muted)", fontSize: "14px" }}>{log.notes}</div> : null}
              </button>
              {onDeleteLog && (
                <div>
                  <button
                    aria-label="Delete completed cardio workout"
                    onClick={() => onDeleteLog(log)}
                    style={{ color: "var(--danger-text)", minHeight: "40px", minWidth: "40px", padding: "5px" }}
                    title="Delete completed workout"
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
