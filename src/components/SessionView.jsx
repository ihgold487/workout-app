import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
} from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  BatteryMedium,
  Check,
  CheckCircle2,
  Circle,
  CornerUpLeft,
  Dumbbell,
  Flame,
  Hash,
  History,
  Link2,
  Minus,
  NotebookPen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Target,
  Timer,
  Trash2,
  Trophy,
  Weight,
  X,
} from "lucide-react";
import { equipmentOptions } from "../data/seedEquipment";
import WeightPickerModal from "./WeightPickerModal";
import ExerciseSetupDialog from "./ExerciseSetupDialog";
import ExercisePickerSheet from "./ExercisePickerSheet";
import ExerciseDetailDialog from "./ExerciseDetailDialog";
import ExerciseLibraryEditDialog from "./ExerciseLibraryEditDialog";
import ExerciseNoteText from "./ExerciseNoteText";
import ExerciseThumbnail from "./ExerciseThumbnail";
import BenchmarkTrophy from "./BenchmarkTrophy";
import PlateLoadingCalculator, {
  getClosestLoadableWeight,
  getPlateCalculatorEquipmentId,
} from "./PlateLoadingCalculator";
import {
  calculateE1RM,
  estimateWeightForE1RM,
  getLatestBodyWeightForDate,
} from "../utils/e1rm";
import { EXERCISE_STATUS } from "../utils/exerciseStatus";
import {
  getCompletedPerformanceFallbackTarget,
  getHistoricalFatigueRatioForSet,
  recommendDeloadTargetPrescription,
  recommendNextSetTargetAfterPerformance,
  recommendTargetPrescription,
  resolvePlanGoalMode,
  MAX_PROGRESS_E1RM_INCREASE_PERCENT,
  PLAN_PROGRESS_E1RM_INCREASE_PERCENT,
} from "../utils/targetRecommendation";
import {
  getExerciseWeightIncrement,
  roundWeightToIncrement,
} from "../utils/weightIncrement";
import { findExercisePerformanceReferences } from "../utils/workoutHistoryLookup";
import { isExerciseBenchmark } from "../utils/exerciseBenchmark";
import { isPlanCompleteFromCompletions } from "../utils/planLifecycle";
import {
  DEFAULT_TARGET_ATTRIBUTES,
  getTargetAttributeDefaults,
  MAX_REP_DEVIATION_VALUES,
  MIN_REP_DEVIATION_VALUES,
  PROGRESSION_PERCENT_VALUES,
} from "../utils/targetAttributes";
import { getPlanWorkingSetCount } from "../utils/planSetCount";
import {
  canUseNativeRestNotifications,
  cancelNativeRestTimerNotification,
  scheduleNativeRestTimerNotification,
} from "../native/restTimerNotifications";
import {
  endNativeRestTimerLiveActivity,
  getNativeRestTimerLiveActivityState,
  pauseNativeRestTimerLiveActivity,
  resumeNativeRestTimerLiveActivity,
  startNativeRestTimerLiveActivity,
} from "../native/restTimerLiveActivity";
import {
  canUseNativeWorkoutIdleTimer,
  setNativeWorkoutAutoLockEnabled,
} from "../native/workoutIdleTimer";
import {
  cancelWorkoutPauseNotification,
  formatWorkoutPauseDuration,
  scheduleWorkoutPauseNotification,
} from "../native/workoutPauseNotifications";
import {
  cancelWorkoutInactivityNotification,
  scheduleWorkoutInactivityNotification,
} from "../native/workoutInactivityNotifications";
import {
  triggerNativeSetCompletionHaptic,
  triggerNativeWarningHaptic,
  triggerNativeWorkoutCompletionHaptic,
} from "../native/pickerHaptics";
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

const RIR_PICKER_VALUES = Array.from({ length: 13 }, (_, index) => index * 0.5);
const TARGET_RIR_PICKER_VALUES = RIR_PICKER_VALUES;
const REPS_PICKER_VALUES = Array.from({ length: 20 }, (_, index) => index + 1);
const DELOAD_TARGET_REDUCTION_PERCENT = 0.01;

function formatSpotifyPlaybackTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(milliseconds) / 1000) || 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function getSpotifyTrackProgress(spotifyState, now = Date.now()) {
  const duration = Number(spotifyState?.trackDurationMs);
  const position = Number(spotifyState?.playbackPositionMs);

  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) {
    return null;
  }

  const receivedAt = Number(spotifyState?.playbackStateReceivedAtMs) || now;
  const elapsedSinceUpdate =
    spotifyState?.connected && spotifyState?.isPaused === false
      ? Math.max(0, now - receivedAt)
      : 0;
  const elapsed = Math.min(duration, Math.max(0, position + elapsedSinceUpdate));

  return {
    duration,
    elapsed,
    percent: Math.min(100, (elapsed / duration) * 100),
  };
}

function SpotifyTrackProgress({ compact = false, progress }) {
  if (!progress) {
    return null;
  }

  const label = `${formatSpotifyPlaybackTime(progress.elapsed)} of ${formatSpotifyPlaybackTime(
    progress.duration
  )}`;

  return (
    <div
      aria-label={`Spotify track progress: ${label}`}
      aria-valuemax={Math.round(progress.duration)}
      aria-valuemin={0}
      aria-valuenow={Math.round(progress.elapsed)}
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
        <span
          style={{
            color: "var(--text-muted)",
            fontSize: "10px",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {formatSpotifyPlaybackTime(progress.elapsed)}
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
            width: `${progress.percent}%`,
          }}
        />
      </span>
      {!compact && (
        <span
          style={{
            color: "var(--text-muted)",
            fontSize: "10px",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {formatSpotifyPlaybackTime(progress.duration)}
        </span>
      )}
    </div>
  );
}

function SpotifyTrackProgressDisplay({ compact = false, spotifyState }) {
  const [now, setNow] = useState(() => Date.now());
  const progress = getSpotifyTrackProgress(spotifyState, now);

  useEffect(() => {
    const trackDuration = Number(spotifyState?.trackDurationMs);
    const playbackPosition = Number(spotifyState?.playbackPositionMs);

    if (
      !spotifyState?.connected ||
      spotifyState?.isPaused !== false ||
      !Number.isFinite(trackDuration) ||
      trackDuration <= 0 ||
      !Number.isFinite(playbackPosition)
    ) {
      return undefined;
    }

    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(interval);
  }, [
    spotifyState?.connected,
    spotifyState?.isPaused,
    spotifyState?.playbackPositionMs,
    spotifyState?.trackDurationMs,
  ]);

  return <SpotifyTrackProgress compact={compact} progress={progress} />;
}
const FATIGUE_RATIO_BLEND_TOWARD_FLAT = 0.5;
const CLEAR_FATIGUE_DROP_RATIO = 0.995;
const SAME_WEIGHT_TARGET_E1RM_TOLERANCE = 0.05;
const WEIGHT_CHANGE_TARGET_SCORE_PENALTY = 0.025;
const WORKOUT_PAUSE_REMINDER_SECONDS = 300;
const WORKOUT_INACTIVITY_REMINDER_SECONDS = 360;
const REST_TIMER_NATIVE_WATCHDOG_INTERVAL_MS = 5000;
const NATIVE_APP_ICON = `${
  import.meta.env.BASE_URL || "/"
}workout-icon-native.png?v=6`;
const REST_NOTIFICATION_ICON = __IS_NATIVE_BUILD__
  ? NATIVE_APP_ICON
  : `${import.meta.env.BASE_URL || "/"}icon-192.png`;
const HISTORY_DEFAULT_SOURCE_FIELDS = [
  "historyDefaultSourceKey",
  "historyDefaultActualWeight",
  "historyDefaultActualReps",
  "historyDefaultActualRir",
];

function getSessionSet(session, activeSet) {
  if (!activeSet?.exerciseId || !activeSet?.setId) {
    return null;
  }

  const exercise = session.exercises?.find(
    (item) => item.id === activeSet.exerciseId
  );
  const set = exercise?.sets?.find((item) => item.id === activeSet.setId);

  return exercise && set ? { exercise, set } : null;
}

function getInitialSessionActiveSet(session) {
  if (getSessionSet(session, session.activeSet)) {
    return session.activeSet;
  }

  const activeExercise = session.activeExerciseId
    ? session.exercises?.find((exercise) => exercise.id === session.activeExerciseId)
    : null;
  const activeExerciseSet =
    activeExercise?.sets?.find((set) => !set.completed) ||
    activeExercise?.sets?.[0];

  if (activeExercise && activeExerciseSet) {
    return {
      exerciseId: activeExercise.id,
      setId: activeExerciseSet.id,
    };
  }

  const firstExercise = session.exercises?.[0];
  const firstSet = firstExercise?.sets?.[0];

  return firstExercise && firstSet
    ? {
        exerciseId: firstExercise.id,
        setId: firstSet.id,
      }
    : null;
}

function IconButton({
  children,
  disabled = false,
  label,
  onClick,
  size = 36,
  style,
  tone = "neutral",
  type = "button",
}) {
  const toneColor =
    tone === "danger"
      ? "var(--danger-text)"
      : tone === "success"
      ? "var(--success-text)"
      : "var(--text)";

  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type={type}
      style={{
        alignItems: "center",
        background: "var(--surface-raised)",
        border: "1px solid var(--border)",
        borderRadius: "999px",
        color: toneColor,
        cursor: disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        flex: `0 0 ${size}px`,
        height: `${size}px`,
        justifyContent: "center",
        lineHeight: 1,
        opacity: disabled ? 0.45 : 1,
        padding: 0,
        width: `${size}px`,
        ...style,
      }}
    >
      {children}
    </button>
  );
}

function ShrinkToFitText({ children, maxFontSize, minFontSize, style }) {
  const textRef = useRef(null);

  useLayoutEffect(() => {
    const element = textRef.current;

    if (!element) {
      return undefined;
    }

    function fitText() {
      element.style.fontSize = `${maxFontSize}px`;

      let fontSize = maxFontSize;
      while (element.scrollWidth > element.clientWidth && fontSize > minFontSize) {
        fontSize = Math.max(minFontSize, fontSize - 0.5);
        element.style.fontSize = `${fontSize}px`;
      }
    }

    fitText();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const resizeObserver = new ResizeObserver(fitText);
    resizeObserver.observe(element);

    return () => resizeObserver.disconnect();
  }, [children, maxFontSize, minFontSize]);

  return (
    <span
      ref={textRef}
      style={{
        display: "block",
        maxWidth: "100%",
        minWidth: 0,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        width: "100%",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

function SortableExerciseThumbnail({ children, exerciseId }) {
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({
    id: exerciseId,
  });
  const style = {
    opacity: isDragging ? 0.72 : undefined,
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 3 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style}>
      {children({
        attributes,
        isDragging,
        listeners,
      })}
    </div>
  );
}

function formatList(value) {
  if (Array.isArray(value)) {
    return value.filter(Boolean).join(", ");
  }

  return value || "";
}

function normalizeLookupValue(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getExerciseKey(exercise) {
  return `${normalizeLookupValue(exercise?.name)}||${normalizeLookupValue(
    formatList(exercise?.equipment)
  )}`;
}

function getDefaultPlateLoadingEquipmentId(exercise) {
  const name = normalizeLookupValue(exercise?.name);

  if (name.includes("belt squat") || name.includes("squats belt")) {
    return "landmine";
  }

  if (name === "kneeling crunches" || name === "kneeling side crunches") {
    return "cable";
  }

  return /\b(crunch|crunches|sit up|sit ups|situp|situps)\b/.test(name)
    ? "tricepBar"
    : null;
}

function getWorkoutDurationSeconds(session, now = Date.now()) {
  const baseSeconds = Number(session?.workoutTimerBaseSeconds || 0);

  if (session?.workoutTimerPaused) {
    return Math.max(0, Math.floor(baseSeconds));
  }

  const resumedAt =
    session?.workoutTimerResumedAtIso ||
    session?.workoutStartedAtIso ||
    session?.startedAtIso;
  const resumedAtMs = resumedAt ? new Date(resumedAt).getTime() : NaN;

  if (!Number.isFinite(resumedAtMs)) {
    return Math.max(0, Math.floor(baseSeconds));
  }

  return Math.max(0, Math.floor(baseSeconds + (now - resumedAtMs) / 1000));
}

function formatWorkoutDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds
    ).padStart(2, "0")}`;
  }

  return `${String(minutes).padStart(2, "0")}:${String(
    remainingSeconds
  ).padStart(2, "0")}`;
}

function WorkoutDurationDisplay({ session }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());

    if (session.workoutTimerPaused) {
      return undefined;
    }

    const interval = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(interval);
  }, [
    session.workoutStartedAtIso,
    session.workoutTimerBaseSeconds,
    session.workoutTimerPaused,
    session.workoutTimerResumedAtIso,
    session.startedAtIso,
  ]);

  return <>{formatWorkoutDuration(getWorkoutDurationSeconds(session, now))}</>;
}

function getWorkoutPauseDurationSeconds(session, now = Date.now()) {
  const pausedAt =
    session?.workoutTimerPausedAtIso ||
    session?.workoutPauseReminderStartedAtIso;
  const pausedAtMs = pausedAt ? new Date(pausedAt).getTime() : NaN;

  if (!Number.isFinite(pausedAtMs)) {
    return 0;
  }

  return Math.max(0, Math.floor((now - pausedAtMs) / 1000));
}

function WorkoutPauseDurationDisplay({ session }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());

    if (!session.workoutTimerPaused) {
      return undefined;
    }

    const interval = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(interval);
  }, [
    session.workoutPauseReminderStartedAtIso,
    session.workoutTimerPaused,
    session.workoutTimerPausedAtIso,
  ]);

  return <>{formatWorkoutDuration(getWorkoutPauseDurationSeconds(session, now))}</>;
}

function getRestTimerDisplayedSeconds({
  now = Date.now(),
  restSeconds,
  restTimerRunDuration,
  timerExpiredAt,
  timerFinished,
  timerRunning,
  timerStartedAt,
}) {
  if (timerRunning && timerStartedAt) {
    const elapsedSeconds = Math.floor((now - timerStartedAt) / 1000);

    return Math.max(restTimerRunDuration - elapsedSeconds, 0);
  }

  if (timerFinished && timerExpiredAt) {
    return Math.max(0, Math.floor((now - timerExpiredAt) / 1000));
  }

  return Math.max(0, Number(restSeconds) || 0);
}

function RestTimerTick({ children, ...timer }) {
  const [now, setNow] = useState(() => Date.now());
  const shouldTick = Boolean(timer.timerRunning || timer.timerFinished);

  useEffect(() => {
    if (!shouldTick) {
      return undefined;
    }

    const kickoff = window.setTimeout(() => setNow(Date.now()), 0);
    const interval = window.setInterval(() => setNow(Date.now()), 1000);

    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(interval);
    };
  }, [
    shouldTick,
    timer.restTimerRunDuration,
    timer.timerExpiredAt,
    timer.timerStartedAt,
  ]);

  useEffect(() => {
    const refreshNow = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
      }
    };

    document.addEventListener("visibilitychange", refreshNow);
    window.addEventListener("focus", refreshNow);
    window.addEventListener("pageshow", refreshNow);

    return () => {
      document.removeEventListener("visibilitychange", refreshNow);
      window.removeEventListener("focus", refreshNow);
      window.removeEventListener("pageshow", refreshNow);
    };
  }, []);

  const displayedRestSeconds = getRestTimerDisplayedSeconds({ ...timer, now });
  const restTimerStateLabel = timer.timerFinished
    ? "Rest complete"
    : timer.timerPaused
      ? "Paused"
      : timer.timerRunning
        ? "Resting"
        : "Ready";
  const restTimerTimeLabel = `${String(
    Math.floor(displayedRestSeconds / 60)
  ).padStart(2, "0")}:${String(displayedRestSeconds % 60).padStart(2, "0")}`;

  return children({
    displayedRestSeconds,
    restTimerStateLabel,
    restTimerTimeLabel,
  });
}

function ExerciseNoteEditor({ disabled, initialNote, onCancel, onSave }) {
  const [draft, setDraft] = useState(initialNote);
  const [hasSelection, setHasSelection] = useState(false);
  const [selectedRange, setSelectedRange] = useState(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    function handleDocumentSelectionChange() {
      const textarea = textareaRef.current;

      if (!textarea || document.activeElement !== textarea) {
        setHasSelection(false);
        return;
      }

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const hasTextSelection = end > start;

      setHasSelection(hasTextSelection);

      if (hasTextSelection) {
        setSelectedRange({ end, start });
      }
    }

    document.addEventListener("selectionchange", handleDocumentSelectionChange);

    return () => {
      document.removeEventListener(
        "selectionchange",
        handleDocumentSelectionChange
      );
    };
  }, []);

  function updateSelection() {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart || 0;
    const end = textarea?.selectionEnd || 0;
    const hasTextSelection = Boolean(textarea && end > start);

    setHasSelection(hasTextSelection);

    if (hasTextSelection) {
      setSelectedRange({ end, start });
    }
  }

  function applyFormat(marker) {
    const textarea = textareaRef.current;

    if (!textarea) {
      return;
    }

    const start = selectedRange?.start;
    const end = selectedRange?.end;

    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
      return;
    }

    setDraft((currentDraft) =>
      `${currentDraft.slice(0, start)}${marker}${currentDraft.slice(
        start,
        end
      )}${marker}${currentDraft.slice(end)}`
    );

    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + marker.length, end + marker.length);
      setSelectedRange({
        end: end + marker.length,
        start: start + marker.length,
      });
      setHasSelection(true);
    });
  }

  return (
    <div
      style={{
        alignItems: "flex-start",
        display: "grid",
        gap: "4px",
        gridTemplateColumns: "minmax(0, 1fr) auto auto",
        marginTop: "8px",
        textAlign: "left",
        width: "100%",
      }}
    >
      <div
        aria-label="Format selected note text"
        style={{
          alignItems: "center",
          display: "flex",
          gap: "6px",
          gridColumn: "1 / -1",
        }}
      >
        {[
          { label: "Bold selected text", marker: "**", text: "B" },
          { label: "Italicize selected text", marker: "_", text: "I" },
          { label: "Underline selected text", marker: "++", text: "U" },
        ].map(({ label, marker, text }) => (
          <button
            aria-label={label}
            disabled={disabled || !hasSelection}
            key={marker}
            onClick={() => applyFormat(marker)}
            onMouseDown={(event) => event.preventDefault()}
            onPointerDown={(event) => event.preventDefault()}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "6px",
              fontStyle: text === "I" ? "italic" : "normal",
              fontWeight: text === "B" ? "bold" : "normal",
              minHeight: "30px",
              minWidth: "32px",
              padding: "2px 7px",
              textDecoration: text === "U" ? "underline" : "none",
            }}
            type="button"
          >
            {text}
          </button>
        ))}
      </div>

      <textarea
        ref={textareaRef}
        disabled={disabled}
        onBlur={() => setHasSelection(false)}
        onKeyUp={updateSelection}
        onPointerUp={updateSelection}
        onSelect={updateSelection}
        placeholder="Notes"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
          boxSizing: "border-box",
          fontSize: "0.85rem",
          lineHeight: 1.35,
          minHeight: "42px",
          minWidth: 0,
          padding: "6px",
          resize: "vertical",
          textAlign: "left",
          width: "100%",
        }}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />

      <button
        disabled={disabled}
        type="button"
        onClick={() => onSave(draft)}
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
          minHeight: "32px",
          minWidth: "32px",
          padding: "2px 7px",
        }}
      >
        <Check size={15} />
      </button>

      <button
        type="button"
        onClick={onCancel}
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
          minHeight: "32px",
          minWidth: "28px",
          padding: "2px 7px",
        }}
      >
        ✕
      </button>
    </div>
  );
}

function SpotifyIcon({ size = 28 }) {
  return (
    <svg
      aria-hidden="true"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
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

export default function SessionView({
  authSession = null,
  canEditBuiltInExercises = false,
  session,
  sessions,
  setSessions,
  history,
  setHistory,
  plans = [],
  setPlans,
  templates,
  setTemplates,
  exerciseLibrary,
  setExerciseLibrary,
  exerciseMetadata,
  setExerciseMetadata,
  setSelectedSessionId,
  setSelectedTemplateId,
  plateInventory,
  bodyWeightEntries = [],
  targetAttributeDefaults = DEFAULT_TARGET_ATTRIBUTES,
  onWorkoutCompleted,
  onWorkoutDataCommitted,
  onWorkoutExited,
  onPlanCompletionNeeded,
}) {
  const [showAddExercise, setShowAddExercise] = useState(false);

  const [search, setSearch] = useState("");

  const [pendingExercise, setPendingExercise] = useState(null);

  const [newExerciseValues, setNewExerciseValues] = useState({
    weight: "",
    minimumReps: "",
    reps: "",
    sets: "",
    rir: "",
  });

  const [replacementValues, setReplacementValues] = useState({
    weight: "",
    minimumReps: "",
    reps: "",
    rir: "",
    sets: "",
  });

  const [showReplaceExercise, setShowReplaceExercise] = useState(false);
  const [replacementExercise, setReplacementExercise] = useState(null);
  const [replacementTarget, setReplacementTarget] = useState(null);
  const [lastCompletedExerciseId, setLastCompletedExerciseId] = useState(null);
  const [weightUnit, setWeightUnit] = useState("lb");
  const [showWeightPicker, setShowWeightPicker] = useState(false);
  const [weightPickerData, setWeightPickerData] = useState(null);
  const [plateCalculatorData, setPlateCalculatorData] = useState(null);
  const [plateCalculatorClosing, setPlateCalculatorClosing] = useState(false);
  const [showRepsPicker, setShowRepsPicker] = useState(false);
  const [repsPickerData, setRepsPickerData] = useState(null);
  const [showRirPicker, setShowRirPicker] = useState(false);
  const [rirPickerData, setRirPickerData] = useState(null);
  const [showApplyChangesPrompt, setShowApplyChangesPrompt] = useState(false);
  const [workoutUpdateSelections, setWorkoutUpdateSelections] = useState({});
  const [targetAlternativesData, setTargetAlternativesData] = useState(null);
  const [targetAlternativesClosing, setTargetAlternativesClosing] =
    useState(false);
  const [targetSuggestionPreview, setTargetSuggestionPreview] = useState(null);
  const targetPressTimerRef = useRef(null);
  const targetLongPressRef = useRef(false);
  const appliedHistoryDefaultsRef = useRef(new Map());
  const historyDefaultSetupRef = useRef(null);
  const restNotificationSentKeyRef = useRef(null);
  const nativeRestCompletionHandledRef = useRef(null);
  const wakeLockRef = useRef(null);
  const [keepScreenAwake, setKeepScreenAwake] = useState(true);
  const [detailExercise, setDetailExercise] = useState(null);
  const [libraryEditingExercise, setLibraryEditingExercise] = useState(null);
  const [warmupExerciseId, setWarmupExerciseId] = useState(null);
  const exerciseStripRef = useRef(null);
  const exerciseThumbnailRefs = useRef({});
  const addExerciseButtonRef = useRef(null);
  const returnToCurrentSetScrollTimerRef = useRef(null);
  const [exercisePanelTransition, setExercisePanelTransition] = useState({
    direction: "next",
    sequence: 0,
  });

  useEffect(
    () => () => {
      if (returnToCurrentSetScrollTimerRef.current) {
        window.clearTimeout(returnToCurrentSetScrollTimerRef.current);
      }
    },
    []
  );

  function lbsToKg(lbs) {
    const num = parseFloat(lbs);

    if (isNaN(num)) return "";

    return (num / 2.20462).toFixed(1);
  }

  function displayWeight(weight) {
    if (weight === "" || weight == null) {
      return "";
    }

    return weightUnit === "kg" ? lbsToKg(weight) : weight;
  }

  function displayHistoricalValue(value) {
    return isBlankValue(value) ? "—" : value;
  }

  function displayHistoricalWeight(weight) {
    return isBlankValue(weight)
      ? "—"
      : weightUnit === "kg"
      ? lbsToKg(weight)
      : weight;
  }

  function getLoadableWeightForExercise(exercise, weight) {
    const equipmentId = getExercisePlateCalculatorEquipmentId(exercise, null);

    if (!equipmentId) {
      return null;
    }

    const loadable = getClosestLoadableWeight(weight, equipmentId, plateInventory);

    return Number.isFinite(loadable?.weight) ? loadable.weight : null;
  }

  function getExercisePlateCalculatorEquipmentId(exercise, fallback = "barbell") {
    const defaultEquipmentId = getDefaultPlateLoadingEquipmentId(exercise);

    return (
      defaultEquipmentId ||
      getPlateCalculatorEquipmentId(exercise?.equipment, fallback)
    );
  }

  function createCompletedWorkoutId(sessionId) {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return `${sessionId}:completed:${crypto.randomUUID()}`;
    }

    return `${sessionId}:completed:${Date.now()}:${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }

  function getExerciseDetailRecord(sessionExercise) {
    const sessionKey = getExerciseKey(sessionExercise);
    const idMatch = sessionExercise.exerciseId
      ? exerciseLibrary.find(
          (exercise) =>
            String(exercise.id) === String(sessionExercise.exerciseId)
        )
      : null;
    const keyMatches = exerciseLibrary.filter(
      (exercise) => getExerciseKey(exercise) === sessionKey
    );
    const keyMatchWithImage = keyMatches.find((exercise) => exercise.imageUrl);
    const libraryExercise =
      idMatch || keyMatchWithImage || keyMatches[0] || null;

    const muscles = Array.isArray(libraryExercise?.muscles)
      ? libraryExercise.muscles
      : Array.isArray(sessionExercise.muscles)
      ? sessionExercise.muscles
      : [
          sessionExercise.primaryMuscle || sessionExercise.planMuscle,
          ...(Array.isArray(sessionExercise.secondaryMuscles)
            ? sessionExercise.secondaryMuscles
            : []),
        ].filter(Boolean);

    return {
      ...(libraryExercise || {}),
      ...sessionExercise,
      equipment: sessionExercise.equipment || libraryExercise?.equipment || [],
      id:
        sessionExercise.exerciseId || libraryExercise?.id || sessionExercise.id,
      imageAlt: libraryExercise?.imageAlt || sessionExercise.imageAlt || "",
      imageUrl: libraryExercise?.imageUrl || sessionExercise.imageUrl || "",
      minimumWeightIncrement:
        libraryExercise?.minimumWeightIncrement ??
        sessionExercise.minimumWeightIncrement,
      muscles,
    };
  }

  const historyPerformanceReferencesCache = useMemo(() => new Map(), [
    history,
    plans,
    session.id,
    session.planId,
    session.planWeek,
    session.planWorkoutId,
    session.templateId,
    templates,
  ]);

  function getHistoryPerformanceCacheKey(exercise) {
    return JSON.stringify({
      equipment: exercise?.equipment || [],
      exerciseId: exercise?.exerciseId ?? exercise?.id ?? null,
      name: exercise?.name || "",
      prescription: (exercise?.sets || []).map((set) => ({
        minimumReps: getSetMinimumReps(set),
        reps: getSetPrescribedReps(set),
        rir: getSetPrescribedRir(set),
      })),
    });
  }

  function getHistoryPerformanceReferences(sessionExercise) {
    const cacheKey = getHistoryPerformanceCacheKey(sessionExercise);

    if (historyPerformanceReferencesCache.has(cacheKey)) {
      return historyPerformanceReferencesCache.get(cacheKey);
    }

    const references = findExercisePerformanceReferences({
      currentSessionId: session.id,
      currentIsDeload: isDeloadPlanWorkout(),
      exercise: sessionExercise,
      history,
      plan: getLinkedPlan(),
      planWeek: session.planWeek,
      planWorkoutId: session.planWorkoutId,
      plans,
      templateId: session.templateId,
      templates,
    });

    historyPerformanceReferencesCache.set(cacheKey, references);
    return references;
  }

  function getSelectedHistoryReferenceSource(sessionExercise) {
    const cacheKey = getHistoryPerformanceCacheKey(sessionExercise);
    const references = getHistoryPerformanceReferences(sessionExercise);
    const selectedSource =
      historyReferenceSourceByExercise[cacheKey] ||
      references.defaultSource;

    if (selectedSource === "last-completed" && references.lastCompleted) {
      return selectedSource;
    }

    return references.mostRecent ? "most-recent" : "last-completed";
  }

  function getLatestMatchingHistoryPerformance(sessionExercise) {
    const references = getHistoryPerformanceReferences(sessionExercise);
    const selectedSource = getSelectedHistoryReferenceSource(sessionExercise);

    return selectedSource === "most-recent"
      ? references.mostRecent || references.lastCompleted
      : references.lastCompleted || references.mostRecent;
  }

  function getLatestWorkoutPerformance(exerciseOrId) {
    const sessionExercise =
      exerciseOrId && typeof exerciseOrId === "object"
        ? exerciseOrId
        : session.exercises.find(
            (exercise) =>
              exercise.exerciseId === exerciseOrId || exercise.id === exerciseOrId
          );
    const latestPerformance = sessionExercise
      ? getLatestMatchingHistoryPerformance(sessionExercise)
      : null;

    return latestPerformance
      ? {
          completedAt: latestPerformance.workout.completedAt,
          sets: latestPerformance.exercise.sets,
          workout: latestPerformance.workout,
        }
      : null;
  }

  function getLatestActualForSet(sessionExercise, setIndex) {
    const latestPerformance = getLatestMatchingHistoryPerformance(sessionExercise);
    const historySet = latestPerformance?.exercise?.sets?.[setIndex];

    if (!historySet) {
      return null;
    }

    const weight = firstPresentValue(historySet.actualWeight);
    const reps = firstPresentValue(historySet.actualReps);
    const rir = firstPresentValue(historySet.actualRir);

    if (isBlankValue(weight) && isBlankValue(reps) && isBlankValue(rir)) {
      return null;
    }

    return {
      e1rm: isBlankValue(reps)
        ? null
        : getHistorySetE1RM(
            sessionExercise,
            historySet,
            latestPerformance.workout
          ),
      reps,
      rir,
      weight,
    };
  }

  function getPreviousSameSetE1RM(sessionExercise, setIndex) {
    const latestPerformance = getLatestMatchingHistoryPerformance(sessionExercise);
    const historySet = latestPerformance?.exercise?.sets?.[setIndex];

    return historySet
      ? getHistorySetE1RM(sessionExercise, historySet, latestPerformance.workout)
      : null;
  }

  function getLinkedPlan() {
    return plans.find((plan) => String(plan.id) === String(session.planId));
  }

  function isDeloadPlanWorkout() {
    const linkedPlan = getLinkedPlan();

    if (!linkedPlan?.config?.deload) {
      return false;
    }

    const planWeek = Number(session.planWeek || linkedPlan.currentWeek || 1);
    const deloadWeek = Number(linkedPlan.durationWeeks || 0) + 1;

    return planWeek === deloadWeek;
  }

  const sessionBodyWeight = getLatestBodyWeightForDate(
    bodyWeightEntries,
    session.workoutStartedAtIso || session.startedAtIso || session.startedAt
  );

  function getExerciseForCalculation(exercise) {
    const libraryExercise =
      exerciseLibrary.find(
        (item) => String(item.id) === String(exercise?.exerciseId)
      ) ||
      exerciseLibrary.find((item) => getExerciseKey(item) === getExerciseKey(exercise));

    return libraryExercise
      ? {
          ...libraryExercise,
          ...exercise,
          bodyweightLoadPercent:
            exercise?.bodyweightLoadPercent ??
            exercise?.bodyweight_load_percent ??
            libraryExercise.bodyweightLoadPercent ??
            libraryExercise.bodyweight_load_percent,
          minimumWeightIncrement:
            libraryExercise.minimumWeightIncrement ??
            exercise?.minimumWeightIncrement,
        }
      : exercise;
  }

  function calculateSessionE1RM(
    exercise,
    actualWeight,
    actualReps,
    actualRir,
    targetWeight,
    targetReps,
    targetRir
  ) {
    return calculateE1RM(
      actualWeight,
      actualReps,
      actualRir,
      targetWeight,
      targetReps,
      targetRir,
      {
        bodyWeight: sessionBodyWeight,
        exercise: getExerciseForCalculation(exercise),
      }
    );
  }

  function getGoalMode() {
    if (isDeloadPlanWorkout()) {
      return "maintenance";
    }

    const linkedPlan = getLinkedPlan();

    return linkedPlan
      ? resolvePlanGoalMode(linkedPlan.goal)
      : "progress";
  }

  // Target recommendations are pure for this input set. Keep their results
  // across ordinary session edits so a note or actual-value change does not
  // repeat history scans for unaffected sets.
  const targetCalculationCache = useMemo(() => new Map(), [
    bodyWeightEntries,
    exerciseLibrary,
    history,
    plateInventory,
    plans,
    session.id,
    session.planId,
    session.planWeek,
    session.planWorkoutId,
    session.templateId,
    sessionBodyWeight,
    templates,
  ]);

  function getTargetCalculationCacheKey(exercise, set, setIndex) {
    return `${setIndex}:${JSON.stringify({
      exercise,
      historyReferenceSource: getSelectedHistoryReferenceSource(exercise),
      set,
      targetAttributes: session.targetAttributes || null,
    })}`;
  }

  function getTargetAttributesForSet(set) {
    const defaults = getTargetAttributeDefaults(targetAttributeDefaults);
    const configured = session.targetAttributes || {};
    const configuredMinDeviation = parseSessionNumber(
      configured.minRepDeviation
    );
    const configuredMaxDeviation = parseSessionNumber(
      configured.maxRepDeviation
    );
    const configuredProgressionPercent = parseSessionNumber(
      configured.progressionPercent
    );
    const configuredMaxProgressionPercent = parseSessionNumber(
      configured.maxProgressionPercent
    );
    const progressionPercent = Math.max(
      0,
      configuredProgressionPercent ?? defaults.progressionPercent
    );

    const minRepDeviation =
      configuredMinDeviation == null
        ? Math.abs(defaults.minRepDeviation)
        : configuredMinDeviation > 0
          ? configuredMinDeviation
          : Math.abs(configuredMinDeviation);

    return {
      maxProgressionPercent: Math.max(
        0,
        configuredMaxProgressionPercent ?? defaults.maxProgressionPercent
      ),
      maxRepDeviation: Math.max(
        0,
        configuredMaxDeviation ?? defaults.maxRepDeviation
      ),
      minRepDeviation,
      progressionPercent,
    };
  }

  function getPlanTargetValues() {
    const config = getLinkedPlan()?.config || {};

    return {
      minimumReps:
        (config.minimumReps ?? config.minimum_reps) == null ||
        (config.minimumReps ?? config.minimum_reps) === ""
          ? ""
          : String(config.minimumReps ?? config.minimum_reps),
      reps:
        config.reps == null || config.reps === "" ? "" : String(config.reps),
      rir: config.rir == null || config.rir === "" ? "" : String(config.rir),
    };
  }

  function getRecommendedTargetPrescription(
    exercise,
    reps,
    rir,
    setIndex = 0,
    minimumReps,
    targetAttributes = getTargetAttributesForSet(null)
  ) {
    const calculationExercise = getExerciseForCalculation(exercise);
    const isDeload = isDeloadPlanWorkout();
    const latestBaselineE1RM = isDeload
      ? getLatestMatchingMaxE1RM(exercise)
      : getLatestMatchingBaselineE1RM(exercise, setIndex);

    if (latestBaselineE1RM) {
      const recommendation = isDeload
        ? recommendDeloadTargetPrescription({
            baselineE1RM: latestBaselineE1RM,
            bodyWeight: sessionBodyWeight,
            deloadReductionPercent: DELOAD_TARGET_REDUCTION_PERCENT,
            exercise: calculationExercise,
            fatigueRatio: getNormalizedLatestFatigueRatio(exercise, setIndex),
            maxRepDeviation: targetAttributes.maxRepDeviation,
            minRepDeviation: targetAttributes.minRepDeviation,
            minimumReps,
            normalizeWeight: (weight) =>
              getLoadableWeightForExercise(calculationExercise, weight) ?? weight,
            setIndex,
            targetReps: reps,
            targetRir: rir,
            weightIncrement: (weight) =>
              getExerciseWeightIncrement(calculationExercise, undefined, weight),
          })?.recommendation
        : getRecommendationFromE1RM(
            calculationExercise,
            latestBaselineE1RM,
            reps,
            rir,
            {
              ...targetAttributes,
              minimumReps,
              preferHigherRepsForFirstSet: setIndex === 0,
            }
          );
      return recommendation || null;
    }

    return null;
  }

  function getRecommendedTargetWeight(
    exercise,
    reps,
    rir,
    setIndex = 0,
    minimumReps,
    targetAttributes
  ) {
    const recommendation = getRecommendedTargetPrescription(
      exercise,
      reps,
      rir,
      setIndex,
      minimumReps,
      targetAttributes
    );

    return recommendation?.weight != null ? String(recommendation.weight) : "";
  }

  function getRecommendationFromE1RM(exercise, previousE1RM, reps, rir, options = {}) {
    const calculationExercise = getExerciseForCalculation(exercise);
    const result = recommendTargetPrescription({
      allowedRepWindow: options.allowedRepWindow ?? 2,
      bodyWeight: sessionBodyWeight,
      exercise: calculationExercise,
      goalMode: getGoalMode(),
      normalizeWeight: (weight) =>
        getLoadableWeightForExercise(calculationExercise, weight) ?? weight,
      maxProgressionPercent: options.maxProgressionPercent,
      maxRepDeviation: options.maxRepDeviation,
      minRepDeviation: options.minRepDeviation,
      minimumReps: options.minimumReps,
      preferHigherRepsForFirstSet: options.preferHigherRepsForFirstSet,
      preferredRepWindow: options.preferredRepWindow ?? 2,
      previousE1RM,
      progressionPercent:
        options.progressionPercent ??
        (getGoalMode() === "progress"
          ? PLAN_PROGRESS_E1RM_INCREASE_PERCENT
          : 0),
      targetReps: reps,
      targetRir: rir,
      weightIncrement: (weight) =>
        getExerciseWeightIncrement(calculationExercise, undefined, weight),
    });

    if (options.maxE1RM == null) {
      return result?.recommendation || null;
    }

    return [result?.recommendation, ...(result?.alternatives || [])].find(
      (candidate) => candidate?.e1rm < options.maxE1RM
    ) || null;
  }

  function getHistorySetE1RM(exercise, set, workout = null) {
    if (!set) {
      return null;
    }

    const historicalBodyWeight = workout
      ? getLatestBodyWeightForDate(
          bodyWeightEntries,
          workout.completedAt ||
            workout.workoutStartedAtIso ||
            workout.startedAtIso ||
            workout.startedAt
        ) || sessionBodyWeight
      : sessionBodyWeight;
    const e1rm = calculateE1RM(
      firstPresentValue(set.actualWeight),
      firstPresentValue(set.actualReps),
      firstPresentValue(set.actualRir),
      null,
      null,
      null,
      {
        bodyWeight: historicalBodyWeight,
        exercise: getExerciseForCalculation(exercise),
      }
    );

    return Number.isFinite(e1rm) ? e1rm : null;
  }

  function getLatestMatchingMaxE1RM(exercise) {
    const latestPerformance = getLatestMatchingHistoryPerformance(exercise);
    const latestSets = latestPerformance?.exercise?.sets || [];
    const maxE1RM = Math.max(
      0,
      ...latestSets
        .map((set) =>
          getHistorySetE1RM(exercise, set, latestPerformance?.workout)
        )
        .filter(Number.isFinite)
    );

    return maxE1RM > 0 ? maxE1RM : null;
  }

  function getLatestMatchingActualWeights(exercise) {
    return (getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets || [])
      .map((set) => parseSessionNumber(set.actualWeight))
      .filter((weight) => weight != null);
  }

  // Keep every target path tied to the same completed workout rendered in
  // "Last completed sets." The first working set progresses from that
  // workout's best set; subsequent sets progress from their matching set,
  // falling back to the best set only when that workout has fewer sets.
  function getLatestMatchingBaselineE1RM(exercise, setIndex = 0) {
    const latestPerformance = getLatestMatchingHistoryPerformance(exercise);
    const latestSets = latestPerformance?.exercise?.sets || [];
    const bestE1RM = getLatestMatchingMaxE1RM(exercise);

    if (setIndex === 0) {
      return bestE1RM;
    }

    return (
      getHistorySetE1RM(
        exercise,
        latestSets[setIndex],
        latestPerformance?.workout
      ) || bestE1RM
    );
  }

  // The e1RM recommender intentionally declines incomplete legacy data, but
  // the completed set is still a safe, useful target. This remains runtime
  // only; it never changes the stored workout or its prescription.
  function getLatestCompletedTargetFallback(exercise, setIndex = 0) {
    const latestSets =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets || [];
    const calculationExercise = getExerciseForCalculation(exercise);
    const candidates = [latestSets[setIndex], ...latestSets].filter(
      (historySet, index, values) =>
        historySet && values.indexOf(historySet) === index
    );

    return (
      candidates
        .map((historySet) =>
          getCompletedPerformanceFallbackTarget({
            exercise: calculationExercise,
            set: historySet,
          })
        )
        .find(Boolean) || null
    );
  }

  function getCurrentWorkoutBestE1RMThroughSet(exercise, setIndex, currentSetE1RM) {
    const completedE1RMs = (exercise?.sets || [])
      .slice(0, Math.max(0, setIndex))
      .map((set) =>
        set.id === currentSetE1RM?.setId
          ? currentSetE1RM.value
          : calculateSessionE1RM(
              exercise,
              set.actualWeight,
              set.actualReps,
              set.actualRir
            )
      )
      .filter(Number.isFinite);
    const maxE1RM = Math.max(
      0,
      ...completedE1RMs,
      Number(currentSetE1RM?.value) || 0
    );

    return maxE1RM > 0 ? maxE1RM : null;
  }

  function getNormalizedLatestFatigueRatio(exercise, setIndex) {
    const latestSets =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets || [];
    const latestE1RMs = latestSets.map((set) => getHistorySetE1RM(exercise, set));
    return getHistoricalFatigueRatioForSet({
      blendTowardFlat: FATIGUE_RATIO_BLEND_TOWARD_FLAT,
      e1rms: latestE1RMs,
      setIndex,
    });
  }

  function getLatestAdjacentFatigueRatio(exercise, setIndex) {
    const latestSets =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets || [];
    const previousSetE1RM = getHistorySetE1RM(exercise, latestSets[setIndex - 1]);
    const matchingSetE1RM = getHistorySetE1RM(exercise, latestSets[setIndex]);

    if (
      !Number.isFinite(previousSetE1RM) ||
      previousSetE1RM <= 0 ||
      !Number.isFinite(matchingSetE1RM)
    ) {
      return null;
    }

    return Math.min(1, Math.max(0, matchingSetE1RM / previousSetE1RM));
  }

  function hasFlatHistoricalSetTransition(exercise, setIndex) {
    const latestSets =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets || [];
    const previousSet = latestSets[setIndex - 1];
    const matchingSet = latestSets[setIndex];
    const previousWeight = parseSessionNumber(previousSet?.actualWeight);
    const matchingWeight = parseSessionNumber(matchingSet?.actualWeight);
    const previousReps = parseSessionNumber(previousSet?.actualReps);
    const matchingReps = parseSessionNumber(matchingSet?.actualReps);
    const fatigueRatio = getLatestAdjacentFatigueRatio(exercise, setIndex);

    return (
      previousWeight != null &&
      matchingWeight != null &&
      previousReps != null &&
      matchingReps != null &&
      Math.abs(previousWeight - matchingWeight) < 0.001 &&
      previousReps === matchingReps &&
      fatigueRatio != null &&
      fatigueRatio >= CLEAR_FATIGUE_DROP_RATIO
    );
  }

  function getRankedProgressionCandidates({
    balanceAroundE1RM = null,
    baselineE1RM,
    currentWeight,
    exercise,
    excludedPrescription = null,
    fatigueCeilingE1RM = null,
    maxProgressionPercent = MAX_PROGRESS_E1RM_INCREASE_PERCENT,
    maxRepDeviation = 0,
    minRepDeviation = 0,
    minimumReps = null,
    prioritizeSameWeightOneFewerRep = false,
    preferredSameWeightReps = null,
    progressionBaselineE1RM = null,
    progressionFloorE1RM = null,
    prescribedReps,
    targetRir,
  }) {
    const numericCurrentWeight = parseSessionNumber(currentWeight);
    const numericBalanceE1RM = parseSessionNumber(balanceAroundE1RM);
    const excludedWeight = parseSessionNumber(excludedPrescription?.weight);
    const excludedReps = parseSessionNumber(excludedPrescription?.reps);
    const excludedRir = parseSessionNumber(excludedPrescription?.rir);
    const numericPrescribedReps = parseSessionNumber(prescribedReps);
    const numericMinimumReps = parseSessionNumber(minimumReps);
    const numericPreferredSameWeightReps = parseSessionNumber(
      preferredSameWeightReps
    );
    const numericProgressionBaselineE1RM = parseSessionNumber(
      progressionBaselineE1RM
    );
    const numericRir = parseSessionNumber(targetRir) || 0;

    if (
      baselineE1RM == null ||
      !Number.isFinite(Number(baselineE1RM)) ||
      numericPrescribedReps == null
    ) {
      return [];
    }

    const maxCandidateReps = Math.max(
      1,
      Math.round(numericPrescribedReps + Math.max(0, maxRepDeviation))
    );
    const minReps = Math.max(
      1,
      Math.round(
        (numericMinimumReps ?? numericPrescribedReps) -
          Math.max(0, minRepDeviation)
      )
    );
    const calculationExercise = getExerciseForCalculation(exercise);
    const candidates = [];
    const seenKeys = new Set();

    function addCandidate(weight, reps) {
      const numericWeight = parseSessionNumber(weight);

      if (numericWeight == null || reps == null) {
        return;
      }

      const normalizedWeight =
        getLoadableWeightForExercise(calculationExercise, numericWeight) ??
        numericWeight;
      const key = `${normalizedWeight}|${reps}|${numericRir}`;

      if (seenKeys.has(key)) {
        return;
      }

      const e1rm = calculateSessionE1RM(
        calculationExercise,
        normalizedWeight,
        reps,
        numericRir
      );

      if (!Number.isFinite(e1rm)) {
        return;
      }

      seenKeys.add(key);
      candidates.push({
        clearsProgressionFloor:
          progressionFloorE1RM == null || e1rm >= progressionFloorE1RM,
        e1rm,
        e1rmDeviation: Math.abs(e1rm - baselineE1RM) / baselineE1RM,
        isProgressionCandidate:
          numericProgressionBaselineE1RM == null ||
          e1rm > numericProgressionBaselineE1RM + 0.0001,
        isSameWeight:
          numericCurrentWeight != null &&
          Math.abs(normalizedWeight - numericCurrentWeight) < 0.001,
        isSameWeightOneFewerRep:
          prioritizeSameWeightOneFewerRep &&
          numericCurrentWeight != null &&
          numericPreferredSameWeightReps != null &&
          Math.abs(normalizedWeight - numericCurrentWeight) < 0.001 &&
          reps === Math.round(numericPreferredSameWeightReps),
        repDeviation: Math.abs(reps - maxCandidateReps),
        reps,
        rir: numericRir,
        respectsFatigueCeiling:
          fatigueCeilingE1RM == null || e1rm < fatigueCeilingE1RM,
        respectsProgressionCeiling:
          numericProgressionBaselineE1RM == null ||
          e1rm <=
            numericProgressionBaselineE1RM *
              (1 + maxProgressionPercent) +
              0.0001,
        weight: normalizedWeight,
      });
    }

    for (let reps = minReps; reps <= maxCandidateReps; reps += 1) {
      addCandidate(numericCurrentWeight, reps);

      const rawWeight = estimateWeightForE1RM(baselineE1RM, reps, numericRir, {
        bodyWeight: sessionBodyWeight,
        exercise: calculationExercise,
      });
      const increment = getExerciseWeightIncrement(
        calculationExercise,
        undefined,
        rawWeight
      );
      const roundedWeight = roundWeightToIncrement(
        Math.max(0, rawWeight ?? 0),
        increment
      );

      [roundedWeight - increment, roundedWeight, roundedWeight + increment]
        .filter((weight) => Number.isFinite(weight) && weight >= 0)
        .forEach((weight) => addCandidate(weight, reps));

      if (numericBalanceE1RM != null) {
        const displayedTargetRawWeight = estimateWeightForE1RM(
          numericBalanceE1RM,
          reps,
          numericRir,
          {
            bodyWeight: sessionBodyWeight,
            exercise: calculationExercise,
          }
        );
        const displayedTargetIncrement = getExerciseWeightIncrement(
          calculationExercise,
          undefined,
          displayedTargetRawWeight
        );
        const displayedTargetRoundedWeight = roundWeightToIncrement(
          Math.max(0, displayedTargetRawWeight ?? 0),
          displayedTargetIncrement
        );

        [
          displayedTargetRoundedWeight - displayedTargetIncrement,
          displayedTargetRoundedWeight,
          displayedTargetRoundedWeight + displayedTargetIncrement,
        ]
          .filter((weight) => Number.isFinite(weight) && weight >= 0)
          .forEach((weight) => addCandidate(weight, reps));
      }
    }

    const eligibleCandidates = candidates.filter((candidate) => {
      if (
        excludedWeight == null ||
        excludedReps == null ||
        excludedRir == null
      ) {
        return true;
      }

      return !(
        Math.abs(candidate.weight - excludedWeight) < 0.001 &&
        candidate.reps === excludedReps &&
        Math.abs(candidate.rir - excludedRir) < 0.001
      );
    });
    const cappedProgressionCandidates =
      numericProgressionBaselineE1RM != null
        ? eligibleCandidates.filter(
            (candidate) => candidate.respectsProgressionCeiling
          )
        : eligibleCandidates;
    const progressionCandidates =
      progressionFloorE1RM != null &&
      cappedProgressionCandidates.some(
        (candidate) => candidate.clearsProgressionFloor
      )
        ? cappedProgressionCandidates.filter(
            (candidate) => candidate.clearsProgressionFloor
          )
        : cappedProgressionCandidates;
    const progressiveCandidates =
      numericProgressionBaselineE1RM != null
        ? progressionCandidates.filter(
            (candidate) => candidate.isProgressionCandidate
          )
        : progressionCandidates;
    const maintenanceCandidates =
      numericProgressionBaselineE1RM != null
        ? progressionCandidates.filter(
            (candidate) => !candidate.isProgressionCandidate
          )
        : progressionCandidates;
    const hasCapCompliantProgression = progressiveCandidates.length > 0;
    // A coarse load increment can make every positive increase exceed the
    // progression cap. In that case keep a maintenance target available and
    // expose only the smallest over-cap progression as a clearly marked
    // manual alternative below.
    const leastOverCapProgression = hasCapCompliantProgression
      ? null
      : [...eligibleCandidates]
          .filter(
            (candidate) =>
              candidate.isProgressionCandidate &&
              !candidate.respectsProgressionCeiling &&
              (fatigueCeilingE1RM == null || candidate.respectsFatigueCeiling)
          )
          .sort(
            (a, b) =>
              a.e1rm - b.e1rm ||
              a.repDeviation - b.repDeviation ||
              a.weight - b.weight
          )[0] || null;
    const capCompliantCandidatePool = hasCapCompliantProgression
      ? progressiveCandidates
      : maintenanceCandidates;
    const closeProgressionCandidates = capCompliantCandidatePool.filter(
      (candidate) =>
        candidate.e1rmDeviation <= SAME_WEIGHT_TARGET_E1RM_TOLERANCE
    );
    const candidatePool = closeProgressionCandidates.length
      ? closeProgressionCandidates
      : capCompliantCandidatePool;
    if (
      fatigueCeilingE1RM != null &&
      candidatePool.length > 0 &&
      !candidatePool.some((candidate) => candidate.respectsFatigueCeiling)
    ) {
      return [];
    }
    const fatigueCandidatePool =
      fatigueCeilingE1RM != null &&
      candidatePool.some((candidate) => candidate.respectsFatigueCeiling)
        ? candidatePool.filter((candidate) => candidate.respectsFatigueCeiling)
        : candidatePool;

    const sortCandidates = (candidateList) =>
      [...candidateList].sort((a, b) => {
        const progressionComparison =
          Number(b.isProgressionCandidate) - Number(a.isProgressionCandidate);
        const candidateScore = (candidate) =>
          candidate.e1rmDeviation +
          (candidate.isSameWeight ? 0 : WEIGHT_CHANGE_TARGET_SCORE_PENALTY) +
          (candidate.isSameWeightOneFewerRep ? -0.03 : 0) +
          candidate.repDeviation * 0.002;

        return (
          candidateScore(a) - candidateScore(b) ||
          progressionComparison ||
          Number(b.isSameWeight) - Number(a.isSameWeight) ||
          a.repDeviation - b.repDeviation ||
          b.reps - a.reps
        );
      });
    const primaryCandidate = sortCandidates(fatigueCandidatePool)[0] || null;
    const broaderCandidatePool =
      fatigueCeilingE1RM != null &&
      capCompliantCandidatePool.some(
        (candidate) => candidate.respectsFatigueCeiling
      )
        ? capCompliantCandidatePool.filter(
            (candidate) => candidate.respectsFatigueCeiling
          )
        : capCompliantCandidatePool;
    const broaderRankedCandidates = sortCandidates(broaderCandidatePool);
    const selectedCandidates = [];
    const sameWeightOneFewerRepCandidate = broaderRankedCandidates.find(
      (candidate) => candidate.isSameWeightOneFewerRep
    );
    const capCompliantLimit =
      8 -
      Number(Boolean(leastOverCapProgression)) -
      Number(Boolean(sameWeightOneFewerRepCandidate));

    function selectCandidate(candidate) {
      if (
        candidate &&
        selectedCandidates.length < capCompliantLimit &&
        !selectedCandidates.includes(candidate)
      ) {
        selectedCandidates.push(candidate);
      }
    }

    function finishCandidates() {
      if (
        sameWeightOneFewerRepCandidate &&
        !selectedCandidates.includes(sameWeightOneFewerRepCandidate) &&
        selectedCandidates.length < 8
      ) {
        selectedCandidates.push(sameWeightOneFewerRepCandidate);
      }

      if (leastOverCapProgression && selectedCandidates.length < 8) {
        selectedCandidates.push({
          ...leastOverCapProgression,
          exceedsProgressionCap: true,
        });
      }

      return selectedCandidates.slice(0, 8);
    }

    if (numericBalanceE1RM != null) {
      const comparisonTolerance = Math.max(0.01, numericBalanceE1RM * 0.0001);
      const byDistanceFromDisplayedTarget = (a, b) =>
        Math.abs(a.e1rm - numericBalanceE1RM) -
          Math.abs(b.e1rm - numericBalanceE1RM) ||
        broaderRankedCandidates.indexOf(a) -
          broaderRankedCandidates.indexOf(b);
      const belowTarget = broaderRankedCandidates
        .filter(
          (candidate) =>
            candidate.e1rm < numericBalanceE1RM - comparisonTolerance
        )
        .sort(byDistanceFromDisplayedTarget);
      const nearTarget = broaderRankedCandidates
        .filter(
          (candidate) =>
            Math.abs(candidate.e1rm - numericBalanceE1RM) <=
            comparisonTolerance
        )
        .sort(byDistanceFromDisplayedTarget);
      const aboveTarget = broaderRankedCandidates
        .filter(
          (candidate) =>
            candidate.e1rm > numericBalanceE1RM + comparisonTolerance
        )
        .sort(byDistanceFromDisplayedTarget);

      for (let index = 0; index < 4; index += 1) {
        selectCandidate(belowTarget[index]);
        selectCandidate(aboveTarget[index]);
      }
      nearTarget.forEach(selectCandidate);
      [...broaderRankedCandidates]
        .sort(byDistanceFromDisplayedTarget)
        .forEach((candidate) => {
          if (selectedCandidates.length < 8) {
            selectCandidate(candidate);
          }
        });

      return finishCandidates();
    }

    // Keep the established best recommendation first, then deliberately reserve
    // room for choices across the prescribed range and in both load directions.
    selectCandidate(primaryCandidate);

    const midpointReps = Math.round((minReps + maxCandidateReps) / 2);
    [minReps, midpointReps, maxCandidateReps].forEach((reps) => {
      selectCandidate(
        broaderRankedCandidates.find(
          (candidate) => candidate.reps === reps && candidate.isSameWeight
        ) ||
          broaderRankedCandidates.find((candidate) => candidate.reps === reps)
      );
    });

    if (numericCurrentWeight != null) {
      selectCandidate(
        broaderRankedCandidates.find(
          (candidate) => candidate.weight < numericCurrentWeight
        )
      );
      selectCandidate(
        broaderRankedCandidates.find((candidate) => candidate.isSameWeight)
      );
      selectCandidate(
        broaderRankedCandidates.find(
          (candidate) => candidate.weight > numericCurrentWeight
        )
      );
    }

    selectCandidate(
      broaderRankedCandidates.find(
        (candidate) => !candidate.clearsProgressionFloor
      )
    );
    broaderRankedCandidates.forEach((candidate) => {
      if (selectedCandidates.length < 8) {
        selectCandidate(candidate);
      }
    });

    return finishCandidates();
  }

  function getTargetRecommendation(exercise, set, setIndex) {
    const cacheKey = `recommendation:${getTargetCalculationCacheKey(
      exercise,
      set,
      setIndex
    )}`;

    if (targetCalculationCache.has(cacheKey)) {
      return targetCalculationCache.get(cacheKey);
    }

    const calculationExercise = getExerciseForCalculation(exercise);
    const previousSet = setIndex > 0 ? exercise.sets?.[setIndex - 1] : null;
    const previousActualWeight = firstPresentValue(previousSet?.actualWeight);
    const previousActualReps = parseSessionNumber(previousSet?.actualReps);
    const previousActualRir = firstPresentValue(previousSet?.actualRir);
    const previousActualE1RM = previousSet
      ? calculateSessionE1RM(
          exercise,
          previousActualWeight,
          previousActualReps,
          previousActualRir
        )
      : null;
    // Stored target fields are snapshots, not the live recommendation input.
    // Always start from the current prescription and its explicit range.
    const targetReps = getSetPrescribedReps(set);
    const targetRir = getSetPrescribedRir(set);
    const minimumReps = getSetMinimumReps(set);
    const targetAttributes = getTargetAttributesForSet(set);
    const adjacentFatigueRatio = getLatestAdjacentFatigueRatio(exercise, setIndex);

    if (
      isDeloadPlanWorkout() &&
      setIndex > 0 &&
      previousSet?.completed &&
      previousActualE1RM != null &&
      adjacentFatigueRatio != null
    ) {
      const recommendation = {
        result: recommendDeloadTargetPrescription({
          allowedRepWindow: 2,
          baselineE1RM: previousActualE1RM,
          bodyWeight: sessionBodyWeight,
          deloadReductionPercent: 0,
          exercise: calculationExercise,
          fatigueRatio: adjacentFatigueRatio,
          maxRepDeviation: targetAttributes.maxRepDeviation,
          minRepDeviation: targetAttributes.minRepDeviation,
          minimumReps: getSetMinimumReps(set),
          normalizeWeight: (weight) =>
            getLoadableWeightForExercise(calculationExercise, weight) ?? weight,
          preferredRepWindow: 2,
          preferredWeight: previousActualWeight,
          setIndex,
          targetReps,
          targetRir,
          weightIncrement: (weight) =>
            getExerciseWeightIncrement(calculationExercise, undefined, weight),
        }),
      };

      targetCalculationCache.set(cacheKey, recommendation);
      return recommendation;
    }

    const baselineE1RM = getLatestMatchingBaselineE1RM(exercise, setIndex);
    const recommendation = {
      baseline:
        baselineE1RM == null
          ? null
          : { e1rm: baselineE1RM, source: "last-completed-sets" },
      result:
        baselineE1RM == null
          ? null
          : recommendTargetPrescription({
              allowedRepWindow: 2,
              bodyWeight: sessionBodyWeight,
              exercise: calculationExercise,
              goalMode: getGoalMode(),
              maxProgressionPercent: targetAttributes.maxProgressionPercent,
              maxRepDeviation: targetAttributes.maxRepDeviation,
              minimumReps,
              minRepDeviation: targetAttributes.minRepDeviation,
              normalizeWeight: (weight) =>
                getLoadableWeightForExercise(calculationExercise, weight) ??
                weight,
              preferredRepWindow: 2,
              previousE1RM: baselineE1RM,
              progressionPercent:
                getGoalMode() === "progress"
                  ? targetAttributes.progressionPercent
                  : 0,
              recentActualWeights: getLatestMatchingActualWeights(exercise),
              targetReps,
              targetRir,
              weightIncrement: (weight) =>
                getExerciseWeightIncrement(
                  calculationExercise,
                  undefined,
                  weight
                ),
            }),
    };

    targetCalculationCache.set(cacheKey, recommendation);
    return recommendation;
  }

  function firstPresentValue(...values) {
    const value = values.find((item) => item != null && item !== "");

    return value == null ? "" : value;
  }

  function formatSetupDefault(value) {
    return value == null || value === "" ? "" : String(value);
  }

  function getSetPrescribedReps(set, fallback = "") {
    return firstPresentValue(set?.prescribedReps, set?.reps, set?.targetReps, fallback);
  }

  function getSetMinimumReps(set, fallback = "") {
    return firstPresentValue(
      set?.prescribedMinimumReps,
      set?.minimumReps,
      set?.minimum_reps,
      set?.targetMinimumReps,
      fallback
    );
  }

  function getSetPrescribedRir(set, fallback = "") {
    return firstPresentValue(set?.prescribedRir, set?.rir, set?.targetRir, fallback);
  }

  function getSetPrescribedRestSeconds(set, fallback = null) {
    const parsed = Number(
      firstPresentValue(
        set?.prescribedRestSeconds,
        set?.restSeconds,
        set?.rest_seconds,
        fallback
      )
    );

    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }

  function getSetTargetReps(set, fallback = "") {
    return firstPresentValue(set?.targetReps, getSetPrescribedReps(set), fallback);
  }

  function getSetPrescribedRepDisplay(set) {
    const maximumReps = getSetPrescribedReps(set);
    const minimumReps = getSetMinimumReps(set);

    return minimumReps && String(minimumReps) !== String(maximumReps)
      ? `${minimumReps}–${maximumReps}`
      : maximumReps;
  }

  function getSetTargetRir(set, fallback = "") {
    return getSetPrescribedRir(set, fallback);
  }

  const getHistoryDefaultsForSet = useCallback((sessionExercise, setIndex) => {
    const latestPerformance =
      getLatestMatchingHistoryPerformance(sessionExercise);
    const historySet = latestPerformance?.exercise?.sets?.[setIndex];

    if (!historySet) {
      return null;
    }

    const sourceWorkoutId =
      latestPerformance?.workout?.id ||
      latestPerformance?.workout?.source_key ||
      latestPerformance?.workout?.sourceKey ||
      "";
    const sourceExerciseId =
      latestPerformance?.exercise?.id ||
      latestPerformance?.exercise?.exerciseId ||
      "";
    const sourceSetId = historySet.id || historySet.setId || setIndex;

    return {
      actualReps: formatSetupDefault(
        firstPresentValue(historySet.actualReps)
      ),
      actualRir: formatSetupDefault(
        firstPresentValue(historySet.actualRir)
      ),
      actualWeight: formatSetupDefault(
        firstPresentValue(historySet.actualWeight)
      ),
      sourceKey: `history:${sourceWorkoutId}:${sourceExerciseId}:${sourceSetId}`,
    };
  }, [getLatestMatchingHistoryPerformance]);

  function isBlankValue(value) {
    return value == null || value === "";
  }

  function valuesMatch(left, right) {
    if (isBlankValue(left) || isBlankValue(right)) {
      return isBlankValue(left) && isBlankValue(right);
    }

    const leftNumber = parseSessionNumber(left);
    const rightNumber = parseSessionNumber(right);

    if (leftNumber != null && rightNumber != null) {
      return Math.abs(leftNumber - rightNumber) < 0.001;
    }

    return String(left) === String(right);
  }

  function getStoredHistoryDefault(set) {
    if (!set?.historyDefaultSourceKey) {
      return null;
    }

    return {
      actualReps: set.historyDefaultActualReps || "",
      actualRir: set.historyDefaultActualRir || "",
      actualWeight: set.historyDefaultActualWeight || "",
      sourceKey: set.historyDefaultSourceKey,
    };
  }

  function buildHistoryDefaultMetadata(defaults) {
    if (!defaults?.sourceKey) {
      return null;
    }

    return {
      actualReps: formatSetupDefault(defaults.actualReps),
      actualRir: formatSetupDefault(defaults.actualRir),
      actualWeight: formatSetupDefault(defaults.actualWeight),
      sourceKey: defaults.sourceKey,
    };
  }

  function stripHistoryDefaultMetadata(set) {
    const nextSet = { ...set };

    HISTORY_DEFAULT_SOURCE_FIELDS.forEach((field) => {
      delete nextSet[field];
    });

    return nextSet;
  }

  function getHistoryDefaultUpdates(set, defaults, previousDefault) {
    const metadata = buildHistoryDefaultMetadata(defaults);

    if (!metadata) {
      return null;
    }

    const sourceChanged =
      previousDefault?.sourceKey &&
      previousDefault.sourceKey !== metadata.sourceKey;
    const defaultChanged =
      previousDefault &&
      (!valuesMatch(previousDefault.actualWeight, metadata.actualWeight) ||
        !valuesMatch(previousDefault.actualReps, metadata.actualReps) ||
        !valuesMatch(previousDefault.actualRir, metadata.actualRir));
    const canReplacePreviousDefault = sourceChanged || defaultChanged;
    const updates = {};

    if (
      metadata.actualWeight &&
      (isBlankValue(set.actualWeight) ||
        (canReplacePreviousDefault &&
          valuesMatch(set.actualWeight, previousDefault.actualWeight)))
    ) {
      updates.actualWeight = metadata.actualWeight;
    }

    if (
      metadata.actualReps &&
      (isBlankValue(set.actualReps) ||
        (canReplacePreviousDefault &&
          valuesMatch(set.actualReps, previousDefault.actualReps)))
    ) {
      updates.actualReps = metadata.actualReps;
    }

    if (
      metadata.actualRir !== "" &&
      (isBlankValue(set.actualRir) ||
        (canReplacePreviousDefault &&
          valuesMatch(set.actualRir, previousDefault.actualRir)))
    ) {
      updates.actualRir = metadata.actualRir;
    }

    if (!Object.keys(updates).length) {
      return null;
    }

    return {
      metadata,
      updates: {
        ...updates,
        historyDefaultActualReps: metadata.actualReps,
        historyDefaultActualRir: metadata.actualRir,
        historyDefaultActualWeight: metadata.actualWeight,
        historyDefaultSourceKey: metadata.sourceKey,
      },
    };
  }

  function actualsMatchPrescription(set, prescription) {
    if (!prescription) {
      return false;
    }

    const actualReps = parseSessionNumber(set.actualReps);
    const targetReps = parseSessionNumber(prescription.reps);

    return (
      !isBlankValue(set.actualWeight) &&
      !isBlankValue(set.actualReps) &&
      !isBlankValue(set.actualRir) &&
      valuesMatch(set.actualWeight, prescription.weight) &&
      actualReps === targetReps &&
      valuesMatch(set.actualRir, prescription.rir)
    );
  }

  function hasCompleteTargetPrescription(set) {
    return (
      !isBlankValue(set.targetWeight) &&
      !isBlankValue(getSetTargetReps(set)) &&
      !isBlankValue(getSetTargetRir(set))
    );
  }

  // Automatic targets are derived from persisted history and the current
  // workout's actual performance. Stored target fields remain a historical
  // snapshot for completed-workout analysis and compatibility, but never
  // override a live automatic recommendation.
  function getSuggestedTargetPrescription(exercise, set, setIndex) {
    const cacheKey = `suggested:${getTargetCalculationCacheKey(
      exercise,
      set,
      setIndex
    )}`;

    if (targetCalculationCache.has(cacheKey)) {
      return targetCalculationCache.get(cacheKey);
    }

    const previousSet = setIndex > 0 ? exercise.sets?.[setIndex - 1] : null;
    const hasPreviousActualPerformance =
      previousSet?.completed &&
      !isBlankValue(previousSet?.actualWeight) &&
      !isBlankValue(previousSet?.actualReps) &&
      !isBlankValue(previousSet?.actualRir);

    if (previousSet && hasPreviousActualPerformance) {
      const liveTarget = getNextSetTargetsAfterCompletion(
        exercise,
        previousSet,
        set
      );

      if (
        !isBlankValue(liveTarget?.targetWeight) &&
        !isBlankValue(liveTarget?.targetReps) &&
        !isBlankValue(liveTarget?.targetRir)
      ) {
        const liveRecommendation = {
          reps: liveTarget.targetReps,
          rir: liveTarget.targetRir,
          weight: liveTarget.targetWeight,
        };

        targetCalculationCache.set(cacheKey, liveRecommendation);
        return liveRecommendation;
      }
    }

    const historicalRecommendation = getTargetRecommendation(
      exercise,
      set,
      setIndex
    ).result?.recommendation;

    if (historicalRecommendation) {
      targetCalculationCache.set(cacheKey, historicalRecommendation);
      return historicalRecommendation;
    }

    const completedPerformanceFallback = getLatestCompletedTargetFallback(
      exercise,
      setIndex
    );

    if (completedPerformanceFallback) {
      targetCalculationCache.set(cacheKey, completedPerformanceFallback);
      return completedPerformanceFallback;
    }

    // Retain a stored value only as a compatibility fallback when the
    // calculation genuinely has no usable completed-history baseline.
    if (hasCompleteTargetPrescription(set)) {
      const compatibilityTarget = {
        reps: getSetTargetReps(set),
        rir: getSetTargetRir(set),
        weight: set.targetWeight,
      };

      targetCalculationCache.set(cacheKey, compatibilityTarget);
      return compatibilityTarget;
    }

    targetCalculationCache.set(cacheKey, null);
    return null;
  }

  function getRankedProgressionAlternativesForSet(exercise, set, setIndex) {
    const cacheKey = `progression:${getTargetCalculationCacheKey(
      exercise,
      set,
      setIndex
    )}`;

    if (targetCalculationCache.has(cacheKey)) {
      return targetCalculationCache.get(cacheKey);
    }

    const previousSet = setIndex > 0 ? exercise.sets?.[setIndex - 1] : null;

    if (
      getGoalMode() !== "progress" ||
      !previousSet ||
      !previousSet.completed
    ) {
      const alternatives = [];

      targetCalculationCache.set(cacheKey, alternatives);
      return alternatives;
    }

    const prescribedReps = parseSessionNumber(
      getSetPrescribedReps(set, getSetPrescribedReps(previousSet))
    );
    const minimumReps = parseSessionNumber(
      getSetMinimumReps(set, getSetMinimumReps(previousSet))
    );

    if (prescribedReps == null) {
      const alternatives = [];

      targetCalculationCache.set(cacheKey, alternatives);
      return alternatives;
    }

    const targetRir = getSetPrescribedRir(set, getSetPrescribedRir(previousSet));
    const targetAttributes = getTargetAttributesForSet(set);
    const actualWeight = firstPresentValue(previousSet.actualWeight);
    const actualReps = parseSessionNumber(previousSet.actualReps);
    const actualRir = firstPresentValue(previousSet.actualRir);
    const actualE1RM = calculateSessionE1RM(
      exercise,
      actualWeight,
      actualReps,
      actualRir
    );
    const currentTargetWeight = firstPresentValue(
      previousSet.actualWeight,
      previousSet.targetWeight
    );
    const latestMatchingSet =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets?.[setIndex];
    const latestMatchingSetE1RM = getHistorySetE1RM(exercise, latestMatchingSet);
    // Use the corresponding historical set where it exists. A workout with
    // fewer recorded sets still needs a bounded target, so fall back to that
    // workout's best set rather than treating every candidate as progression.
    const progressionBaselineE1RM =
      latestMatchingSetE1RM ?? getLatestMatchingMaxE1RM(exercise);
    const progressionCeilingE1RM =
      progressionBaselineE1RM == null
        ? null
        : progressionBaselineE1RM *
          (1 + targetAttributes.maxProgressionPercent);
    const actualExceedsProgressionCeiling =
      actualE1RM != null &&
      progressionCeilingE1RM != null &&
      actualE1RM > progressionCeilingE1RM + 0.0001;
    const effectiveMaxProgressionPercent = actualExceedsProgressionCeiling
      ? Math.max(
          targetAttributes.maxProgressionPercent,
          actualE1RM / progressionBaselineE1RM - 1
        )
      : targetAttributes.maxProgressionPercent;
    const todayBestE1RM = getCurrentWorkoutBestE1RMThroughSet(exercise, setIndex, {
      setId: previousSet.id,
      value: actualE1RM,
    });
    const fatigueRatio = getNormalizedLatestFatigueRatio(exercise, setIndex);
    const adjacentFatigueRatio = getLatestAdjacentFatigueRatio(exercise, setIndex);
    const progressTargetE1RM =
      progressionBaselineE1RM == null
        ? null
        : progressionBaselineE1RM *
          (1 + targetAttributes.progressionPercent);
    const fatigueTargetE1RM =
      actualE1RM != null && adjacentFatigueRatio != null
        ? actualE1RM * adjacentFatigueRatio
        : todayBestE1RM == null
          ? null
          : todayBestE1RM * fatigueRatio;
    const hasClearPriorFatigueDrop =
      (adjacentFatigueRatio ?? fatigueRatio) < CLEAR_FATIGUE_DROP_RATIO;
    const hasExceededTargetEffort =
      parseSessionNumber(actualRir) != null &&
      parseSessionNumber(targetRir) != null &&
      parseSessionNumber(actualRir) < parseSessionNumber(targetRir);
    const automaticCeilingE1RM = hasClearPriorFatigueDrop
      ? actualE1RM
      : actualExceedsProgressionCeiling
        ? actualE1RM + 0.0001
        : null;
    const baselineE1RM =
      progressTargetE1RM != null && fatigueTargetE1RM != null
        ? hasClearPriorFatigueDrop
          ? Math.max(progressionBaselineE1RM || 0, fatigueTargetE1RM)
          : Math.max(progressTargetE1RM, fatigueTargetE1RM)
        : progressTargetE1RM ?? fatigueTargetE1RM ?? actualE1RM;
    const displayedTarget = {
      reps: getSetTargetReps(set),
      rir: getSetTargetRir(set),
      weight: set.targetWeight,
    };
    const displayedTargetE1RM = calculateSessionE1RM(
      exercise,
      "",
      "",
      "",
      displayedTarget.weight,
      displayedTarget.reps,
      displayedTarget.rir
    );

    const alternatives = getRankedProgressionCandidates({
      balanceAroundE1RM: displayedTargetE1RM,
      baselineE1RM,
      currentWeight: currentTargetWeight,
      exercise,
      excludedPrescription: displayedTarget,
      fatigueCeilingE1RM: automaticCeilingE1RM,
      maxProgressionPercent: effectiveMaxProgressionPercent,
      maxRepDeviation: targetAttributes.maxRepDeviation,
      minRepDeviation: targetAttributes.minRepDeviation,
      minimumReps,
      prioritizeSameWeightOneFewerRep:
        hasClearPriorFatigueDrop || hasExceededTargetEffort,
      preferredSameWeightReps:
        actualReps == null ? null : actualReps - 1,
      progressionBaselineE1RM,
      progressionFloorE1RM: hasClearPriorFatigueDrop
        ? progressionBaselineE1RM
        : null,
      prescribedReps,
      targetRir,
    });

    targetCalculationCache.set(cacheKey, alternatives);
    return alternatives;
  }

  function getActualTargetMatchStatus(exercise, set, setIndex) {
    const targetPrescription = getSuggestedTargetPrescription(
      exercise,
      set,
      setIndex
    );

    if (!targetPrescription) {
      return "match";
    }

    if (
      isBlankValue(set.actualWeight) &&
      isBlankValue(set.actualReps) &&
      isBlankValue(set.actualRir)
    ) {
      return "match";
    }

    if (actualsMatchPrescription(set, targetPrescription)) {
      return "suggested";
    }

    const rankedProgressionAlternatives =
      getRankedProgressionAlternativesForSet(exercise, set, setIndex) || [];
    const alternatives =
      rankedProgressionAlternatives.length > 0
        ? rankedProgressionAlternatives
        : getTargetRecommendation(exercise, set, setIndex).result?.alternatives ||
          [];
    const matchesAlternative = alternatives.some((option) =>
      actualsMatchPrescription(set, option)
    );

    return matchesAlternative ? "alternative" : "off-target";
  }

  function formatPrescriptionLabel(prescription) {
    if (!prescription) {
      return "";
    }

    return `${prescription.weight} × ${prescription.reps} @ ${prescription.rir}`;
  }

  function formatPrescriptionValue(value) {
    return isBlankValue(value) ? "—" : String(value);
  }

  function getExercisePrescriptionDisplay(exercise) {
    const targetSet =
      exercise?.sets?.find((set) => !set.isDropSet) || exercise?.sets?.[0];

    const prescribedRestSeconds = getSetPrescribedRestSeconds(targetSet);
    const targetReps = parseTimerReps(getSetPrescribedReps(targetSet));

    return {
      reps: formatPrescriptionValue(getSetPrescribedRepDisplay(targetSet)),
      restSeconds:
        prescribedRestSeconds ||
        (targetReps == null ? null : getRestDurationForReps(targetReps)),
      rir: formatPrescriptionValue(getSetPrescribedRir(targetSet)),
    };
  }

  function parseSessionNumber(value) {
    if (value === "" || value == null) {
      return null;
    }

    const parsed = Number.parseFloat(String(value).replace(/^\+/, ""));

    return Number.isFinite(parsed) ? parsed : null;
  }

  function formatWarmupWeight(value) {
    if (value == null || !Number.isFinite(value)) {
      return "—";
    }

    const displayValue = weightUnit === "kg" ? Number(lbsToKg(value)) : value;

    return Number.isInteger(displayValue)
      ? String(displayValue)
      : displayValue.toFixed(1).replace(/\.0$/, "");
  }

  function formatSessionE1RMDisplay(value) {
    const numericValue = Number(value);

    if (!Number.isFinite(numericValue)) {
      return "—";
    }

    return weightUnit === "kg"
      ? lbsToKg(numericValue.toFixed(1))
      : numericValue.toFixed(1);
  }

  function formatTargetE1RMChangeSuffix(targetE1RM, previousSameSetE1RM) {
    const current = Number(targetE1RM);
    const previous = Number(previousSameSetE1RM);

    if (
      !Number.isFinite(current) ||
      !Number.isFinite(previous) ||
      previous <= 0
    ) {
      return "";
    }

    const percent = ((current - previous) / previous) * 100;
    const formatted = Math.abs(percent).toFixed(1).replace(/\.0$/, "");

    return ` (${percent > 0 ? "+" : percent < 0 ? "-" : ""}${formatted}%)`;
  }

  function formatWarmupPercent(value) {
    return value == null || !Number.isFinite(value)
      ? "—"
      : `${(value * 100).toFixed(1).replace(/\.0$/, "")}%`;
  }

  function chooseWarmupWeight(
    baseE1RM,
    reps,
    rir,
    targetPercent,
    weightIncrement,
    normalizeWeight,
    calculationOptions = {}
  ) {
    const rawWeight = estimateWeightForE1RM(
      baseE1RM * targetPercent,
      reps,
      rir,
      calculationOptions
    );
    const roundedWeight = roundWeightToIncrement(rawWeight, weightIncrement);
    const increment =
      Number(weightIncrement) > 0 ? Number(weightIncrement) : null;
    const candidateWeights = increment
      ? Array.from({ length: 11 }, (_, index) =>
          roundWeightToIncrement(
            Math.max(0, roundedWeight + (index - 5) * increment),
            increment
          )
        )
      : [roundedWeight];
    const candidates = candidateWeights
      .map((candidate) =>
        typeof normalizeWeight === "function"
          ? normalizeWeight(candidate)
          : candidate
      )
      .filter((candidate) => Number.isFinite(candidate) && candidate >= 0)
      .map((candidate) => {
        const e1rm = calculateE1RM(
          candidate,
          reps,
          rir,
          null,
          null,
          null,
          calculationOptions
        );

        return {
          e1rm,
          percent: e1rm / baseE1RM,
          weight: candidate,
        };
      })
      .sort(
        (a, b) =>
          Math.abs(a.percent - targetPercent) -
            Math.abs(b.percent - targetPercent) || a.weight - b.weight
      );

    return candidates[0] || null;
  }

  function chooseWarmupWeightInRange(
    baseE1RM,
    reps,
    rir,
    minPercent,
    maxPercent,
    weightIncrement,
    normalizeWeight,
    calculationOptions = {}
  ) {
    const midpoint = (minPercent + maxPercent) / 2;
    const rawWeight = estimateWeightForE1RM(
      baseE1RM * midpoint,
      reps,
      rir,
      calculationOptions
    );
    const roundedWeight = roundWeightToIncrement(rawWeight, weightIncrement);
    const increment =
      Number(weightIncrement) > 0 ? Number(weightIncrement) : null;
    const candidateWeights = increment
      ? Array.from({ length: 11 }, (_, index) =>
          roundWeightToIncrement(
            Math.max(0, roundedWeight + (index - 5) * increment),
            increment
          )
        )
      : [roundedWeight];
    const candidates = candidateWeights
      .map((candidate) =>
        typeof normalizeWeight === "function"
          ? normalizeWeight(candidate)
          : candidate
      )
      .filter((candidate) => Number.isFinite(candidate) && candidate >= 0)
      .map((candidate) => {
        const e1rm = calculateE1RM(
          candidate,
          reps,
          rir,
          null,
          null,
          null,
          calculationOptions
        );
        const percent = e1rm / baseE1RM;
        const inRange = percent >= minPercent && percent <= maxPercent;
        const rangeDistance =
          percent < minPercent
            ? minPercent - percent
            : percent > maxPercent
            ? percent - maxPercent
            : 0;

        return {
          e1rm,
          inRange,
          percent,
          rangeDistance,
          weight: candidate,
        };
      })
      .sort(
        (a, b) =>
          Number(b.inRange) - Number(a.inRange) ||
          a.rangeDistance - b.rangeDistance ||
          Math.abs(a.percent - midpoint) - Math.abs(b.percent - midpoint) ||
          a.weight - b.weight
      );

    return candidates[0] || null;
  }

  function getWarmupRecommendations(exercise) {
    const calculationExercise = getExerciseForCalculation(exercise);
    const firstSet = exercise?.sets?.[0];

    if (!firstSet) {
      return null;
    }

    const baseWeight = parseSessionNumber(
      firstSet.actualWeight
    );
    const baseReps = parseSessionNumber(
      firstSet.actualReps
    );
    const targetRir = parseSessionNumber(
      firstPresentValue(firstSet.actualRir, 0)
    );
    const baseE1RM = calculateE1RM(
      baseWeight,
      baseReps,
      targetRir,
      null,
      null,
      null,
      {
        bodyWeight: sessionBodyWeight,
        exercise: calculationExercise,
      }
    );
    const weightIncrement = getExerciseWeightIncrement(calculationExercise);
    const normalizeWarmupWeight = (weight) =>
      getLoadableWeightForExercise(calculationExercise, weight) ?? weight;
    const warmupCalculationOptions = {
      bodyWeight: sessionBodyWeight,
      exercise: calculationExercise,
    };

    if (
      baseWeight == null ||
      baseReps == null ||
      targetRir == null ||
      baseE1RM == null
    ) {
      return {
        baseE1RM: null,
        baseReps,
        baseWeight,
        targetRir,
      };
    }

    return {
      baseE1RM,
      baseReps,
      baseWeight,
      options: [
        {
          label: "2 warmup sets",
          sets: [
            {
              note: "35-40% e1RM",
              reps: 9,
              target: chooseWarmupWeightInRange(
                baseE1RM,
                9,
                targetRir,
                0.35,
                0.4,
                weightIncrement,
                normalizeWarmupWeight,
                warmupCalculationOptions
              ),
            },
            {
              note: "Closest to 65% e1RM",
              reps: 7,
              target: chooseWarmupWeight(
                baseE1RM,
                7,
                targetRir,
                0.65,
                weightIncrement,
                normalizeWarmupWeight,
                warmupCalculationOptions
              ),
            },
          ],
        },
        {
          label: "1 warmup set",
          sets: [
            {
              note: "50-55% e1RM",
              reps: 8,
              target: chooseWarmupWeightInRange(
                baseE1RM,
                8,
                targetRir,
                0.5,
                0.55,
                weightIncrement,
                normalizeWarmupWeight,
                warmupCalculationOptions
              ),
            },
          ],
        },
      ],
      targetRir,
    };
  }

  function getReplacementDefaults(oldExerciseId, newExercise) {
    const replacedExercise = session.exercises.find(
      (exercise) => exercise.id === oldExerciseId
    );
    const firstSet = replacedExercise?.sets?.[0] || {};
    const reps = getSetPrescribedReps(firstSet);
    const rir = getSetPrescribedRir(firstSet);

    return {
      minimumReps: formatSetupDefault(getSetMinimumReps(firstSet) || reps),
      reps: formatSetupDefault(reps),
      rir: formatSetupDefault(rir),
      sets: replacedExercise?.sets?.length
        ? String(replacedExercise.sets.length)
        : "",
      weight: getRecommendedTargetWeight(
        newExercise,
        reps,
        rir,
        0,
        getSetMinimumReps(firstSet, reps)
      ),
    };
  }

  function getAddExerciseDefaults(exercise) {
    const previousExercise = session.exercises[session.exercises.length - 1];
    const previousFirstSet = previousExercise?.sets?.[0] || {};
    const planTargets = getPlanTargetValues();
    const reps = firstPresentValue(
      planTargets.reps,
      getSetPrescribedReps(previousFirstSet)
    );
    const minimumReps = firstPresentValue(
      planTargets.minimumReps,
      getSetMinimumReps(previousFirstSet),
      reps
    );
    const rir = firstPresentValue(
      planTargets.rir,
      getSetPrescribedRir(previousFirstSet)
    );

    return {
      minimumReps: formatSetupDefault(minimumReps),
      reps: formatSetupDefault(reps),
      rir: formatSetupDefault(rir),
      sets: "3",
      weight: getRecommendedTargetWeight(exercise, reps, rir, 0, minimumReps),
    };
  }

  const [selectedMuscle, setSelectedMuscle] = useState("");

  const initialActiveSet = getInitialSessionActiveSet(session);
  const initialActiveExerciseId =
    session.activeExerciseId ||
    initialActiveSet?.exerciseId ||
    session.exercises[0]?.id ||
    null;
  const [activeSet, setActiveSet] = useState(initialActiveSet);
  const [activeExerciseId, setActiveExerciseId] = useState(
    initialActiveExerciseId
  );

  const setRowRefs = useRef({});
  const completeWorkoutButtonRef = useRef(null);
  const wasAllSetsCompletedRef = useRef(false);
  const exerciseDragSensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 350,
        tolerance: 8,
      },
    })
  );

  const updateSession = useCallback(
    (updater) => {
      setSessions((prevSessions) =>
        prevSessions.map((s) => (s.id === session.id ? updater(s) : s))
      );
    },
    [session.id, setSessions]
  );

  function prepareExercisePanelTransition(nextExerciseId) {
    if (
      !nextExerciseId ||
      !activeExerciseId ||
      idsMatch(nextExerciseId, activeExerciseId)
    ) {
      return;
    }

    const previousIndex = session.exercises.findIndex((exercise) =>
      idsMatch(exercise.id, activeExerciseId)
    );
    const nextIndex = session.exercises.findIndex((exercise) =>
      idsMatch(exercise.id, nextExerciseId)
    );
    const direction =
      previousIndex >= 0 && nextIndex >= 0 && nextIndex < previousIndex
        ? "previous"
        : "next";

    setExercisePanelTransition((current) => ({
      direction,
      sequence: current.sequence + 1,
    }));
  }

  function setActiveWorkoutFocus(nextActiveSet, nextActiveExerciseId) {
    const resolvedExerciseId =
      nextActiveExerciseId || nextActiveSet?.exerciseId || null;

    prepareExercisePanelTransition(resolvedExerciseId);
    setActiveSet(nextActiveSet || null);
    setActiveExerciseId(resolvedExerciseId);
    setTargetSuggestionPreview(null);
    updateSession((s) => ({
      ...s,
      activeExerciseId: resolvedExerciseId,
      activeSet: nextActiveSet || null,
    }));
  }

  useEffect(() => {
    const previousSetup = historyDefaultSetupRef.current;
    const defaultsSourceChanged =
      !previousSetup ||
      previousSetup.sessionId !== session.id ||
      previousSetup.getHistoryDefaultsForSet !== getHistoryDefaultsForSet;
    const previousExercisesById = new Map(
      (previousSetup?.sessionId === session.id
        ? previousSetup.exercises
        : []
      ).map((exercise) => [String(exercise.id), exercise])
    );
    let hasUpdates = false;
    const nextAppliedDefaults = new Map(appliedHistoryDefaultsRef.current);
    const updatedSetsByExerciseId = new Map();

    session.exercises.forEach((exercise) => {
      const previousExercise = previousExercisesById.get(String(exercise.id));
      const exerciseHistoryChanged =
        !previousExercise ||
        (previousExercise !== exercise &&
          getHistoryPerformanceCacheKey(previousExercise) !==
            getHistoryPerformanceCacheKey(exercise));
      let exerciseChanged = false;
      const sets = exercise.sets.map((set, setIndex) => {
        if (
          !defaultsSourceChanged &&
          !exerciseHistoryChanged &&
          set === previousExercise.sets?.[setIndex]
        ) {
          return set;
        }

        if (set.isDropSet) {
          return set;
        }

        const defaultKey = `${session.id}:${exercise.id}:${set.id}`;
        const previousDefault =
          getStoredHistoryDefault(set) || nextAppliedDefaults.get(defaultKey);

        if (previousDefault?.sourceKey) {
          return set;
        }

        const defaults = getHistoryDefaultsForSet(exercise, setIndex);

        if (!defaults) {
          return set;
        }

        const defaultUpdate = getHistoryDefaultUpdates(
          set,
          defaults,
          previousDefault
        );

        if (!defaultUpdate) {
          return set;
        }

        nextAppliedDefaults.set(defaultKey, defaultUpdate.metadata);
        hasUpdates = true;
        exerciseChanged = true;

        return {
          ...set,
          ...defaultUpdate.updates,
        };
      });

      if (exerciseChanged) {
        updatedSetsByExerciseId.set(String(exercise.id), sets);
      }
    });

    appliedHistoryDefaultsRef.current = nextAppliedDefaults;
    historyDefaultSetupRef.current = {
      exercises: session.exercises,
      getHistoryDefaultsForSet,
      sessionId: session.id,
    };

    if (!hasUpdates) {
      return;
    }

    updateSession((s) => ({
      ...s,
      exercises: s.exercises.map((exercise) => {
        const sets = updatedSetsByExerciseId.get(String(exercise.id));

        return sets ? { ...exercise, sets } : exercise;
      }),
    }));
  }, [
    getHistoryDefaultsForSet,
    session.exercises,
    session.id,
    updateSession,
  ]);

  function idsMatch(left, right) {
    return String(left) === String(right);
  }

  function getExerciseMetadataId(exercise) {
    const exerciseId = exercise?.exerciseId ?? exercise?.id;

    return exerciseId == null || exerciseId === "" ? null : String(exerciseId);
  }

  function getExerciseNote(exercise) {
    if (Object.prototype.hasOwnProperty.call(exercise || {}, "sessionNote")) {
      return String(exercise.sessionNote || "");
    }

    const exerciseId = getExerciseMetadataId(exercise);

    return exerciseId ? String(exerciseMetadata?.[exerciseId]?.note || "") : "";
  }

  function resetSupersetOrders(supersetOrders, groupsToReset) {
    if (!groupsToReset.size) {
      return supersetOrders || {};
    }

    return Object.fromEntries(
      Object.entries(supersetOrders || {}).filter(
        ([group]) => !groupsToReset.has(group)
      )
    );
  }

  function handleExerciseThumbnailDragEnd({ active, over }) {
    window.getSelection?.()?.removeAllRanges();

    if (session.workoutTimerPaused) {
      return;
    }

    if (!over || idsMatch(active.id, over.id)) {
      return;
    }

    updateSession((s) => {
      const exercises = s.exercises || [];
      const activeIndex = exercises.findIndex((exercise) =>
        idsMatch(exercise.id, active.id)
      );
      const overIndex = exercises.findIndex((exercise) =>
        idsMatch(exercise.id, over.id)
      );

      if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
        return s;
      }

      const activeExercise = exercises[activeIndex];
      const activeGroup = activeExercise.supersetGroup || null;
      const groupsToReset = new Set();
      let nextExercises;

      if (activeGroup) {
        const groupExercises = exercises.filter(
          (exercise) => exercise.supersetGroup === activeGroup
        );
        const firstGroupExercise = groupExercises[0];
        const isSupersetLeader = idsMatch(firstGroupExercise?.id, active.id);

        if (isSupersetLeader) {
          if (groupExercises.some((exercise) => idsMatch(exercise.id, over.id))) {
            return s;
          }

          const remainingExercises = exercises.filter(
            (exercise) => exercise.supersetGroup !== activeGroup
          );
          const remainingOverIndex = remainingExercises.findIndex((exercise) =>
            idsMatch(exercise.id, over.id)
          );

          if (remainingOverIndex < 0) {
            return s;
          }

          const insertIndex =
            activeIndex < overIndex ? remainingOverIndex + 1 : remainingOverIndex;

          nextExercises = [
            ...remainingExercises.slice(0, insertIndex),
            ...groupExercises,
            ...remainingExercises.slice(insertIndex),
          ];
        } else {
          groupsToReset.add(activeGroup);
          nextExercises = arrayMove(exercises, activeIndex, overIndex).map(
            (exercise) =>
              idsMatch(exercise.id, active.id)
                ? {
                    ...exercise,
                    supersetGroup: null,
                  }
                : exercise
          );
        }
      } else {
        nextExercises = arrayMove(exercises, activeIndex, overIndex);
      }

      return {
        ...s,
        templateChanged: true,
        supersetOrders: resetSupersetOrders(s.supersetOrders, groupsToReset),
        exercises: nextExercises,
      };
    });
  }

  const updateActual = useCallback(
    (exerciseId, setId, field, value) => {
      if (session.workoutTimerPaused) {
        return;
      }

      appliedHistoryDefaultsRef.current.delete(`${session.id}:${exerciseId}:${setId}`);

      updateSession((s) => ({
        ...s,

        exercises: s.exercises.map((ex) => {
          if (ex.id !== exerciseId) {
            return ex;
          }

          const editedSetIndex = ex.sets.findIndex((set) => set.id === setId);
          let nextSets = ex.sets.map((set) =>
            set.id === setId
              ? stripHistoryDefaultMetadata({
                  ...set,
                  [field]: value,
                  ...(field === "actualWeight" && set.isDropSet
                    ? { dropWeightManuallyEdited: true }
                    : {}),
                })
              : set
          );

          if (field === "actualWeight") {
            const finalWorkingSetIndex = nextSets.findLastIndex(
              (set) => !set.isDropSet
            );

            if (editedSetIndex >= finalWorkingSetIndex) {
              const libraryExercise =
                exerciseLibrary.find(
                  (item) => String(item.id) === String(ex.exerciseId)
                ) || ex;
              const calculationExercise = { ...libraryExercise, ...ex };
              let sourceWeight = parseSessionNumber(
                nextSets[finalWorkingSetIndex]?.actualWeight ||
                  nextSets[finalWorkingSetIndex]?.targetWeight
              );

              nextSets = nextSets.map((set, index) => {
                if (!set.isDropSet || index <= finalWorkingSetIndex) {
                  return set;
                }

                const hasPersistedManualOverride =
                  !isBlankValue(set.actualWeight) &&
                  !isBlankValue(set.targetWeight) &&
                  !valuesMatch(set.actualWeight, set.targetWeight);

                if (
                  set.dropWeightManuallyEdited ||
                  hasPersistedManualOverride
                ) {
                  sourceWeight = parseSessionNumber(
                    set.actualWeight || set.targetWeight
                  );
                  return set;
                }

                if (sourceWeight == null) {
                  return set;
                }

                const nextWeight = String(
                  roundWeightToIncrement(
                    sourceWeight * 0.8,
                    getExerciseWeightIncrement(
                      calculationExercise,
                      undefined,
                      sourceWeight
                    )
                  )
                );
                sourceWeight = parseSessionNumber(nextWeight);

                return {
                  ...set,
                  actualWeight: nextWeight,
                  targetWeight: nextWeight,
                };
              });
            }
          }

          return { ...ex, sets: nextSets };
        }),
      }));
    },
    [exerciseLibrary, session.id, session.workoutTimerPaused, updateSession]
  );

  function applyTargetToActual(exerciseId, setId) {
    const exercise = session.exercises.find((ex) => ex.id === exerciseId);
    const set = exercise?.sets.find((item) => item.id === setId);
    const setIndex = exercise?.sets.findIndex((item) => item.id === setId);

    if (!set || setIndex == null || setIndex < 0) {
      return;
    }

    const suggestedTarget = getSuggestedTargetPrescription(
      exercise,
      set,
      setIndex
    );

    if (!suggestedTarget) {
      return;
    }

    applyTargetSelection(exerciseId, setId, {
      reps: set.isDropSet ? "" : suggestedTarget.reps,
      rir: set.isDropSet ? "" : suggestedTarget.rir,
      weight: suggestedTarget.weight,
    }, "suggested");
  }

  function applyDropSetTargetWeight(exerciseId, setId) {
    const exercise = session.exercises.find((ex) => ex.id === exerciseId);
    const set = exercise?.sets.find((item) => item.id === setId);

    if (!set?.isDropSet) {
      return;
    }

    applyPrescriptionToActual(exerciseId, setId, {
      reps: set.actualReps,
      rir: set.actualRir,
      weight: set.targetWeight,
    });
  }

  function buildTargetSnapshot(exercise, prescription) {
    const weight = formatSetupDefault(prescription.weight);
    const reps = formatSetupDefault(prescription.reps);
    const rir = formatSetupDefault(prescription.rir);
    const e1rm = calculateSessionE1RM(exercise, weight, reps, rir);

    return {
      e1rm: Number.isFinite(e1rm) ? e1rm : null,
      reps,
      rir,
      weight,
    };
  }

  function applyTargetSelection(exerciseId, setId, prescription, source) {
    const exercise = session.exercises.find((item) => item.id === exerciseId);
    const set = exercise?.sets.find((item) => item.id === setId);

    if (!exercise || !set) {
      return;
    }

    // Take both snapshots here, at the explicit choice. Later target
    // recalculation must never change the recommendation being compared.
    const suggested = buildTargetSnapshot(exercise, {
      reps: set.isDropSet ? "" : getSetTargetReps(set),
      rir: set.isDropSet ? "" : getSetTargetRir(set),
      weight: set.targetWeight,
    });
    const selected = buildTargetSnapshot(exercise, prescription);
    const selectedVsSuggestedE1RMPct =
      suggested.e1rm != null && suggested.e1rm !== 0 && selected.e1rm != null
        ? Number(
            (((selected.e1rm - suggested.e1rm) / suggested.e1rm) * 100).toFixed(2)
          )
        : null;

    applyPrescriptionToActual(exerciseId, setId, prescription, {
      selected,
      selectedVsSuggestedE1RMPct,
      source,
      suggested,
    });
  }

  function applyPrescriptionToActual(
    exerciseId,
    setId,
    prescription,
    targetSelection = null
  ) {
    appliedHistoryDefaultsRef.current.delete(`${session.id}:${exerciseId}:${setId}`);

    updateSession((s) => ({
      ...s,
      exercises: s.exercises.map((ex) =>
        ex.id === exerciseId
          ? {
              ...ex,
              sets: ex.sets.map((set) =>
                set.id === setId
                  ? stripHistoryDefaultMetadata({
                      ...set,
                      actualReps: formatSetupDefault(prescription.reps),
                      actualRir: formatSetupDefault(prescription.rir),
                      actualWeight: formatSetupDefault(prescription.weight),
                      ...(targetSelection
                        ? {
                            selectedTargetE1RM: targetSelection.selected.e1rm,
                            selectedTargetReps: targetSelection.selected.reps,
                            selectedTargetRir: targetSelection.selected.rir,
                            selectedTargetWeight: targetSelection.selected.weight,
                            selectedVsSuggestedE1RMPct:
                              targetSelection.selectedVsSuggestedE1RMPct,
                            suggestedTargetE1RM: targetSelection.suggested.e1rm,
                            suggestedTargetReps: targetSelection.suggested.reps,
                            suggestedTargetRir: targetSelection.suggested.rir,
                            suggestedTargetWeight: targetSelection.suggested.weight,
                            targetSelectionSource: targetSelection.source,
                          }
                        : {}),
                    })
                  : set
              ),
            }
          : ex
      ),
    }));
  }

  function shouldUpdatePlanPrescriptionWeek(week, currentWeek) {
    const weekNumber = Number(week.weekNumber);

    return week.isDeload
      ? weekNumber === currentWeek
      : weekNumber >= currentWeek;
  }

  function updateWeeklyPrescriptions(weeklyPrescriptions, currentWeek, updates) {
    if (!Array.isArray(weeklyPrescriptions)) {
      return weeklyPrescriptions;
    }

    return weeklyPrescriptions.map((week) => {
      if (!shouldUpdatePlanPrescriptionWeek(week, currentWeek)) {
        return week;
      }

      const nextWeek = { ...week };

      Object.entries(updates).forEach(([field, value]) => {
        if (!isBlankValue(value)) {
          nextWeek[field] = value;
        }
      });

      return nextWeek;
    });
  }

  function updateExercisePrescription(exerciseId, field, value) {
    if (session.workoutTimerPaused) {
      return;
    }

    const nextValue = formatSetupDefault(value);
    const prescriptionField = field === "prescribedRir" ? "rir" : "reps";

    updateSession((s) => ({
      ...s,
      prescriptionEditFieldsByExercise: {
        ...(s.prescriptionEditFieldsByExercise || {}),
        [exerciseId]: [
          ...new Set([
            ...(s.prescriptionEditFieldsByExercise?.[exerciseId] || []),
            prescriptionField,
          ]),
        ],
      },
      exercises: s.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) {
          return exercise;
        }

        const hasIncompleteSets = exercise.sets.some((set) => !set.completed);

        return {
          ...exercise,
          ...(session.planId && Array.isArray(exercise.weeklyPrescriptions)
            ? {
                weeklyPrescriptions: updateWeeklyPrescriptions(
                  exercise.weeklyPrescriptions,
                  Number(session.planWeek || getLinkedPlan()?.currentWeek || 1),
                  { [prescriptionField]: nextValue }
                ),
              }
            : {}),
          sets: exercise.sets.map((set, setIndex) => {
            if (hasIncompleteSets && set.completed) {
              return set;
            }

            const prescribedReps =
              field === "prescribedReps"
                ? nextValue
                : getSetPrescribedReps(set);
            const prescribedRir =
              field === "prescribedRir" ? nextValue : getSetPrescribedRir(set);
            const recommendation = getRecommendedTargetPrescription(
              exercise,
              prescribedReps,
              prescribedRir,
              setIndex,
              getSetMinimumReps(set, prescribedReps),
              getTargetAttributesForSet(set)
            );

            return {
              ...set,
              [field]: nextValue,
              [prescriptionField]: nextValue,
              targetReps: formatSetupDefault(
                recommendation?.reps ?? prescribedReps
              ),
              targetRir: formatSetupDefault(
                recommendation?.rir ?? prescribedRir
              ),
              targetWeight:
                recommendation?.weight != null
                  ? String(recommendation.weight)
                  : set.targetWeight,
            };
          }),
        };
      }),
    }));
  }

  function openTargetAlternatives(exercise, set, setIndex) {
    const recommendation = getTargetRecommendation(exercise, set, setIndex);
    const current = getLatestActualForSet(exercise, setIndex);
    const previousSameSetE1RM = getPreviousSameSetE1RM(exercise, setIndex);
    const targetPrescription = getSuggestedTargetPrescription(
      exercise,
      set,
      setIndex
    );
    const suggested = {
      e1rm: calculateSessionE1RM(
        exercise,
        "",
        "",
        "",
        targetPrescription?.weight,
        targetPrescription?.reps,
        targetPrescription?.rir
      ),
      reps: targetPrescription?.reps ?? getSetTargetReps(set),
      rir: targetPrescription?.rir ?? getSetTargetRir(set),
      weight: targetPrescription?.weight ?? set.targetWeight,
    };
    let alternatives = recommendation.result?.alternatives || [];
    const rankedProgressionAlternatives =
      getRankedProgressionAlternativesForSet(exercise, set, setIndex) || [];

    if (rankedProgressionAlternatives.length > 0) {
      alternatives = rankedProgressionAlternatives;
    }

    const targetOptions = [
      { ...suggested, isSuggested: true },
      ...alternatives
        .filter(
          (option) =>
            !(
              valuesMatch(option.weight, suggested.weight) &&
              valuesMatch(option.reps, suggested.reps) &&
              valuesMatch(option.rir, suggested.rir)
            )
        )
        .map((option) => ({ ...option, isSuggested: false })),
    ].sort((a, b) => (b.e1rm ?? -Infinity) - (a.e1rm ?? -Infinity));

    window.getSelection?.()?.removeAllRanges();

    setTargetSuggestionPreview(null);
    setTargetAlternativesClosing(false);
    setTargetAlternativesData({
      alternatives,
      current,
      exerciseId: exercise.id,
      previousSameSetE1RM,
      setId: set.id,
      suggested,
      targetOptions,
    });
  }

  function closeTargetAlternatives({ immediate = false } = {}) {
    if (immediate) {
      setTargetAlternativesClosing(false);
      setTargetAlternativesData(null);
      return;
    }

    setTargetAlternativesClosing(true);
  }

  function openPlateLoadingCalculator(exercise, set) {
    if (!exercise || !set) {
      return;
    }

    const weight = firstPresentValue(set.actualWeight, set.targetWeight);

    setPlateCalculatorClosing(false);
    setPlateCalculatorData({
      equipmentId: getExercisePlateCalculatorEquipmentId(exercise),
      exerciseId: exercise.id,
      exerciseName: exercise.name || "Exercise",
      setId: set.id,
      weight: isBlankValue(weight) ? "" : String(weight),
    });
  }

  function openWarmupPlateLoadingCalculator(exercise, option) {
    const warmupLoadContexts = (option?.sets || [])
      .filter((warmupSet) => Number.isFinite(Number(warmupSet.target?.weight)))
      .map((warmupSet) => ({
        baseE1RM: warmupRecommendations?.baseE1RM || null,
        bodyWeight: sessionBodyWeight,
        exercise: getExerciseForCalculation(exercise),
        reps: warmupSet.reps,
        rir: warmupRecommendations?.targetRir,
        weight: warmupSet.target.weight,
      }));
    const weights = warmupLoadContexts.map((context) => context.weight);

    if (!exercise || weights.length === 0) {
      return;
    }

    const targetSet =
      exercise.sets?.find((set) => idsMatch(activeSet?.setId, set.id)) ||
      exercise.sets?.find((set) => !set.completed) ||
      exercise.sets?.[0];

    setPlateCalculatorClosing(false);
    setPlateCalculatorData({
      equipmentId: getExercisePlateCalculatorEquipmentId(exercise),
      exerciseId: exercise.id,
      exerciseName: exercise.name || "Exercise",
      fixedWeights: weights.map((weight) => String(weight)),
      setId: targetSet?.id || null,
      subtitle: option?.label || "Warmup sets",
      warmupLoadContexts,
      weight: String(weights.at(-1)),
    });
  }

  function closePlateLoadingCalculator({ immediate = false } = {}) {
    if (immediate) {
      setPlateCalculatorClosing(false);
      setPlateCalculatorData(null);
      return;
    }

    setPlateCalculatorClosing(true);
  }

  function applyManualLoadingToCurrentSet(weight) {
    if (session.workoutTimerPaused) {
      return;
    }

    const exerciseId = plateCalculatorData?.exerciseId;
    const setId = plateCalculatorData?.setId;

    if (!exerciseId || !setId) {
      return;
    }

    const nextWeight = formatSetupDefault(weight);
    appliedHistoryDefaultsRef.current.delete(`${session.id}:${exerciseId}:${setId}`);

    updateSession((s) => ({
      ...s,
      exercises: s.exercises.map((exercise) => {
        if (!idsMatch(exercise.id, exerciseId)) {
          return exercise;
        }

        return {
          ...exercise,
          sets: exercise.sets.map((set) => {
            if (!idsMatch(set.id, setId)) {
              return set;
            }

            const updatedSet = stripHistoryDefaultMetadata({
              ...set,
              actualWeight: nextWeight,
            });

            return updatedSet;
          }),
        };
      }),
    }));

    if (activeSet && idsMatch(activeSet.setId, setId)) {
      setActiveSet({
        ...activeSet,
        actualWeight: nextWeight,
      });
    }

    closePlateLoadingCalculator();
  }

  useEffect(() => {
    if (!plateCalculatorClosing) {
      return undefined;
    }

    const closeTimer = window.setTimeout(() => {
      setPlateCalculatorClosing(false);
      setPlateCalculatorData(null);
    }, 850);

    return () => window.clearTimeout(closeTimer);
  }, [plateCalculatorClosing]);

  function cancelTargetPressTimer() {
    if (targetPressTimerRef.current) {
      clearTimeout(targetPressTimerRef.current);
      targetPressTimerRef.current = null;
    }
  }

  useEffect(() => {
    if (!activeSet) return;

    const exercise = session.exercises.find(
      (ex) => ex.id === activeSet.exerciseId
    );

    const setIndex = exercise?.sets.findIndex((s) => s.id === activeSet.setId);

    const currentSet = exercise?.sets[setIndex];

    if (!exercise || !currentSet || setIndex < 0) {
      return;
    }

    if (currentSet.isDropSet) {
      return;
    }

    const defaultKey = `${session.id}:${exercise.id}:${currentSet.id}`;
    const defaults = getHistoryDefaultsForSet(exercise, setIndex) || {
      actualReps: formatSetupDefault(getSetTargetReps(currentSet)),
      actualRir: formatSetupDefault(getSetTargetRir(currentSet)),
      actualWeight: "",
      sourceKey: `target:${defaultKey}`,
    };
    const defaultUpdate = getHistoryDefaultUpdates(
      currentSet,
      defaults,
      getStoredHistoryDefault(currentSet) ||
        appliedHistoryDefaultsRef.current.get(defaultKey)
    );

    if (!defaultUpdate) {
      return;
    }

    appliedHistoryDefaultsRef.current.set(defaultKey, defaultUpdate.metadata);

    updateSession((s) => ({
      ...s,
      exercises: s.exercises.map((ex) =>
        ex.id === exercise.id
          ? {
              ...ex,
              sets: ex.sets.map((set) =>
                set.id === currentSet.id
                  ? {
                      ...set,
                      ...defaultUpdate.updates,
                    }
                  : set
              ),
            }
          : ex
      ),
    }));
  }, [
    activeSet,
    getHistoryDefaultsForSet,
    session.exercises,
    session.id,
    updateSession,
  ]);

  const [expandedNotes, setExpandedNotes] = useState({});

  const [replacingExerciseId, setReplacingExerciseId] = useState(null);

  const [confirmComplete, setConfirmComplete] = useState(false);
  const [showSupersetEditor, setShowSupersetEditor] = useState(false);

  function openExerciseNoteEditor(exercise) {
    if (session.workoutTimerPaused) {
      return;
    }

    setExpandedNotes((notes) => ({
      ...notes,
      [exercise.id]: true,
    }));
  }

  function acceptExerciseNoteEdit(exercise, note) {
    const exerciseMetadataId = getExerciseMetadataId(exercise);

    if (note !== getExerciseNote(exercise)) {
      updateSession((currentSession) => ({
        ...currentSession,
        exercises: currentSession.exercises.map((currentExercise) =>
          idsMatch(currentExercise.id, exercise.id)
            ? { ...currentExercise, sessionNote: note }
            : currentExercise
        ),
      }));
    }

    if (exerciseMetadataId) {
      setExerciseMetadata((currentMetadata) => ({
        ...currentMetadata,
        [exerciseMetadataId]: {
          ...(currentMetadata?.[exerciseMetadataId] || {}),
          note,
        },
      }));

    }

    setExpandedNotes((notes) => ({
      ...notes,
      [exercise.id]: false,
    }));
  }

  function cancelExerciseNoteEdit(exercise) {
    setExpandedNotes((notes) => ({
      ...notes,
      [exercise.id]: false,
    }));
  }

  const [showCreateExercise, setShowCreateExercise] = useState(false);

  const [newExercise, setNewExercise] = useState({
    name: "",
    muscle: "",
    equipment: "",
  });

  const [confirmExitWorkout, setConfirmExitWorkout] = useState(false);
  const [sessionActionsOpen, setSessionActionsOpen] = useState(false);
  const [sessionActionsClosing, setSessionActionsClosing] = useState(false);
  const [targetAttributesExpanded, setTargetAttributesExpanded] =
    useState(false);
  const [historyReferenceSourceByExercise, setHistoryReferenceSourceByExercise] =
    useState({});

  const [pendingDeleteSet, setPendingDeleteSet] = useState(null);

  const [pendingDeleteExercise, setPendingDeleteExercise] = useState(null);

  const [editingSessionName, setEditingSessionName] = useState(false);

  const [sessionNameDraft, setSessionNameDraft] = useState(
    session.templateName || ""
  );

  const [restMinutes, setRestMinutes] = useState(1);

  const [restRemainder, setRestRemainder] = useState(30);

  const [restSeconds, setRestSeconds] = useState(90);
  const restSecondsRef = useRef(90);
  const localRestTimerAdjustmentUntilRef = useRef(0);
  const nativeRestTimerCommandQueueRef = useRef(Promise.resolve());
  const nativeRestTimerCommandPendingRef = useRef(false);
  const nativeRestTimerCommandSequenceRef = useRef(0);
  const nativeRestTimerReconcileSequenceRef = useRef(0);
  const [restTimerRunDuration, setRestTimerRunDuration] = useState(90);
  const [restTimerProgressTotal, setRestTimerProgressTotal] = useState(90);
  const restTimerProgressTotalRef = useRef(90);

  const [timerRunning, setTimerRunning] = useState(false);

  const [timerFinished, setTimerFinished] = useState(false);

  const [timerPaused, setTimerPaused] = useState(false);

  const [timerStartedAt, setTimerStartedAt] = useState(null);

  const [timerExpiredAt, setTimerExpiredAt] = useState(null);

  const [spotifyState, setSpotifyState] = useState({
    available: false,
    authorized: false,
    connected: false,
  });
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [expandedSessionUtility, setExpandedSessionUtility] = useState(null);

  const [restComplete, setRestComplete] = useState(false);
  const [pauseReminderOpen, setPauseReminderOpen] = useState(false);
  const [pauseWarningFlash, setPauseWarningFlash] = useState(false);
  const pauseReminderHandledKeyRef = useRef(null);
  const [inactivityReminderOpen, setInactivityReminderOpen] = useState(false);
  const [inactivityWarningFlash, setInactivityWarningFlash] = useState(false);
  const inactivityReminderHandledKeyRef = useRef(null);

  const queueNativeRestTimerCommand = useCallback((command) => {
    const commandSequence = nativeRestTimerCommandSequenceRef.current + 1;
    nativeRestTimerCommandSequenceRef.current = commandSequence;
    nativeRestTimerReconcileSequenceRef.current += 1;
    nativeRestTimerCommandPendingRef.current = true;

    const queuedCommand = nativeRestTimerCommandQueueRef.current
      .catch(() => false)
      .then(command)
      .catch((error) => {
        console.warn("Native rest timer command failed:", error);
        return false;
      })
      .finally(() => {
        if (
          nativeRestTimerCommandSequenceRef.current === commandSequence
        ) {
          nativeRestTimerCommandPendingRef.current = false;
        }
      });

    nativeRestTimerCommandQueueRef.current = queuedCommand;
    return queuedCommand;
  }, []);

  useEffect(() => {
    restSecondsRef.current = restSeconds;
  }, [restSeconds]);

  useEffect(() => {
    restTimerProgressTotalRef.current = restTimerProgressTotal;
  }, [restTimerProgressTotal]);
  const updateSpotifyState = useCallback((nextState) => {
    setSpotifyState((current) => {
      const next = {
        ...current,
        ...nextState,
        playbackStateReceivedAtMs: Date.now(),
      };

      // The native bridge omits `error` when it has recovered. Remove a
      // previous connection error rather than retaining it beside live track
      // metadata in the expanded Spotify panel.
      if (nextState.connected && !nextState.error) {
        delete next.error;
      }

      return next;
    });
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
      const state =
        direction === "next"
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

  async function requestRestNotificationPermission() {
    if (canUseNativeRestNotifications() || !("Notification" in window)) {
      return "unsupported";
    }

    if (Notification.permission === "default") {
      return Notification.requestPermission();
    }

    return Notification.permission;
  }

  async function showRestCompleteNotification() {
    if (
      canUseNativeRestNotifications() ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return false;
    }

    const options = {
      body: "Ready for next set",
      icon: REST_NOTIFICATION_ICON,
      tag: "workout-rest-complete",
      renotify: true,
    };

    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.ready;

        if (registration?.showNotification) {
          await registration.showNotification("Rest complete", options);
          return true;
        }
      }
    } catch (error) {
      console.warn("Service-worker notification failed:", error);
    }

    try {
      new Notification("Rest complete", options);
      return true;
    } catch (error) {
      console.warn("Page notification failed:", error);
      return false;
    }
  }

  function toggleWorkoutTimerPaused() {
    const nowIso = new Date().toISOString();

    updateSession((s) => {
      if (s.workoutTimerPaused) {
        return {
          ...s,
          workoutTimerPaused: false,
          workoutTimerPausedAtIso: null,
          workoutPauseReminderStartedAtIso: null,
          workoutInactivityReminderStartedAtIso: nowIso,
          workoutTimerResumedAtIso: nowIso,
        };
      }

      const durationSeconds = getWorkoutDurationSeconds(s);

      return {
        ...s,
        workoutTimerBaseSeconds: durationSeconds,
        workoutTimerPaused: true,
        workoutTimerPausedAtIso: nowIso,
        workoutPauseReminderStartedAtIso: nowIso,
        workoutTimerResumedAtIso: null,
      };
    });
  }

  useEffect(() => {
    if (!session.workoutTimerPaused) {
      pauseReminderHandledKeyRef.current = null;
      setPauseReminderOpen(false);
      setPauseWarningFlash(false);
      void cancelWorkoutPauseNotification();
      return undefined;
    }

    const reminderStartedAtIso =
      session.workoutPauseReminderStartedAtIso ||
      session.workoutTimerPausedAtIso;
    const reminderStartedAtMs = reminderStartedAtIso
      ? new Date(reminderStartedAtIso).getTime()
      : NaN;

    if (!Number.isFinite(reminderStartedAtMs)) {
      return undefined;
    }

    const reminderKey = `${session.id}:${reminderStartedAtIso}`;
    const elapsedSeconds = Math.max(
      0,
      (Date.now() - reminderStartedAtMs) / 1000
    );
    const remainingSeconds = Math.max(
      0,
      WORKOUT_PAUSE_REMINDER_SECONDS - elapsedSeconds
    );

    if (remainingSeconds > 0) {
      void scheduleWorkoutPauseNotification(
        remainingSeconds,
        WORKOUT_PAUSE_REMINDER_SECONDS
      );
    }

    const showReminder = () => {
      if (pauseReminderHandledKeyRef.current === reminderKey) {
        return;
      }

      pauseReminderHandledKeyRef.current = reminderKey;
      setPauseWarningFlash(true);
      setPauseReminderOpen(true);
      void triggerNativeWarningHaptic();
      window.setTimeout(() => setPauseWarningFlash(false), 1200);
    };

    const timeoutId = window.setTimeout(showReminder, remainingSeconds * 1000);

    return () => {
      window.clearTimeout(timeoutId);
      void cancelWorkoutPauseNotification();
    };
  }, [
    session.id,
    session.workoutPauseReminderStartedAtIso,
    session.workoutTimerPaused,
    session.workoutTimerPausedAtIso,
  ]);

  useEffect(() => {
    if (session.workoutTimerPaused) {
      inactivityReminderHandledKeyRef.current = null;
      setInactivityReminderOpen(false);
      setInactivityWarningFlash(false);
      void cancelWorkoutInactivityNotification();
      return undefined;
    }

    const reminderStartedAtIso =
      session.workoutInactivityReminderStartedAtIso ||
      session.workoutStartedAtIso ||
      session.startedAtIso;
    const reminderStartedAtMs = reminderStartedAtIso
      ? new Date(reminderStartedAtIso).getTime()
      : NaN;

    if (!Number.isFinite(reminderStartedAtMs)) {
      return undefined;
    }

    const reminderKey = `${session.id}:${reminderStartedAtIso}`;
    const elapsedSeconds = Math.max(
      0,
      (Date.now() - reminderStartedAtMs) / 1000
    );
    const remainingSeconds = Math.max(
      0,
      WORKOUT_INACTIVITY_REMINDER_SECONDS - elapsedSeconds
    );

    if (remainingSeconds > 0) {
      void scheduleWorkoutInactivityNotification(remainingSeconds);
    }

    const showReminder = () => {
      if (inactivityReminderHandledKeyRef.current === reminderKey) {
        return;
      }

      inactivityReminderHandledKeyRef.current = reminderKey;
      setInactivityWarningFlash(true);
      setInactivityReminderOpen(true);
      void triggerNativeWarningHaptic();
      window.setTimeout(() => setInactivityWarningFlash(false), 1200);
    };

    const timeoutId = window.setTimeout(showReminder, remainingSeconds * 1000);

    return () => {
      window.clearTimeout(timeoutId);
      void cancelWorkoutInactivityNotification();
    };
  }, [
    session.id,
    session.startedAtIso,
    session.workoutInactivityReminderStartedAtIso,
    session.workoutStartedAtIso,
    session.workoutTimerPaused,
  ]);

  useEffect(
    () => () => {
      if (targetPressTimerRef.current) {
        clearTimeout(targetPressTimerRef.current);
      }
    },
    []
  );

  useEffect(
    () => () => {
      void queueNativeRestTimerCommand(() => endNativeRestTimerLiveActivity());
    },
    [queueNativeRestTimerCommand]
  );

  useEffect(() => {
    let disposed = false;

    async function reconcileNativeRestTimer() {
      if (
        disposed ||
        document.visibilityState !== "visible" ||
        nativeRestTimerCommandPendingRef.current
      ) {
        return;
      }

      const reconcileSequence =
        nativeRestTimerReconcileSequenceRef.current + 1;
      nativeRestTimerReconcileSequenceRef.current = reconcileSequence;
      const nativeState = await getNativeRestTimerLiveActivityState();

      if (
        disposed ||
        nativeRestTimerReconcileSequenceRef.current !== reconcileSequence ||
        nativeRestTimerCommandPendingRef.current ||
        !nativeState?.active
      ) {
        return;
      }

      if (Date.now() < localRestTimerAdjustmentUntilRef.current) {
        return;
      }

      const seconds = Math.max(0, Number(nativeState.seconds) || 0);

      if (seconds > restTimerProgressTotalRef.current) {
        restTimerProgressTotalRef.current = seconds;
        setRestTimerProgressTotal(seconds);
      }

      if (!nativeState.paused && seconds <= 0) {
        const endsAtMs = Number(nativeState.endsAtMs) || Date.now();
        const completionKey = String(endsAtMs);
        const overdueSeconds = Math.max(
          0,
          Math.floor((Date.now() - endsAtMs) / 1000)
        );

        restSecondsRef.current = overdueSeconds;
        setRestSeconds(overdueSeconds);
        setTimerExpiredAt(endsAtMs);
        setTimerFinished(true);
        setTimerPaused(false);
        setTimerRunning(false);
        setTimerStartedAt(null);
        void queueNativeRestTimerCommand(() => endNativeRestTimerLiveActivity());

        if (nativeRestCompletionHandledRef.current !== completionKey) {
          nativeRestCompletionHandledRef.current = completionKey;
          setRestComplete(true);
          window.setTimeout(() => setRestComplete(false), 1200);
        }
        return;
      }

      restSecondsRef.current = seconds;
      setRestSeconds(seconds);
      setRestTimerRunDuration(seconds);
      setTimerExpiredAt(null);
      setTimerFinished(false);
      setTimerPaused(Boolean(nativeState.paused));
      setTimerRunning(!nativeState.paused && seconds > 0);
      if (nativeState.paused) {
        setTimerStartedAt(null);
        return;
      }

      setTimerStartedAt(Date.now());
    }

    // The JavaScript countdown drives the visible timer while this view is
    // open. The native Live Activity owns its own timing in the background,
    // so reconciling at lifecycle and timer-state boundaries preserves
    // recovery without crossing the native bridge every second.
    const reconcileWhenVisible = () => {
      void reconcileNativeRestTimer();
    };
    const watchdog =
      timerRunning || timerPaused
        ? window.setInterval(
            reconcileWhenVisible,
            REST_TIMER_NATIVE_WATCHDOG_INTERVAL_MS
          )
        : null;

    void reconcileNativeRestTimer();
    document.addEventListener("visibilitychange", reconcileWhenVisible);
    window.addEventListener("focus", reconcileWhenVisible);
    window.addEventListener("pageshow", reconcileWhenVisible);

    return () => {
      disposed = true;
      if (watchdog != null) {
        window.clearInterval(watchdog);
      }
      document.removeEventListener("visibilitychange", reconcileWhenVisible);
      window.removeEventListener("focus", reconcileWhenVisible);
      window.removeEventListener("pageshow", reconcileWhenVisible);
    };
  }, [queueNativeRestTimerCommand, timerPaused, timerRunning]);

  useEffect(() => {
    if (!timerRunning && !timerPaused && !timerFinished) {
      setTimeout(() => {
        const configuredSeconds = restMinutes * 60 + restRemainder;
        restSecondsRef.current = configuredSeconds;
        setRestSeconds(configuredSeconds);
        setRestTimerRunDuration(configuredSeconds);
        restTimerProgressTotalRef.current = configuredSeconds;
        setRestTimerProgressTotal(configuredSeconds);
      }, 0);
    }
  }, [restMinutes, restRemainder, timerRunning, timerPaused, timerFinished]);

  useEffect(() => {
    if (!timerRunning || !timerStartedAt) {
      return undefined;
    }

    const endsAt = timerStartedAt + restTimerRunDuration * 1000;
    const remainingMilliseconds = Math.max(0, endsAt - Date.now());
    const timeoutId = window.setTimeout(() => {
      const notificationKey = `${timerStartedAt || ""}:${restTimerRunDuration}`;

      restSecondsRef.current = 0;
      setRestSeconds(0);

      if (!canUseNativeRestNotifications()) {
        navigator.vibrate?.([200, 100, 200]);

        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const osc = ctx.createOscillator();

          osc.connect(ctx.destination);
          osc.frequency.value = 1000;
          osc.start();

          setTimeout(() => {
            osc.stop();
            ctx.close();
          }, 200);
        } catch {
          // Audio feedback is optional.
        }
      }

      if (restNotificationSentKeyRef.current !== notificationKey) {
        restNotificationSentKeyRef.current = notificationKey;
        void showRestCompleteNotification();
      }

      void queueNativeRestTimerCommand(() => endNativeRestTimerLiveActivity());
      setRestComplete(true);
      window.setTimeout(() => setRestComplete(false), 1200);

      // Preserve the scheduled end time so the overdue count reflects the
      // full time since the alert, including after backgrounding the app.
      setTimerExpiredAt(endsAt);
      setTimerFinished(true);
      setTimerRunning(false);
      setTimerPaused(false);
    }, remainingMilliseconds);

    return () => window.clearTimeout(timeoutId);
  }, [timerRunning, timerStartedAt, restTimerRunDuration]);

  useEffect(() => {
    if (!activeSet?.setId) {
      return;
    }

    const element = setRowRefs.current[activeSet.setId];

    if (!element) {
      return;
    }

    const rect = element.getBoundingClientRect();

    const visible = rect.top >= 0 && rect.bottom <= window.innerHeight;

    if (!visible) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeSet]);

  useEffect(() => {
    const allSetsCompleted =
      session.exercises.length > 0 &&
      session.exercises.every((exercise) =>
        exercise.sets.every((set) => set.completed)
      );
    const justCompleted = allSetsCompleted && !wasAllSetsCompletedRef.current;

    wasAllSetsCompletedRef.current = allSetsCompleted;

    if (!justCompleted) {
      return;
    }

    openSessionActions();

    const timeoutId = window.setTimeout(() => {
      const element = completeWorkoutButtonRef.current;

      if (!element) {
        return;
      }

      element.focus({ preventScroll: true });

      const rect = element.getBoundingClientRect();

      const visible = rect.top >= 0 && rect.bottom <= window.innerHeight;

      if (!visible) {
        element.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [session.exercises]);

  useEffect(() => {
    if (canUseNativeWorkoutIdleTimer()) {
      setNativeWorkoutAutoLockEnabled(!keepScreenAwake);

      return () => {
        setNativeWorkoutAutoLockEnabled(true);
      };
    }

    if (!keepScreenAwake) {
      wakeLockRef.current?.release();

      wakeLockRef.current = null;

      return;
    }
    async function requestWakeLock() {
      if (!keepScreenAwake) {
        return;
      }
      try {
        if ("wakeLock" in navigator && !wakeLockRef.current) {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        }
      } catch (err) {
        console.error("Wake lock failed:", err);
      }
    }

    requestWakeLock();

    const handleVisibilityChange = async () => {
      if (
        keepScreenAwake &&
        document.visibilityState === "visible" &&
        "wakeLock" in navigator
      ) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        } catch (err) {
          console.error("Wake lock re-request failed:", err);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);

      wakeLockRef.current?.release();

      wakeLockRef.current = null;
    };
  }, [keepScreenAwake]);

  function deleteSet(exerciseId, setId) {
    if (session.workoutTimerPaused) {
      return;
    }

    const exercise = session.exercises.find((ex) => ex.id === exerciseId);

    const currentIndex = exercise.sets.findIndex((s) => s.id === setId);

    const deletingActiveSet =
      activeSet?.exerciseId === exerciseId && activeSet?.setId === setId;

    updateSession((s) => ({
      ...s,

      templateChanged: true,

      exercises: s.exercises.map((ex) =>
        ex.id === exerciseId
          ? {
              ...ex,

              sets: ex.sets.filter((set) => set.id !== setId),
            }
          : ex
      ),
    }));

    if (!deletingActiveSet) {
      return;
    }

    const nextSet = exercise.sets[currentIndex + 1];

    if (nextSet) {
      setActiveWorkoutFocus({
        exerciseId,
        setId: nextSet.id,
      });

      return;
    }

    const exerciseIndex = session.exercises.findIndex(
      (ex) => ex.id === exerciseId
    );

    const nextExercise = session.exercises[exerciseIndex + 1];

    if (nextExercise?.sets?.[0]) {
      setActiveWorkoutFocus({
        exerciseId: nextExercise.id,
        setId: nextExercise.sets[0].id,
      });
    } else {
      setActiveWorkoutFocus(null);
    }
  }

  function addSet(exerciseId, lastSet) {
    if (session.workoutTimerPaused) {
      return;
    }

    const prescribedReps = getSetPrescribedReps(lastSet);
    const minimumReps = getSetMinimumReps(lastSet);
    const prescribedRir = getSetPrescribedRir(lastSet);
    const prescribedRestSeconds = getSetPrescribedRestSeconds(lastSet);
    const newSet = {
      id: Date.now(),

      targetWeight: lastSet?.targetWeight || lastSet?.actualWeight || "",

      targetReps: getSetTargetReps(lastSet, prescribedReps),

      ...(minimumReps
        ? {
            minimumReps,
            prescribedMinimumReps: minimumReps,
            targetMinimumReps: minimumReps,
          }
        : {}),

      targetRir: getSetTargetRir(lastSet, prescribedRir),

      prescribedReps,

      prescribedRestSeconds: prescribedRestSeconds || undefined,

      prescribedRir,

      reps: prescribedReps,

      restSeconds: prescribedRestSeconds || undefined,

      rir: prescribedRir,

      actualWeight: lastSet?.actualWeight || lastSet?.targetWeight || "",

      actualReps: "",
      actualRir: "",
      completed: false,
    };

    updateSession((s) => ({
      ...s,

      templateChanged: true,

      exercises: s.exercises.map((ex) =>
        ex.id === exerciseId
          ? {
              ...ex,

              sets: [
                ...ex.sets.filter((set) => !set.isDropSet),
                newSet,
                ...ex.sets.filter((set) => set.isDropSet),
              ],
            }
          : ex
      ),
    }));
  }

  function addDropSet(exercise) {
    if (session.workoutTimerPaused) {
      return;
    }

    const dropSetCount = exercise.sets.filter((set) => set.isDropSet).length;

    if (dropSetCount >= 3) {
      return;
    }

    const precedingSet = exercise.sets.at(-1);
    const sourceWeight = parseSessionNumber(
      precedingSet?.actualWeight || precedingSet?.targetWeight
    );
    const calculationExercise = getExerciseForCalculation(exercise);
    const targetWeight =
      sourceWeight == null
        ? ""
        : String(
            roundWeightToIncrement(
              sourceWeight * 0.8,
              getExerciseWeightIncrement(
                calculationExercise,
                undefined,
                sourceWeight
              )
            )
          );
    const newSet = {
      id: Date.now(),
      isDropSet: true,
      targetWeight,
      targetReps: "AMRAP",
      targetRir: "0",
      prescribedReps: "AMRAP",
      prescribedRir: "0",
      reps: "AMRAP",
      rir: "0",
      actualWeight: targetWeight,
      actualReps: "",
      actualRir: "",
      dropWeightManuallyEdited: false,
      completed: false,
    };

    updateSession((s) => ({
      ...s,
      templateChanged: true,
      exercises: s.exercises.map((item) =>
        item.id === exercise.id
          ? { ...item, sets: [...item.sets, newSet] }
          : item
      ),
    }));
  }

  function getSupersetSequence(group, options = {}) {
    const exercises = session.exercises.filter(
      (exercise) => exercise.supersetGroup === group
    );
    const lockedOrder =
      options.supersetOrdersOverride?.[group] ||
      session.supersetOrders?.[group] ||
      [];
    const orderIndexByExerciseId = new Map(
      lockedOrder.map((exerciseId, index) => [exerciseId, index])
    );
    const orderedExercises = [...exercises].sort((a, b) => {
      const aOrder = orderIndexByExerciseId.has(a.id)
        ? orderIndexByExerciseId.get(a.id)
        : Number.MAX_SAFE_INTEGER;
      const bOrder = orderIndexByExerciseId.has(b.id)
        ? orderIndexByExerciseId.get(b.id)
        : Number.MAX_SAFE_INTEGER;

      return aOrder - bOrder;
    });
    const workingSetsByExercise = new Map(
      orderedExercises.map((exercise) => [
        exercise.id,
        exercise.sets.filter((set) => !set.isDropSet),
      ])
    );
    const maxSetCount = Math.max(
      0,
      ...orderedExercises.map(
        (exercise) => workingSetsByExercise.get(exercise.id).length
      )
    );
    const sequence = [];

    for (let setIndex = 0; setIndex < maxSetCount; setIndex += 1) {
      for (const exercise of orderedExercises) {
        const set = workingSetsByExercise.get(exercise.id)[setIndex];

        if (set) {
          sequence.push({
            exercise,
            exerciseId: exercise.id,
            set,
            setId: set.id,
            setIndex,
          });
        }
      }
    }

    for (const exercise of orderedExercises) {
      exercise.sets.forEach((set, setIndex) => {
        if (set.isDropSet) {
          sequence.push({
            exercise,
            exerciseId: exercise.id,
            set,
            setId: set.id,
            setIndex,
          });
        }
      });
    }

    return sequence;
  }

  function getSupersetExercises(group) {
    return session.exercises.filter(
      (exercise) => exercise.supersetGroup === group
    );
  }

  function getSupersetCompletedSetCount(group) {
    return getSupersetExercises(group).reduce(
      (count, exercise) =>
        count + exercise.sets.filter((set) => set.completed).length,
      0
    );
  }

  function getSupersetExerciseOrder(group, firstExerciseId) {
    const exercises = getSupersetExercises(group);
    const first = exercises.find((exercise) => exercise.id === firstExerciseId);
    const rest = exercises.filter(
      (exercise) => exercise.id !== firstExerciseId
    );

    return first ? [first, ...rest].map((exercise) => exercise.id) : [];
  }

  function lockSupersetOrderForSet(exerciseId, setId) {
    const exercise = session.exercises.find((ex) => ex.id === exerciseId);

    if (!exercise?.supersetGroup) {
      return;
    }

    const setIndex = exercise.sets.findIndex((set) => set.id === setId);

    if (setIndex !== 0) {
      return;
    }

    if (getSupersetCompletedSetCount(exercise.supersetGroup) > 0) {
      return;
    }

    const order = getSupersetExerciseOrder(exercise.supersetGroup, exerciseId);

    updateSession((s) => ({
      ...s,
      supersetOrders: {
        ...(s.supersetOrders || {}),
        [exercise.supersetGroup]: order,
      },
    }));
  }

  function getSupersetOrderOverrideForSet(exerciseId, setId) {
    const exercise = session.exercises.find((ex) => ex.id === exerciseId);

    if (!exercise?.supersetGroup) {
      return null;
    }

    const setIndex = exercise.sets.findIndex((set) => set.id === setId);

    if (setIndex !== 0) {
      return null;
    }

    if (getSupersetCompletedSetCount(exercise.supersetGroup) > 0) {
      return null;
    }

    return {
      [exercise.supersetGroup]: getSupersetExerciseOrder(
        exercise.supersetGroup,
        exerciseId
      ),
    };
  }

  function getSetOrderSequence(exercise, options = {}) {
    return exercise.supersetGroup
      ? getSupersetSequence(exercise.supersetGroup, options)
      : exercise.sets.map((set, setIndex) => ({
          exercise,
          exerciseId: exercise.id,
          set,
          setId: set.id,
          setIndex,
        }));
  }

  function findSetOrderItem(exerciseId, setId, options = {}) {
    const exercise = session.exercises.find((ex) => ex.id === exerciseId);

    if (!exercise) {
      return null;
    }

    const sequence = getSetOrderSequence(exercise, options);
    const index = sequence.findIndex(
      (item) => item.exerciseId === exerciseId && item.setId === setId
    );

    return index === -1
      ? null
      : {
          index,
          sequence,
          item: sequence[index],
        };
  }

  function canActivateSet(exerciseId, setId) {
    const ordered = findSetOrderItem(exerciseId, setId);

    if (!ordered || ordered.item.set.completed) {
      return false;
    }

    if (
      ordered.item.exercise.supersetGroup &&
      ordered.item.setIndex === 0 &&
      getSupersetCompletedSetCount(ordered.item.exercise.supersetGroup) === 0
    ) {
      return true;
    }

    return ordered.sequence
      .slice(0, ordered.index)
      .every((item) => item.set.completed);
  }

  function canUncompleteSet(exerciseId, setId) {
    const ordered = findSetOrderItem(exerciseId, setId);

    if (!ordered || !ordered.item.set.completed) {
      return false;
    }

    return ordered.sequence
      .slice(ordered.index + 1)
      .every((item) => !item.set.completed);
  }

  function getNextActiveSetAfter(exerciseId, setId, options = {}) {
    const ordered = findSetOrderItem(exerciseId, setId, options);

    if (!ordered) {
      return null;
    }

    const next = ordered.sequence
      .slice(ordered.index + 1)
      .find(
        (item) =>
          !item.set.completed &&
          !(item.exerciseId === exerciseId && item.setId === setId)
      );

    if (next) {
      return {
        exerciseId: next.exerciseId,
        setId: next.setId,
      };
    }

    return getFirstActivatableSet({
      skipExerciseId: exerciseId,
      skipSetId: setId,
      supersetOrdersOverride: options.supersetOrdersOverride,
    });
  }

  function getFirstActivatableSet({
    skipExerciseId,
    skipSetId,
    supersetOrdersOverride,
  } = {}) {
    for (const exercise of session.exercises) {
      for (const set of exercise.sets) {
        if (exercise.id === skipExerciseId && set.id === skipSetId) {
          continue;
        }

        const ordered = findSetOrderItem(exercise.id, set.id, {
          supersetOrdersOverride,
        });
        const canActivate =
          ordered &&
          !ordered.item.set.completed &&
          ordered.sequence
            .slice(0, ordered.index)
            .every(
              (item) =>
                item.set.completed ||
                (item.exerciseId === skipExerciseId && item.setId === skipSetId)
            );

        if (canActivate) {
          return {
            exerciseId: exercise.id,
            setId: set.id,
          };
        }
      }
    }

    return null;
  }

  function getRestDurationForReps(reps) {
    if (reps <= 6) {
      return 180;
    }

    if (reps <= 8) {
      return 150;
    }

    if (reps <= 10) {
      return 120;
    }

    if (reps <= 12) {
      return 90;
    }

    return 60;
  }

  function parseTimerReps(value) {
    const match = String(value ?? "").match(/\d+/);
    const reps = match ? Number.parseInt(match[0], 10) : null;

    return Number.isFinite(reps) ? reps : null;
  }

  function getNextSetTimerReps(nextActiveSet, completedSetContext = {}) {
    if (!nextActiveSet) {
      return null;
    }

    const nextExercise = session.exercises.find(
      (exercise) => exercise.id === nextActiveSet.exerciseId
    );
    const nextSetIndex =
      nextExercise?.sets.findIndex((set) => set.id === nextActiveSet.setId) ??
      -1;
    const nextSet = nextExercise?.sets[nextSetIndex];

    if (!nextSet) {
      return null;
    }

    const planTargets = getPlanTargetValues();
    const nextTargetReps =
      nextActiveSet.exerciseId === completedSetContext.exerciseId &&
      nextSetIndex === completedSetContext.setIndex + 1
        ? firstPresentValue(
            completedSetContext.set?.actualReps,
            getSetPrescribedReps(completedSetContext.set),
            getSetPrescribedReps(nextSet),
            planTargets.reps
          )
        : firstPresentValue(
            getSetPrescribedReps(nextSet),
            planTargets.reps
          );

    return parseTimerReps(nextTargetReps);
  }

  function getNextSetTimerRestSeconds(nextActiveSet) {
    if (!nextActiveSet) {
      return null;
    }

    const nextExercise = session.exercises.find(
      (exercise) => exercise.id === nextActiveSet.exerciseId
    );
    const nextSet = nextExercise?.sets.find(
      (set) => set.id === nextActiveSet.setId
    );

    return getSetPrescribedRestSeconds(nextSet);
  }

  function resetWorkoutInactivityReminder(startedAt = Date.now()) {
    const inactivityResetAtIso = new Date(startedAt).toISOString();

    updateSession((currentSession) => ({
      ...currentSession,
      workoutInactivityReminderStartedAtIso: inactivityResetAtIso,
    }));
    inactivityReminderHandledKeyRef.current = null;
    setInactivityReminderOpen(false);
    setInactivityWarningFlash(false);
    void cancelWorkoutInactivityNotification();
  }

  function setRestTimerForNextSet(
    nextActiveSet,
    completedSetContext = {},
    startedAt = null
  ) {
    const completedExercise = session.exercises.find(
      (exercise) => exercise.id === completedSetContext.exerciseId
    );
    const nextExercise = nextActiveSet
      ? session.exercises.find((exercise) => exercise.id === nextActiveSet.exerciseId)
      : null;
    const completedSetIndex = completedSetContext.setIndex ?? -1;
    const nextSetIndex = nextActiveSet
      ? nextExercise?.sets.findIndex((set) => set.id === nextActiveSet.setId) ??
        -1
      : -1;
    const advancesWithinSupersetRound =
      completedExercise?.supersetGroup &&
      completedExercise.supersetGroup === nextExercise?.supersetGroup &&
      completedExercise.id !== nextExercise.id &&
      completedSetIndex === nextSetIndex;

    if (advancesWithinSupersetRound) {
      return;
    }

    const nextSet = nextExercise?.sets[nextSetIndex];

    if (nextSet?.isDropSet) {
      return;
    }

    const prescribedRestSeconds = getNextSetTimerRestSeconds(nextActiveSet);
    const reps = getNextSetTimerReps(nextActiveSet, completedSetContext);

    if (prescribedRestSeconds == null && reps == null) {
      return;
    }

    const duration = prescribedRestSeconds || getRestDurationForReps(reps);

    resetWorkoutInactivityReminder(startedAt || Date.now());

    setRestMinutes(Math.floor(duration / 60));
    setRestRemainder(duration % 60);
    setRestTimerRunDuration(duration);
    restTimerProgressTotalRef.current = duration;
    setRestTimerProgressTotal(duration);
    restSecondsRef.current = duration;
    setRestSeconds(duration);
    setTimerExpiredAt(null);
    setTimerFinished(false);
    setTimerPaused(false);
    setTimerStartedAt(startedAt);
    restNotificationSentKeyRef.current = null;
    nativeRestCompletionHandledRef.current = null;
    void requestRestNotificationPermission();
    void scheduleNativeRestTimerNotification(duration);
    void queueNativeRestTimerCommand(() =>
      startNativeRestTimerLiveActivity(duration, {
        exerciseName: nextExercise?.name,
        setNumber: nextSetIndex >= 0 ? nextSetIndex + 1 : undefined,
        totalSets: nextExercise?.sets?.length,
        workoutName: session.templateName,
        startedAtMs: startedAt,
      })
    );
    setTimerRunning(true);
  }

  function resetRestTimer() {
    const resetSeconds = restMinutes * 60 + restRemainder;
    setTimerPaused(false);
    setTimerRunning(false);
    setTimerStartedAt(null);
    setTimerExpiredAt(null);
    setTimerFinished(false);
    restNotificationSentKeyRef.current = null;
    nativeRestCompletionHandledRef.current = null;
    void cancelNativeRestTimerNotification();
    void queueNativeRestTimerCommand(() => endNativeRestTimerLiveActivity());
    setRestTimerRunDuration(resetSeconds);
    restTimerProgressTotalRef.current = resetSeconds;
    setRestTimerProgressTotal(resetSeconds);
    restSecondsRef.current = resetSeconds;
    setRestSeconds(resetSeconds);
  }

  function getActiveRestTimerContext() {
    const exercise = session.exercises.find(
      (candidate) => candidate.id === activeSet?.exerciseId
    );
    const setIndex = exercise?.sets?.findIndex(
      (set) => set.id === activeSet?.setId
    );

    return {
      exerciseName: exercise?.name,
      setNumber: setIndex != null && setIndex >= 0 ? setIndex + 1 : undefined,
      totalSets: exercise?.sets?.length,
      workoutName: session.templateName,
    };
  }

  function getLiveRestTimerSeconds() {
    return getRestTimerDisplayedSeconds({
      restSeconds: restSecondsRef.current,
      restTimerRunDuration,
      timerExpiredAt,
      timerFinished,
      timerRunning,
      timerStartedAt,
    });
  }

  function setConfiguredRestDuration(seconds) {
    const normalizedSeconds = Math.max(0, Math.min(10 * 60, seconds));
    setRestMinutes(Math.floor(normalizedSeconds / 60));
    setRestRemainder(normalizedSeconds % 60);
    return normalizedSeconds;
  }

  function toggleRestTimer() {
    if (timerFinished) {
      return;
    }

    if (timerRunning) {
      const liveRestTimerSeconds = getLiveRestTimerSeconds();

      restSecondsRef.current = liveRestTimerSeconds;
      setRestSeconds(liveRestTimerSeconds);
      setTimerPaused(true);
      setTimerRunning(false);
      void cancelNativeRestTimerNotification();
      void queueNativeRestTimerCommand(() =>
        pauseNativeRestTimerLiveActivity(liveRestTimerSeconds)
      );
      return;
    }

    const configuredSeconds = restMinutes * 60 + restRemainder;
    const liveActivitySeconds = timerPaused
      ? restSecondsRef.current
      : configuredSeconds;

    if (liveActivitySeconds <= 0) {
      return;
    }

    resetWorkoutInactivityReminder();

    setTimerPaused(false);
    setTimerExpiredAt(null);
    restNotificationSentKeyRef.current = null;
    void requestRestNotificationPermission();
    setRestSeconds(liveActivitySeconds);
    setRestTimerRunDuration(liveActivitySeconds);
    if (!timerPaused) {
      restTimerProgressTotalRef.current = liveActivitySeconds;
      setRestTimerProgressTotal(liveActivitySeconds);
    }
    setTimerStartedAt(Date.now());
    setTimerFinished(false);
    void scheduleNativeRestTimerNotification(liveActivitySeconds);

    if (timerPaused) {
      void queueNativeRestTimerCommand(() =>
        resumeNativeRestTimerLiveActivity(liveActivitySeconds)
      );
    } else {
      void queueNativeRestTimerCommand(() =>
        startNativeRestTimerLiveActivity(
          liveActivitySeconds,
          getActiveRestTimerContext()
        )
      );
    }

    setTimerRunning(true);
  }

  function adjustRestTimer(deltaSeconds) {
    localRestTimerAdjustmentUntilRef.current = Date.now() + 1500;

    if (timerFinished) {
      const signedRemaining = -getLiveRestTimerSeconds() + deltaSeconds;

      if (signedRemaining > 0) {
        const adjustedSeconds = Math.max(0, Math.min(10 * 60, signedRemaining));
        resetWorkoutInactivityReminder();
        restSecondsRef.current = adjustedSeconds;
        setRestSeconds(adjustedSeconds);
        setRestTimerRunDuration(adjustedSeconds);
        restTimerProgressTotalRef.current = adjustedSeconds;
        setRestTimerProgressTotal(adjustedSeconds);
        setTimerExpiredAt(null);
        setTimerFinished(false);
        setTimerPaused(false);
        setTimerStartedAt(Date.now());
        restNotificationSentKeyRef.current = null;
        void scheduleNativeRestTimerNotification(adjustedSeconds);
        void queueNativeRestTimerCommand(() =>
          startNativeRestTimerLiveActivity(
            adjustedSeconds,
            getActiveRestTimerContext()
          )
        );
        setTimerRunning(true);
      } else {
        const overdueSeconds = Math.abs(signedRemaining);
        restSecondsRef.current = overdueSeconds;
        setRestSeconds(overdueSeconds);
        setTimerExpiredAt(Date.now() - overdueSeconds * 1000);
      }
      return;
    }

    if (timerRunning || timerPaused) {
      const currentRestSeconds = getLiveRestTimerSeconds();
      const adjustedSeconds = Math.max(
        0,
        Math.min(10 * 60, currentRestSeconds + deltaSeconds)
      );
      restSecondsRef.current = adjustedSeconds;
      setRestSeconds(adjustedSeconds);
      setRestTimerRunDuration(adjustedSeconds);
      const adjustedProgressTotal = Math.max(
        adjustedSeconds,
        restTimerProgressTotalRef.current + deltaSeconds
      );
      restTimerProgressTotalRef.current = adjustedProgressTotal;
      setRestTimerProgressTotal(adjustedProgressTotal);

      if (adjustedSeconds <= 0) {
        setTimerRunning(false);
        setTimerPaused(false);
        setTimerStartedAt(null);
        setTimerExpiredAt(Date.now());
        setTimerFinished(true);
        void cancelNativeRestTimerNotification();
        void queueNativeRestTimerCommand(() => endNativeRestTimerLiveActivity());
        return;
      }

      if (timerPaused) {
        setTimerStartedAt(null);
        void queueNativeRestTimerCommand(() =>
          pauseNativeRestTimerLiveActivity(adjustedSeconds)
        );
      } else {
        setTimerStartedAt(Date.now());
        void scheduleNativeRestTimerNotification(adjustedSeconds);
        void queueNativeRestTimerCommand(() =>
          resumeNativeRestTimerLiveActivity(adjustedSeconds)
        );
      }
      return;
    }

    const adjustedSeconds = setConfiguredRestDuration(
      restSecondsRef.current + deltaSeconds
    );
    setRestTimerRunDuration(adjustedSeconds);
    restTimerProgressTotalRef.current = adjustedSeconds;
    setRestTimerProgressTotal(adjustedSeconds);
    restSecondsRef.current = adjustedSeconds;
    setRestSeconds(adjustedSeconds);
  }

  function getNextSetTargetsAfterCompletion(exercise, currentSet, nextSet) {
    if (nextSet.isDropSet) {
      const hasPersistedManualOverride =
        !isBlankValue(nextSet.actualWeight) &&
        !isBlankValue(nextSet.targetWeight) &&
        !valuesMatch(nextSet.actualWeight, nextSet.targetWeight);

      if (
        nextSet.dropWeightManuallyEdited ||
        hasPersistedManualOverride
      ) {
        return {};
      }

      const sourceWeight = parseSessionNumber(
        currentSet.actualWeight || currentSet.targetWeight
      );
      const calculationExercise = getExerciseForCalculation(exercise);

      const targetWeight =
        sourceWeight == null
          ? nextSet.targetWeight
          : String(
              roundWeightToIncrement(
                sourceWeight * 0.8,
                getExerciseWeightIncrement(
                  calculationExercise,
                  undefined,
                  sourceWeight
                )
              )
            );

      return {
        actualWeight: targetWeight,
        targetReps: "AMRAP",
        targetRir: "0",
        targetWeight,
      };
    }

    const calculationExercise = getExerciseForCalculation(exercise);
    const actualReps = parseSessionNumber(currentSet.actualReps);
    const prescribedReps = parseSessionNumber(
      getSetPrescribedReps(nextSet, getSetPrescribedReps(currentSet))
    );
    const explicitMinimumReps = parseSessionNumber(
      getSetMinimumReps(nextSet, getSetMinimumReps(currentSet))
    );
    const targetAttributes = getTargetAttributesForSet(nextSet);
    const minimumAcceptableReps =
      prescribedReps == null
        ? null
        : Math.max(
            1,
            (explicitMinimumReps ?? prescribedReps) -
              targetAttributes.minRepDeviation
          );
    const targetRir = getSetPrescribedRir(nextSet, getSetPrescribedRir(currentSet));
    const actualWeight = firstPresentValue(currentSet.actualWeight);
    const actualRir = firstPresentValue(currentSet.actualRir);
    const currentTargetWeight = firstPresentValue(
      currentSet.actualWeight,
      currentSet.targetWeight
    );
    const nextSetIndex = exercise.sets.findIndex((set) => set.id === nextSet.id);
    const latestMatchingSet =
      getLatestMatchingHistoryPerformance(exercise)?.exercise?.sets?.[nextSetIndex];
    const latestMatchingSetE1RM = getHistorySetE1RM(exercise, latestMatchingSet);
    const progressionBaselineE1RM =
      latestMatchingSetE1RM ?? getLatestMatchingMaxE1RM(exercise);
    const actualE1RM = calculateSessionE1RM(
      exercise,
      actualWeight,
      actualReps,
      actualRir
    );
    const progressionCeilingE1RM =
      progressionBaselineE1RM == null
        ? null
        : progressionBaselineE1RM *
          (1 + targetAttributes.maxProgressionPercent);
    const actualExceedsProgressionCeiling =
      actualE1RM != null &&
      progressionCeilingE1RM != null &&
      actualE1RM > progressionCeilingE1RM + 0.0001;
    const effectiveMaxProgressionPercent = actualExceedsProgressionCeiling
      ? Math.max(
          targetAttributes.maxProgressionPercent,
          actualE1RM / progressionBaselineE1RM - 1
        )
      : targetAttributes.maxProgressionPercent;
    const actualRirNumber = parseSessionNumber(actualRir);
    const targetRirNumber = parseSessionNumber(targetRir);
    const previousCompletedSet = exercise.sets[nextSetIndex - 2];
    const previousActualWeight = parseSessionNumber(
      previousCompletedSet?.actualWeight
    );
    const previousActualReps = parseSessionNumber(
      previousCompletedSet?.actualReps
    );
    const previousActualRir = parseSessionNumber(previousCompletedSet?.actualRir);
    const hasComparableLiveSets =
      previousActualWeight != null &&
      actualWeight != null &&
      Math.abs(previousActualWeight - actualWeight) < 0.001 &&
      previousActualRir != null &&
      actualRirNumber != null &&
      Math.abs(previousActualRir - actualRirNumber) < 0.001;
    const liveRepDrop = hasComparableLiveSets
      ? Math.max(0, previousActualReps - actualReps)
      : 0;
    const liveProjectedReps =
      liveRepDrop > 0
        ? actualReps - Math.max(1, Math.round(liveRepDrop / 2))
        : null;
    const historicalFatigueRatio =
      getLatestAdjacentFatigueRatio(exercise, nextSetIndex);
    const historicalPerformanceWasFlat = hasFlatHistoricalSetTransition(
      exercise,
      nextSetIndex
    );
    const hasHistoricalFatigueEvidence =
      historicalFatigueRatio != null &&
      historicalFatigueRatio < CLEAR_FATIGUE_DROP_RATIO;
    const hasExceededTargetEffort =
      actualRirNumber != null &&
      targetRirNumber != null &&
      actualRirNumber < targetRirNumber;
    const performanceAdjustment = recommendNextSetTargetAfterPerformance({
      actualReps,
      actualRir: actualRirNumber,
      actualWeight,
      bodyWeight: sessionBodyWeight,
      exercise: calculationExercise,
      historicalPerformanceWasFlat,
      historicalFatigueRatio,
      liveProjectedReps,
      minimumReps: minimumAcceptableReps,
      normalizeWeight: (weight) =>
        getLoadableWeightForExercise(calculationExercise, weight) ?? weight,
      prescribedReps,
      targetRir: targetRirNumber,
      weightIncrement: (weight) =>
        getExerciseWeightIncrement(calculationExercise, undefined, weight),
    });
    const performanceAdjustmentE1RM = performanceAdjustment
      ? calculateSessionE1RM(
          exercise,
          performanceAdjustment.weight,
          performanceAdjustment.reps,
          performanceAdjustment.rir
        )
      : null;
    const performanceAdjustmentRespectsProgressionBounds =
      getGoalMode() !== "progress" ||
      progressionCeilingE1RM == null ||
      performanceAdjustmentE1RM == null ||
      (actualExceedsProgressionCeiling
        ? performanceAdjustmentE1RM <= actualE1RM + 0.0001
        : performanceAdjustmentE1RM <= progressionCeilingE1RM + 0.0001);

    const shouldPrioritizeLiveFatigueAdjustment =
      performanceAdjustment?.reason === "live-fatigue-rep-adjustment" ||
      performanceAdjustment?.reason === "projected-fatigue-weight-adjustment";

    if (
      performanceAdjustment &&
      performanceAdjustmentRespectsProgressionBounds &&
      (!isDeloadPlanWorkout() || shouldPrioritizeLiveFatigueAdjustment)
    ) {
      return {
        targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
        targetReps: String(performanceAdjustment.reps),
        targetRir: String(performanceAdjustment.rir),
        targetWeight: String(performanceAdjustment.weight),
      };
    }

    if (isDeloadPlanWorkout() && actualE1RM != null && prescribedReps != null) {
      const adjacentFatigueRatio = getLatestAdjacentFatigueRatio(
        exercise,
        nextSetIndex
      );
      const deloadTarget =
        adjacentFatigueRatio == null
          ? null
          : recommendDeloadTargetPrescription({
              baselineE1RM: actualE1RM,
              bodyWeight: sessionBodyWeight,
              deloadReductionPercent: 0,
              exercise: calculationExercise,
              fatigueRatio: adjacentFatigueRatio,
              minimumReps: minimumAcceptableReps,
              normalizeWeight: (weight) =>
                getLoadableWeightForExercise(calculationExercise, weight) ?? weight,
              preferredWeight: actualWeight,
              setIndex: nextSetIndex,
              targetReps: prescribedReps,
              targetRir: targetRirNumber,
              weightIncrement: (weight) =>
                getExerciseWeightIncrement(calculationExercise, undefined, weight),
            })?.recommendation;

      if (deloadTarget?.weight != null) {
        return {
          targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
          targetReps: String(deloadTarget.reps ?? prescribedReps),
          targetRir: String(deloadTarget.rir ?? targetRir),
          targetWeight: String(deloadTarget.weight),
        };
      }
    }

    if (performanceAdjustment && performanceAdjustmentRespectsProgressionBounds) {
      return {
        targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
        targetReps: String(performanceAdjustment.reps),
        targetRir: String(performanceAdjustment.rir),
        targetWeight: String(performanceAdjustment.weight),
      };
    }

    if (getGoalMode() === "progress" && prescribedReps != null) {
      const todayBestE1RM = getCurrentWorkoutBestE1RMThroughSet(
        exercise,
        nextSetIndex,
        {
          setId: currentSet.id,
          value: actualE1RM,
        }
      );
      const fatigueRatio = getNormalizedLatestFatigueRatio(exercise, nextSetIndex);
      const adjacentFatigueRatio =
        getLatestAdjacentFatigueRatio(exercise, nextSetIndex);
      const progressTargetE1RM =
        progressionBaselineE1RM == null
          ? null
          : progressionBaselineE1RM *
            (1 + targetAttributes.progressionPercent);
      const fatigueTargetE1RM =
        actualE1RM != null && adjacentFatigueRatio != null
          ? actualE1RM * adjacentFatigueRatio
          : todayBestE1RM == null
            ? null
            : todayBestE1RM * fatigueRatio;
      const hasClearPriorFatigueDrop =
        (adjacentFatigueRatio ?? fatigueRatio) < CLEAR_FATIGUE_DROP_RATIO;
      const automaticCeilingE1RM = hasClearPriorFatigueDrop
        ? actualE1RM
        : actualExceedsProgressionCeiling
          ? actualE1RM + 0.0001
          : null;
      const baselineE1RM =
        progressTargetE1RM != null && fatigueTargetE1RM != null
          ? hasClearPriorFatigueDrop
            ? Math.max(progressionBaselineE1RM || 0, fatigueTargetE1RM)
            : Math.max(progressTargetE1RM, fatigueTargetE1RM)
          : progressTargetE1RM ?? fatigueTargetE1RM ?? actualE1RM;
      const rankedProgressionCandidates = getRankedProgressionCandidates({
        baselineE1RM,
        currentWeight: currentTargetWeight,
        exercise,
        fatigueCeilingE1RM: automaticCeilingE1RM,
        maxProgressionPercent: effectiveMaxProgressionPercent,
        maxRepDeviation: targetAttributes.maxRepDeviation,
        minRepDeviation: targetAttributes.minRepDeviation,
        minimumReps: explicitMinimumReps,
        prioritizeSameWeightOneFewerRep:
          hasHistoricalFatigueEvidence || hasExceededTargetEffort || liveRepDrop > 0,
        preferredSameWeightReps:
          actualReps == null ? null : actualReps - 1,
        progressionBaselineE1RM,
        progressionFloorE1RM: hasClearPriorFatigueDrop
          ? progressionBaselineE1RM
          : null,
        prescribedReps,
        targetRir,
      }) || [];
      const nextProgressionCandidate = rankedProgressionCandidates[0] || null;

      if (nextProgressionCandidate) {
        return {
          targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
          targetReps: String(nextProgressionCandidate.reps),
          targetRir: targetRir || getSetTargetRir(nextSet),
          targetWeight: String(nextProgressionCandidate.weight),
        };
      }

      const progressedTarget =
        baselineE1RM == null || latestMatchingSetE1RM != null
          ? null
          : getRecommendationFromE1RM(
              calculationExercise,
              baselineE1RM,
              prescribedReps,
              targetRir,
              {
                allowedRepWindow: 2,
                progressionPercent: 0,
                preferredRepWindow: 2,
              }
            );

      if (progressedTarget?.weight != null) {
        return {
          targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
          targetReps: String(progressedTarget.reps ?? prescribedReps),
          targetRir: targetRir || getSetTargetRir(nextSet),
          targetWeight: String(progressedTarget.weight),
        };
      }
    }

    return {
      targetMinimumReps: getSetMinimumReps(nextSet, explicitMinimumReps),
      targetWeight:
        currentSet.actualWeight || currentSet.targetWeight || nextSet.targetWeight,
      targetReps: getSetTargetReps(nextSet, getSetTargetReps(currentSet)),
      targetRir: getSetPrescribedRir(nextSet, getSetPrescribedRir(currentSet)),
    };
  }

  function markSetComplete(exerciseId, setId, completedAt = null) {
    if (session.workoutTimerPaused) {
      return;
    }

    const exercise = session.exercises.find((ex) => ex.id === exerciseId);

    const currentSet = exercise.sets.find((s) => s.id === setId);

    const currentIndex = exercise.sets.findIndex((s) => s.id === setId);

    const undo = currentSet.completed;
    const actualE1RM = currentSet.isDropSet
      ? null
      : calculateSessionE1RM(
          exercise,
          currentSet.actualWeight,
          currentSet.actualReps,
          currentSet.actualRir
        );

    if (
      !undo &&
      currentSet.isDropSet &&
      (!Number.isInteger(parseSessionNumber(currentSet.actualReps)) ||
        parseSessionNumber(currentSet.actualReps) <= 0)
    ) {
      return;
    }

    if (undo && !canUncompleteSet(exerciseId, setId)) {
      return;
    }

    if (!undo && !canActivateSet(exerciseId, setId)) {
      return;
    }

    const supersetOrdersOverride = undo
      ? null
      : getSupersetOrderOverrideForSet(exerciseId, setId);
    const inactivityResetAtIso = new Date(completedAt || Date.now()).toISOString();

    updateSession((s) => ({
      ...s,
      ...(!undo
        ? { workoutInactivityReminderStartedAtIso: inactivityResetAtIso }
        : {}),
      exercises: s.exercises.map((ex) =>
        ex.id === exerciseId
          ? {
              ...ex,
              sets: ex.sets.map((set, index) => {
                if (set.id === setId) {
                  return {
                    ...set,
                    completed: !undo,
                    actualWeight: undo ? "" : set.actualWeight,
                    actualReps: undo ? "" : set.actualReps,
                    actualRir: undo ? "" : set.actualRir,
                    actualE1RM: undo
                      ? null
                      : Number.isFinite(actualE1RM)
                        ? actualE1RM
                        : null,
                  };
                }

                if (!undo && index === currentIndex + 1) {
                  // Working-set targets are recalculated at render time from
                  // this set's persisted actuals. Do not persist a stale
                  // automatic suggestion into the next set. Drop sets retain
                  // their separate loading behavior.
                  if (!set.isDropSet) {
                    return set;
                  }

                  const nextTargets = getNextSetTargetsAfterCompletion(
                    exercise,
                    currentSet,
                    set
                  );

                  return {
                    ...set,
                    ...nextTargets,
                  };
                }

                return set;
              }),
            }
          : ex
      ),
    }));

    if (undo) {
      setLastCompletedExerciseId((currentExerciseId) =>
        currentExerciseId === exerciseId ? null : currentExerciseId
      );
      setActiveWorkoutFocus({ exerciseId, setId });
      return;
    }

    inactivityReminderHandledKeyRef.current = null;
    setInactivityReminderOpen(false);
    setInactivityWarningFlash(false);
    void cancelWorkoutInactivityNotification();
    setLastCompletedExerciseId(exerciseId);
    void triggerNativeSetCompletionHaptic();

    if (timerFinished) {
      resetRestTimer();
    }

    const nextActiveSet = getNextActiveSetAfter(exerciseId, setId, {
      supersetOrdersOverride,
    });

    if (!nextActiveSet) {
      resetRestTimer();
      setActiveWorkoutFocus(null);
      setTargetSuggestionPreview(null);
      return;
    }

    const nextExercise = session.exercises.find(
      (item) => item.id === nextActiveSet.exerciseId
    );
    const nextSet = nextExercise?.sets.find(
      (item) => item.id === nextActiveSet.setId
    );

    setRestTimerForNextSet(
      nextActiveSet,
      {
        exerciseId,
        set: currentSet,
        setIndex: currentIndex,
      },
      completedAt
    );

    setActiveWorkoutFocus(nextActiveSet);
    setTargetSuggestionPreview(
      nextSet?.isDropSet
        ? null
        : {
            exerciseId: nextActiveSet.exerciseId,
            setId: nextActiveSet.setId,
          }
    );
  }
  function deleteExercise(exerciseId) {
    const deletingActiveExercise = activeExerciseId === exerciseId;
    const nextExercise = deletingActiveExercise
      ? session.exercises.find((exercise) => exercise.id !== exerciseId)
      : null;
    const nextSet = nextExercise?.sets?.find((set) => !set.completed) ||
      nextExercise?.sets?.[0];

    updateSession((s) => ({
      ...s,

      templateChanged: true,

      exercises: s.exercises.filter((ex) => ex.id !== exerciseId),
    }));
    setLastCompletedExerciseId((currentExerciseId) =>
      currentExerciseId === exerciseId ? null : currentExerciseId
    );

    if (deletingActiveExercise) {
      setActiveWorkoutFocus(
        nextExercise && nextSet
          ? {
              exerciseId: nextExercise.id,
              setId: nextSet.id,
            }
          : null,
        nextExercise?.id || null
      );
    }
  }

  function updateExerciseSupersetGroup(exerciseId, supersetGroup) {
    updateSession((s) => {
      const currentGroup = s.exercises.find(
        (exercise) => exercise.id === exerciseId
      )?.supersetGroup;
      const groupsToReset = new Set(
        [currentGroup, supersetGroup].filter(Boolean)
      );

      return {
        ...s,

        templateChanged: true,
        supersetOrders: Object.fromEntries(
          Object.entries(s.supersetOrders || {}).filter(
            ([group]) => !groupsToReset.has(group)
          )
        ),

        exercises: s.exercises.map((ex) =>
          ex.id === exerciseId
            ? {
                ...ex,

                supersetGroup,
              }
            : ex
        ),
      };
    });
  }

  function editExerciseSupersetGroup(exercise) {
    if (session.workoutTimerPaused) {
      return;
    }

    const group = prompt(
      "Superset group (A, B, etc). Leave empty to clear.",
      exercise.supersetGroup || ""
    );

    if (group === null) {
      return;
    }

    updateExerciseSupersetGroup(exercise.id, group.trim() || null);
  }

  function openSessionActions() {
    setSessionActionsClosing(false);
    setSessionActionsOpen(true);
  }

  function closeSessionActions({ immediate = false } = {}) {
    if (immediate) {
      setSessionActionsClosing(false);
      setSessionActionsOpen(false);
      return;
    }

    setSessionActionsClosing(true);
  }

  function updateTargetAttribute(attribute, value) {
    const numericValue = Number(value);

    if (!Number.isFinite(numericValue)) {
      return;
    }

    updateSession((currentSession) => {
      const currentAttributes = currentSession.targetAttributes || {};
      const nextAttributes = {
        ...currentAttributes,
        [attribute]:
          attribute === "minRepDeviation"
            ? Math.min(0, numericValue)
            : Math.max(0, numericValue),
      };

      return {
        ...currentSession,
        targetAttributes: nextAttributes,
      };
    });
  }

  function resetTargetAttributes() {
    updateSession((currentSession) => {
      const sessionWithoutTargetAttributes = { ...currentSession };
      delete sessionWithoutTargetAttributes.targetAttributes;

      return sessionWithoutTargetAttributes;
    });
  }

  function replaceExercise(oldExerciseId, newExercise, replacementValues) {
    updateSession((s) => ({
      ...s,

      templateChanged: true,

      exercises: s.exercises.map((ex) => {
        if (ex.id !== oldExerciseId) {
          return ex;
        }

        const existingSets = ex.sets || [];
        const firstSet = existingSets[0] || {};
        const defaultReps = formatSetupDefault(
          getSetPrescribedReps(firstSet)
        );
        const defaultMinimumReps = formatSetupDefault(
          getSetMinimumReps(firstSet) || defaultReps
        );
        const defaultRir = formatSetupDefault(
          getSetPrescribedRir(firstSet)
        );
        const requestedSetCount = Number(replacementValues.sets) || 1;
        const preservingExistingSetCount =
          requestedSetCount === existingSets.length;
        const shouldPreserveSetReps =
          String(replacementValues.reps ?? "") === String(defaultReps ?? "") &&
          String(replacementValues.minimumReps || replacementValues.reps || "") ===
            String(defaultMinimumReps ?? "");
        const shouldPreserveSetRir =
          String(replacementValues.rir ?? "") === String(defaultRir ?? "");
        const sourceSets = preservingExistingSetCount
          ? existingSets
          : Array.from({ length: requestedSetCount }, () => ({}));

        const nextRepsForSet = (set) =>
          shouldPreserveSetReps
            ? firstPresentValue(getSetPrescribedReps(set), replacementValues.reps)
            : replacementValues.reps;
        const nextRirForSet = (set) =>
          shouldPreserveSetRir
            ? firstPresentValue(getSetPrescribedRir(set), replacementValues.rir)
            : replacementValues.rir;
        const nextMinimumRepsForSet = (set, prescribedReps) =>
          shouldPreserveSetReps
            ? firstPresentValue(getSetMinimumReps(set), prescribedReps)
            : firstPresentValue(replacementValues.minimumReps, prescribedReps);

        const replacement = { ...ex };
        delete replacement.sessionNote;

        return {
          ...replacement,

          name: newExercise.name,

          equipment: newExercise.equipment,

          muscles: newExercise.muscles,

          imageAlt: newExercise.imageAlt || "",

          imageUrl: newExercise.imageUrl || "",

          originalExerciseId: newExercise.id,

          exerciseId: newExercise.id,

          sets: sourceSets.map((set, i) => {
            const prescribedReps = nextRepsForSet(set);
            const minimumReps = nextMinimumRepsForSet(set, prescribedReps);
            const prescribedRir = nextRirForSet(set);

            return {
              id: Date.now() + i,

              targetWeight: replacementValues.weight,

              targetReps: prescribedReps,

              targetRir: prescribedRir,

              prescribedReps,

              ...(String(minimumReps) === String(prescribedReps)
                ? {}
                : {
                    minimumReps,
                    prescribedMinimumReps: minimumReps,
                    targetMinimumReps: minimumReps,
                  }),

              prescribedRir,

              reps: prescribedReps,

              rir: prescribedRir,

              actualWeight: "",
              actualReps: "",
              actualRir: "",
            };
          }),
        };
      }),
    }));

    if (activeSet?.exerciseId === oldExerciseId) {
      setActiveWorkoutFocus(activeSet, oldExerciseId);
    }

    setReplacingExerciseId(null);

    setSearch("");

    setExpandedNotes((notes) => ({
      ...notes,

      [oldExerciseId]: !!exerciseMetadata?.[newExercise.id]?.note?.trim(),
    }));
  }

  function getPlanCompletionUpdate(completedWorkout) {
    if (
      !setPlans ||
      !completedWorkout.planId ||
      !completedWorkout.planWorkoutId
    ) {
      return {
        completedPlan: null,
        plans,
      };
    }

    let completedPlan = null;
    const nextPlans = plans.map((plan) => {
      if (String(plan.id) !== String(completedWorkout.planId)) {
        return plan;
      }

      const weekNumber = completedWorkout.planWeek || plan.currentWeek || 1;
      const existingCompletions = plan.completions || [];
      const alreadyCompleted = existingCompletions.some(
        (completion) =>
          Number(completion.weekNumber) === Number(weekNumber) &&
          String(completion.planWorkoutId) ===
            String(completedWorkout.planWorkoutId)
      );
      const completions = alreadyCompleted
        ? existingCompletions
        : [
            ...existingCompletions,
            {
              completedAt: completedWorkout.completedAt,
              planWorkoutId: completedWorkout.planWorkoutId,
              sessionId: completedWorkout.id,
              weekNumber,
            },
          ];
      const completedThisWeek = completions.filter(
        (completion) => Number(completion.weekNumber) === Number(weekNumber)
      ).length;
      const weekComplete =
        plan.workouts?.length > 0 && completedThisWeek >= plan.workouts.length;
      const planCompleted =
        weekComplete && isPlanCompleteFromCompletions(plan, completions);
      const nextPlan = {
        ...plan,
        completions,
        currentWeek:
          weekComplete && !planCompleted
            ? weekNumber + 1
            : plan.currentWeek || weekNumber,
        status: planCompleted ? "completed" : plan.status,
      };

      if (planCompleted && plan.status !== "completed") {
        completedPlan = nextPlan;
      }

      return nextPlan;
    });

    return {
      completedPlan,
      plans: nextPlans,
    };
  }

  function finishCompletedWorkout(completedWorkout) {
    onWorkoutCompleted?.(completedWorkout);

    setSessions(sessions.filter((s) => s.id !== session.id));

    setSelectedSessionId(null);

    setSelectedTemplateId(null);
  }

  function endWorkoutWithoutSaving() {
    resetRestTimer();
    setConfirmExitWorkout(false);
    setSelectedSessionId(null);
    setSelectedTemplateId(null);
    onWorkoutExited?.();
  }

  function applyPlanPrescriptionUpdates(exercise) {
    if (!session.planId || !Array.isArray(exercise.weeklyPrescriptions)) {
      return exercise;
    }

    const originalTemplate = templates.find((item) => item.id === session.templateId);
    const originalExercise = originalTemplate?.exercises?.find(
      (item) => item.id === exercise.id
    );
    const weekPrescription = originalExercise?.weeklyPrescriptions?.find(
      (week) => Number(week.weekNumber) === Number(session.planWeek)
    );
    const expectedSetCount = Math.max(
      1,
      Number(weekPrescription?.sets) || originalExercise?.sets?.length || 0
    );
    const setCountChanged =
      originalExercise &&
      expectedSetCount !== (exercise.sets?.length || 0);

    if (!setCountChanged) {
      return exercise;
    }

    const linkedPlan = getLinkedPlan();
    const currentWeek = Number(session.planWeek || linkedPlan?.currentWeek || 1);

    return {
      ...exercise,
      weeklyPrescriptions: updateWeeklyPrescriptions(
        exercise.weeklyPrescriptions,
        currentWeek,
        {
          sets: String(exercise.sets?.length || 1),
        }
      ),
    };
  }

  function createNextTemplateExercisesFromSession() {
    return session.exercises.map((exercise) => {
      const exerciseWithUpdatedPlanPrescription =
        applyPlanPrescriptionUpdates(exercise);
      const { sessionNote, ...templateExercise } =
        exerciseWithUpdatedPlanPrescription;

      return {
        ...templateExercise,
        sets: exercise.sets.map((set) => ({
          id: Date.now() + Math.random(),
          ...(getSetMinimumReps(set)
            ? { minimumReps: getSetMinimumReps(set) }
            : {}),
          reps: getSetPrescribedReps(set),
          restSeconds: getSetPrescribedRestSeconds(set) || undefined,
          rir: getSetPrescribedRir(set),
        })),
      };
    });
  }

  function addExercise(exercise, weight, minimumReps, reps, numSets, rir) {
    const sets = Array.from({ length: Number(numSets) }, () => ({
      id: Date.now() + Math.random(),
      targetWeight: weight,
      targetReps: reps,
      targetRir: rir,
      prescribedReps: reps,
      ...(String(minimumReps) === String(reps)
        ? {}
        : {
            minimumReps,
            prescribedMinimumReps: minimumReps,
            targetMinimumReps: minimumReps,
          }),
      prescribedRir: rir,
      reps,
      rir,
      actualWeight: "",
      actualReps: "",
      actualRir: "",
    }));

    updateSession((s) => ({
      ...s,
      templateChanged: true,
      exercises: [
        ...s.exercises,
        {
          id: Date.now(),
          name: exercise.name,
          exerciseId: exercise.id,
          equipment: exercise.equipment,
          muscles: exercise.muscles,
          imageAlt: exercise.imageAlt || "",
          imageUrl: exercise.imageUrl || "",
          supersetGroup: null,
          sets,
        },
      ],
    }));

    setPendingExercise(null);
    setShowAddExercise(false);
  }

  function stripSessionOnlySetValuesForHistory(workout) {
    const { prescriptionEditFieldsByExercise, ...historyWorkout } = workout;

    return {
      ...historyWorkout,
      exercises: (historyWorkout.exercises || [])
        .map((exercise) => {
          const { sessionNote, ...historyExercise } = exercise;

          return {
            ...historyExercise,
            sets: (exercise.sets || [])
              .filter((set) => set.completed)
              .map(
                ({
                  reps,
                  rir,
                  targetReps,
                  targetRir,
                  targetWeight,
                  historyDefaultActualReps,
                  historyDefaultActualRir,
                  historyDefaultActualWeight,
                  historyDefaultSourceKey,
                  ...set
                }) => set
              ),
          };
        })
        .filter((exercise) => exercise.sets.length > 0),
    };
  }

  // UNIQUE muscle filter options
  const muscleGroups = [...new Set(exerciseLibrary.map((e) => e.muscles?.[0]))]
    .filter(Boolean)
    .sort();

  const groupedExercises = Object.values(
    session.exercises.reduce(
      (groups, exercise) => {
        const key = exercise.supersetGroup || `single-${exercise.id}`;

        if (!groups[key]) {
          groups[key] = {
            group: exercise.supersetGroup,

            exercises: [],
          };
        }

        groups[key].exercises.push(exercise);

        return groups;
      },

      {}
    )
  );

  const allSetsCompleted =
    session.exercises.length > 0 &&
    session.exercises.every((exercise) =>
      exercise.sets.every((set) => set.completed)
    );
  const totalWorkoutSets = session.exercises.reduce(
    (total, exercise) => total + exercise.sets.length,
    0
  );
  const completedWorkoutSets = session.exercises.reduce(
    (total, exercise) =>
      total + exercise.sets.filter((set) => set.completed).length,
    0
  );
  const workoutProgressPercent = totalWorkoutSets
    ? Math.round((completedWorkoutSets / totalWorkoutSets) * 100)
    : 0;

  const currentExercise =
    session.exercises.find((exercise) => exercise.id === activeExerciseId) ||
    session.exercises.find(
      (exercise) => exercise.id === activeSet?.exerciseId
    ) ||
    session.exercises.find((exercise) =>
      exercise.sets.some((set) => !set.completed)
    ) ||
    (allSetsCompleted
      ? session.exercises.find(
          (exercise) => exercise.id === lastCompletedExerciseId
        )
      : null) ||
    (allSetsCompleted ? null : session.exercises[0]) ||
    null;
  const currentExerciseIndex = currentExercise
    ? session.exercises.findIndex(
        (exercise) => exercise.id === currentExercise.id
      )
    : -1;
  const activeWorkoutPosition = getSessionSet(session, activeSet);
  const activeWorkoutSetIndex = activeWorkoutPosition
    ? activeWorkoutPosition.exercise.sets.findIndex(
        (set) => set.id === activeWorkoutPosition.set.id
      )
    : -1;
  const isPreviewingExercise = Boolean(
    currentExercise &&
      activeWorkoutPosition &&
      !idsMatch(currentExercise.id, activeWorkoutPosition.exercise.id)
  );
  const visibleExerciseGroups = currentExercise
    ? [
        {
          group: null,
          exercises: [currentExercise],
        },
      ]
    : [];
  const shouldAnimateExercisePanel = exercisePanelTransition.sequence > 0;

  useEffect(() => {
    const strip = exerciseStripRef.current;
    const currentExerciseId = currentExercise?.id || null;
    const activeThumbnail = currentExerciseId
      ? exerciseThumbnailRefs.current[currentExerciseId]
      : null;

    if (!strip || !activeThumbnail) {
      return;
    }

    const stripRect = strip.getBoundingClientRect();
    const thumbnailRect = activeThumbnail.getBoundingClientRect();
    const visibleLeft = stripRect.left;
    const visibleRight = stripRect.right;

    if (
      thumbnailRect.left >= visibleLeft &&
      thumbnailRect.right <= visibleRight
    ) {
      return;
    }

    const plusButton = addExerciseButtonRef.current;
    const styles = window.getComputedStyle(strip);
    const leftPadding = Number.parseFloat(styles.paddingLeft) || 0;
    const activeLeftInScroll =
      thumbnailRect.left - stripRect.left + strip.scrollLeft;
    const targetActiveLeft = activeLeftInScroll - leftPadding;
    let targetScrollLeft = targetActiveLeft;

    if (plusButton) {
      const plusRect = plusButton.getBoundingClientRect();
      const plusRightInScroll = plusRect.right - stripRect.left + strip.scrollLeft;
      const targetPlusRight = plusRightInScroll - strip.clientWidth;

      targetScrollLeft = Math.min(targetActiveLeft, targetPlusRight);
    }

    const maxScrollLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const nextScrollLeft = Math.min(
      Math.max(0, targetScrollLeft),
      maxScrollLeft
    );

    strip.scrollTo({
      behavior: "smooth",
      left: nextScrollLeft,
    });
  }, [currentExercise?.id]);

  function getThumbnailSetForExercise(exercise) {
    return (
      exercise.sets.find(
        (set) => !set.completed && canActivateSet(exercise.id, set.id)
      ) ||
      exercise.sets.find((set) => !set.completed) ||
      exercise.sets[0] ||
      null
    );
  }

  function activateExerciseFromThumbnail(exercise) {
    if (idsMatch(currentExercise?.id, exercise.id)) {
      setDetailExercise(getExerciseDetailRecord(exercise));
      return;
    }

    const nextSet = getThumbnailSetForExercise(exercise);

    if (!nextSet) {
      return;
    }

    prepareExercisePanelTransition(exercise.id);
    setActiveExerciseId(exercise.id);
    setTargetSuggestionPreview(null);
    updateSession((currentSession) => ({
      ...currentSession,
      activeExerciseId: exercise.id,
    }));
  }

  function toggleTargetSuggestionPreview(exerciseId, setId) {
    setTargetSuggestionPreview((current) =>
      current?.exerciseId === exerciseId && current?.setId === setId
        ? null
        : { exerciseId, setId }
    );
  }

  function returnToCurrentSet() {
    if (!activeWorkoutPosition) {
      return;
    }

    setActiveWorkoutFocus(activeSet);

    if (returnToCurrentSetScrollTimerRef.current) {
      window.clearTimeout(returnToCurrentSetScrollTimerRef.current);
    }

    returnToCurrentSetScrollTimerRef.current = window.setTimeout(() => {
      returnToCurrentSetScrollTimerRef.current = null;
      setRowRefs.current[activeWorkoutPosition.set.id]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 280);
  }

  function renderLatestSetHistory(exercise) {
    const references = getHistoryPerformanceReferences(exercise);
    const selectedSource = getSelectedHistoryReferenceSource(exercise);
    const referenceOptions = [
      references.mostRecent && {
        isDeload: references.mostRecentIsDeload,
        label: "Most recent sets",
        performance: references.mostRecent,
        source: "most-recent",
      },
      !references.samePerformance &&
        references.lastCompleted && {
          isDeload: references.lastCompletedIsDeload,
          label: "Previous completion of this workout",
          performance: references.lastCompleted,
          source: "last-completed",
        },
    ].filter(Boolean);
    const hasReferenceChoice = referenceOptions.length > 1;
    const radioName = `history-reference-${getHistoryPerformanceCacheKey(exercise)}`;

    function selectReference(source) {
      const cacheKey = getHistoryPerformanceCacheKey(exercise);

      setHistoryReferenceSourceByExercise((current) => ({
        ...current,
        [cacheKey]: source,
      }));
    }

    return (
      <div
        style={{
          borderTop: "1px solid var(--border)",
          display: "grid",
          gap: "3px",
          marginTop: "10px",
          paddingTop: "8px",
        }}
      >
        {!referenceOptions.length ? (
          <div
            style={{
              color: "var(--text-muted)",
              fontSize: "12px",
            }}
          >
            No completed history for this exercise yet.
          </div>
        ) : (
          referenceOptions.map((reference) => {
            const workout = reference.performance.workout || {};
            const completedAt =
              workout.completedAt ||
              workout.completedAtIso ||
              workout.completed_at ||
              workout.workoutStartedAtIso ||
              workout.startedAtIso ||
              workout.startedAt;
            const workoutName =
              workout.templateName || workout.workoutName || workout.name || "";

            return (
              <div
                key={reference.source}
                style={{
                  borderTop:
                    reference.source === "last-completed"
                      ? "1px solid var(--border)"
                      : "none",
                  display: "grid",
                  gap: "3px",
                  paddingTop:
                    reference.source === "last-completed" ? "7px" : "0",
                }}
              >
                <div
                  style={{
                    color: "var(--text-muted)",
                    display: "grid",
                    fontSize: "12px",
                    fontWeight: 700,
                    gap: "2px",
                  }}
                >
                  <div>
                    {hasReferenceChoice ? (
                      <label
                        style={{
                          alignItems: "center",
                          cursor: "pointer",
                          display: "inline-flex",
                          gap: "5px",
                        }}
                      >
                        <input
                          checked={selectedSource === reference.source}
                          name={radioName}
                          onChange={() => selectReference(reference.source)}
                          type="radio"
                        />
                        <span>{reference.label}</span>
                      </label>
                    ) : (
                      <span>{reference.label}</span>
                    )}
                  </div>
                  {(workoutName || completedAt || reference.isDeload) && (
                    <div
                      style={{
                        columnGap: "0",
                        display: "flex",
                        flexWrap: "wrap",
                        rowGap: "2px",
                      }}
                    >
                      {workoutName && <span>{workoutName}</span>}
                      {(completedAt || reference.isDeload) && (
                        <span style={{ whiteSpace: "nowrap" }}>
                          {workoutName && completedAt ? " · " : ""}
                          {completedAt || ""}
                          {reference.isDeload
                            ? `${completedAt ? " · " : ""}Deload`
                            : ""}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                {reference.performance.exercise?.sets?.length ? (
                  <>
                    <div
                      style={{
                        alignItems: "center",
                        color: "var(--text-muted)",
                        columnGap: "4px",
                        display: "grid",
                        fontSize: "14px",
                        fontWeight: "bold",
                        gridTemplateColumns: "78px 50px 46px 36px 42px",
                        lineHeight: 1,
                        padding: "0 2px",
                      }}
                    >
                      <span>Set</span>
                      <span style={{ textAlign: "center" }} title="Weight"><Weight size={15} aria-label="Weight" /></span>
                      <span style={{ textAlign: "center" }} title="Reps"><Hash size={15} aria-label="Reps" /></span>
                      <span style={{ textAlign: "center" }} title="RIR"><BatteryMedium size={15} aria-label="RIR" /></span>
                      <span style={{ textAlign: "center" }} title="e1RM"><Dumbbell size={15} aria-label="e1RM" /></span>
                    </div>
                    {reference.performance.exercise.sets.map((set, setIndex) => {
                      const weight = firstPresentValue(set.actualWeight);
                      const reps = firstPresentValue(set.actualReps);
                      const rir = firstPresentValue(set.actualRir);
                      const e1rm = isBlankValue(reps)
                        ? null
                        : getHistorySetE1RM(exercise, set, workout);

                      return (
                        <div
                          key={set.id || setIndex}
                          style={{
                            alignItems: "center",
                            color: "var(--text-muted)",
                            columnGap: "4px",
                            display: "grid",
                            fontSize: "12px",
                            gridTemplateColumns: "78px 50px 46px 36px 42px",
                            lineHeight: 1,
                            padding: "0 2px",
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>{setIndex + 1}</span>
                          <span style={{ textAlign: "center" }}>{displayHistoricalWeight(weight)}</span>
                          <span style={{ textAlign: "center" }}>{displayHistoricalValue(reps)}</span>
                          <span style={{ textAlign: "center" }}>{displayHistoricalValue(rir)}</span>
                          <span style={{ textAlign: "center" }}>{formatSessionE1RMDisplay(e1rm)}</span>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <div style={{ color: "var(--text-muted)", fontSize: "12px" }}>
                    No completed sets recorded.
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  }

  function saveSessionName() {
    const nextName = sessionNameDraft.trim();

    if (!nextName) {
      return;
    }

    updateSession((s) => ({
      ...s,
      templateName: nextName,
    }));
    setTemplates(
      templates.map((template) =>
        template.id === session.templateId
          ? {
              ...template,
              name: nextName,
            }
          : template
      )
    );
    setEditingSessionName(false);
  }

  function hasStructuralChanges() {
    const original = templates.find((t) => t.id === session.templateId);

    if (!original) return false;

    const originalById = new Map(
      (original.exercises || []).map((exercise) => [String(exercise.id), exercise])
    );
    const getExpectedSetCount = (exercise) => {
      if (!session.planId || !Array.isArray(exercise?.weeklyPrescriptions)) {
        return getPlanWorkingSetCount(exercise);
      }

      const weekPrescription = exercise.weeklyPrescriptions.find(
        (week) => Number(week.weekNumber) === Number(session.planWeek)
      );

      return Math.max(
        1,
        Number(weekPrescription?.sets) || getPlanWorkingSetCount(exercise)
      );
    };
    const getStructuralSignature = (exercises, { usePlanExpectedSets = false } = {}) =>
      exercises.map((ex) => ({
        equipment: formatList(ex.equipment),
        exerciseId: ex.exerciseId || null,
        muscles: formatList(ex.muscles),
        name: ex.name,
        setCount: usePlanExpectedSets && originalById.has(String(ex.id))
          ? getExpectedSetCount(originalById.get(String(ex.id)))
          : getPlanWorkingSetCount(ex),
        supersetGroup: ex.supersetGroup || null,
      }));

    return (
      JSON.stringify(
        getStructuralSignature(original.exercises, {
          usePlanExpectedSets: true,
        })
      ) !== JSON.stringify(getStructuralSignature(session.exercises))
    );
  }

  function getWorkoutUpdateOptions() {
    const original = templates.find((t) => t.id === session.templateId);

    if (!original) {
      return [];
    }

    const originalById = new Map(
      (original.exercises || []).map((exercise) => [String(exercise.id), exercise])
    );
    const sessionById = new Map(
      (session.exercises || []).map((exercise) => [String(exercise.id), exercise])
    );
    const changes = [];
    const formatValueChange = (before, after) =>
      `${before || "—"} -> ${after || "—"}`;
    const formatExercisePrescriptionRange = (exercise, getter) => {
      const values = [
        ...new Set(
          (exercise?.sets || [])
            .filter((set) => !set?.isDropSet && !set?.is_drop_set)
            .map((set) => getter(set))
            .filter(Boolean)
        ),
      ];

      return values.length > 1 ? values.join("-") : values[0] || "—";
    };
    const getExpectedSetCount = (exercise) => {
      if (!session.planId || !Array.isArray(exercise?.weeklyPrescriptions)) {
        return getPlanWorkingSetCount(exercise);
      }

      const weekPrescription = exercise.weeklyPrescriptions.find(
        (week) => Number(week.weekNumber) === Number(session.planWeek)
      );

      return Math.max(
        1,
        Number(weekPrescription?.sets) || getPlanWorkingSetCount(exercise)
      );
    };
    const originalOrder = (original.exercises || []).map((exercise) => String(exercise.id));
    const sessionOrder = (session.exercises || []).map((exercise) => String(exercise.id));
    const getSessionPrescriptionEditFields = (exerciseId) =>
      new Set(session.prescriptionEditFieldsByExercise?.[exerciseId] || []);

    if (
      originalOrder.length === sessionOrder.length &&
      originalOrder.some((id, index) => id !== sessionOrder[index])
    ) {
      changes.push({
        id: "order",
        label: "Exercise order changed",
        type: "order",
      });
    }

    (session.exercises || []).forEach((exercise) => {
      const originalExercise = originalById.get(String(exercise.id));

      if (!originalExercise) {
        changes.push({
          exerciseId: exercise.id,
          id: `exercise-add:${exercise.id}`,
          label: `Add exercise: ${exercise.name || "Exercise"}`,
          type: "exercise-add",
        });
        return;
      }

      const exerciseChanged =
        String(originalExercise.exerciseId || "") !== String(exercise.exerciseId || "") ||
        String(originalExercise.name || "") !== String(exercise.name || "") ||
        formatList(originalExercise.equipment) !== formatList(exercise.equipment) ||
        formatList(originalExercise.muscles) !== formatList(exercise.muscles);

      if (exerciseChanged) {
        changes.push({
          exerciseId: exercise.id,
          id: `exercise-replace:${exercise.id}`,
          label: `${originalExercise.name || "Exercise"} -> ${exercise.name || "Exercise"}`,
          type: "exercise-replace",
        });
      }

      const expectedSetCount = getExpectedSetCount(originalExercise);

      const sessionWorkingSetCount = getPlanWorkingSetCount(exercise);

      if (expectedSetCount !== sessionWorkingSetCount) {
        changes.push({
          exerciseId: exercise.id,
          id: `sets:${exercise.id}`,
          label: `${exercise.name || "Exercise"}: sets ${formatValueChange(
            expectedSetCount,
            sessionWorkingSetCount
          )}`,
          type: "sets",
        });
      }

      const originalReps = formatExercisePrescriptionRange(
        originalExercise,
        getSetPrescribedReps
      );
      const sessionReps = formatExercisePrescriptionRange(exercise, getSetPrescribedReps);
      const prescriptionEditFields = getSessionPrescriptionEditFields(exercise.id);

      if (prescriptionEditFields.has("reps") && originalReps !== sessionReps) {
        changes.push({
          exerciseId: exercise.id,
          id: `reps:${exercise.id}`,
          label: `${exercise.name || "Exercise"}: reps ${formatValueChange(
            originalReps,
            sessionReps
          )}`,
          type: "reps",
        });
      }

      const originalRir = formatExercisePrescriptionRange(
        originalExercise,
        getSetPrescribedRir
      );
      const sessionRir = formatExercisePrescriptionRange(exercise, getSetPrescribedRir);

      if (prescriptionEditFields.has("rir") && originalRir !== sessionRir) {
        changes.push({
          exerciseId: exercise.id,
          id: `rir:${exercise.id}`,
          label: `${exercise.name || "Exercise"}: RIR ${formatValueChange(
            originalRir,
            sessionRir
          )}`,
          type: "rir",
        });
      }

      if (
        String(originalExercise.supersetGroup || "") !==
        String(exercise.supersetGroup || "")
      ) {
        changes.push({
          exerciseId: exercise.id,
          id: `superset:${exercise.id}`,
          label: `${exercise.name || "Exercise"}: superset ${formatValueChange(
            originalExercise.supersetGroup || "",
            exercise.supersetGroup || ""
          )}`,
          type: "superset",
        });
      }
    });

    (original.exercises || []).forEach((exercise) => {
      if (!sessionById.has(String(exercise.id))) {
        changes.push({
          exerciseId: exercise.id,
          id: `exercise-remove:${exercise.id}`,
          label: `Remove exercise: ${exercise.name || "Exercise"}`,
          type: "exercise-remove",
        });
      }
    });

    return changes;
  }

  function hasWorkoutTemplateUpdates() {
    return getWorkoutUpdateOptions().length > 0;
  }

  function getDefaultWorkoutUpdateSelections(options = getWorkoutUpdateOptions()) {
    return Object.fromEntries(options.map((option) => [option.id, true]));
  }

  function getSelectedWorkoutChangeState(selections, changes = getWorkoutUpdateOptions()) {
    const selectedChanges = changes.filter((change) => selections[change.id] !== false);
    const selectedExerciseChanges = new Map();
    const getSelectedExerciseFields = (exerciseId) => {
      const key = String(exerciseId);
      const fields = selectedExerciseChanges.get(key) || new Set();

      selectedExerciseChanges.set(key, fields);
      return fields;
    };

    selectedChanges.forEach((change) => {
      if (change.type === "order") {
        return;
      }

      getSelectedExerciseFields(change.exerciseId).add(change.type);
    });

    return {
      order: selectedChanges.some((change) => change.type === "order"),
      selectedChanges,
      selectedExerciseChanges,
    };
  }

  function mergeWeeklyPrescriptions(originalExercise, sessionExercise, selectedFields) {
    if (!Array.isArray(originalExercise?.weeklyPrescriptions)) {
      return sessionExercise?.weeklyPrescriptions;
    }

    if (!Array.isArray(sessionExercise?.weeklyPrescriptions)) {
      return originalExercise.weeklyPrescriptions;
    }

    const sessionWeeksByNumber = new Map(
      sessionExercise.weeklyPrescriptions.map((week) => [
        Number(week.weekNumber),
        week,
      ])
    );

    return originalExercise.weeklyPrescriptions.map((originalWeek) => {
      const sessionWeek = sessionWeeksByNumber.get(Number(originalWeek.weekNumber));

      if (!sessionWeek) {
        return originalWeek;
      }

      return {
        ...originalWeek,
        ...(selectedFields?.has("sets") ? { sets: sessionWeek.sets } : {}),
        ...(selectedFields?.has("reps") ? { reps: sessionWeek.reps } : {}),
        ...(selectedFields?.has("rir") ? { rir: sessionWeek.rir } : {}),
      };
    });
  }

  function mergeSetPrescription(originalSet, sessionSet, selectedFields) {
    if (!sessionSet) {
      return originalSet;
    }

    return {
      ...originalSet,
      ...(selectedFields?.has("reps")
        ? {
            ...(getSetMinimumReps(sessionSet)
              ? { minimumReps: getSetMinimumReps(sessionSet) }
              : {}),
            prescribedReps: getSetPrescribedReps(sessionSet),
            reps: getSetPrescribedReps(sessionSet),
          }
        : {}),
      ...(getSetPrescribedRestSeconds(sessionSet)
        ? {
            prescribedRestSeconds: getSetPrescribedRestSeconds(sessionSet),
            restSeconds: getSetPrescribedRestSeconds(sessionSet),
          }
        : {}),
      ...(selectedFields?.has("rir")
        ? {
            prescribedRir: getSetPrescribedRir(sessionSet),
            rir: getSetPrescribedRir(sessionSet),
          }
        : {}),
    };
  }

  function buildTemplateExercisesFromSelectedUpdates(selections) {
    const original = templates.find((t) => t.id === session.templateId);
    const changeState = getSelectedWorkoutChangeState(selections);
    const { order, selectedExerciseChanges } = changeState;

    if (!original) {
      return createNextTemplateExercisesFromSession();
    }

    const sessionTemplateExercises = createNextTemplateExercisesFromSession();
    const getSessionTemplateExercise = (exerciseId) =>
      sessionTemplateExercises.find((item) => idsMatch(item.id, exerciseId));
    const buildMergedExercise = (originalExercise, sessionExercise) => {
      const selectedFields =
        selectedExerciseChanges.get(String(originalExercise.id)) || new Set();
      const sourceExercise = selectedFields.has("exercise-replace")
        ? sessionExercise || originalExercise
        : originalExercise;
      const originalWorkingSets = (originalExercise.sets || []).filter(
        (set) => !set?.isDropSet && !set?.is_drop_set
      );
      const sessionWorkingSets = (sessionExercise?.sets || []).filter(
        (set) => !set?.isDropSet && !set?.is_drop_set
      );
      const originalDropSets = (originalExercise.sets || []).filter(
        (set) => set?.isDropSet || set?.is_drop_set
      );
      const setCount = selectedFields.has("sets")
        ? sessionWorkingSets.length || originalWorkingSets.length || 1
        : originalWorkingSets.length || 1;
      const sourceSets = Array.from({ length: setCount }, (_, index) => {
        const originalSet =
          originalWorkingSets[index] ||
          originalWorkingSets.at(-1) ||
          {};
        const sessionSet = sessionWorkingSets[index];

        return {
          ...mergeSetPrescription(originalSet, sessionSet, selectedFields),
          id: originalSet.id || Date.now() + Math.random() + index,
        };
      });

      return {
        ...sourceExercise,
        id: originalExercise.id,
        supersetGroup: selectedFields.has("superset")
          ? sessionExercise?.supersetGroup || null
          : originalExercise.supersetGroup || null,
        weeklyPrescriptions: mergeWeeklyPrescriptions(
          originalExercise,
          sessionExercise,
          selectedFields
        ),
        sets: [...sourceSets, ...originalDropSets],
      };
    };
    const buildAddedExercise = (sessionExercise) =>
      selectedExerciseChanges.get(String(sessionExercise.id))?.has("exercise-add")
        ? sessionExercise
        : null;

    if (order) {
      return sessionTemplateExercises
        .map((sessionExercise) => {
          const originalExercise = (original.exercises || []).find((item) =>
            idsMatch(item.id, sessionExercise.id)
          );

          if (!originalExercise) {
            return buildAddedExercise(sessionExercise);
          }

          return buildMergedExercise(originalExercise, sessionExercise);
        })
        .filter(Boolean);
    }

    const mergedOriginalExercises = (original.exercises || []).map((originalExercise) => {
      const sessionExercise = getSessionTemplateExercise(originalExercise.id);
      const selectedFields =
        selectedExerciseChanges.get(String(originalExercise.id)) || new Set();

      if (selectedFields.has("exercise-remove")) {
        return null;
      }

      return buildMergedExercise(originalExercise, sessionExercise);
    });
    const addedExercises = sessionTemplateExercises
      .filter(
        (sessionExercise) =>
          !(original.exercises || []).some((originalExercise) =>
            idsMatch(originalExercise.id, sessionExercise.id)
          )
      )
      .map(buildAddedExercise);

    return [...mergedOriginalExercises, ...addedExercises].filter(Boolean);
  }

  function completeWorkout({ workoutUpdateSelections: selections = {} } = {}) {
    if (session.workoutTimerPaused) {
      return;
    }

    resetRestTimer();
    void triggerNativeWorkoutCompletionHaptic();

    const hasTemplateUpdates = hasWorkoutTemplateUpdates();
    const selectedTemplateExercises =
      hasTemplateUpdates && Object.values(selections).some(Boolean)
        ? buildTemplateExercisesFromSelectedUpdates(selections)
        : null;
    const completedAtIso = new Date().toISOString();
    const durationSeconds = getWorkoutDurationSeconds(session);
    let completedWorkout = {
      ...session,
      id: createCompletedWorkoutId(session.id),
      sourceSessionId: session.id,
      completedAt: new Date(completedAtIso).toLocaleDateString(),
      completedAtIso,
      durationSeconds,
    };
    let nextTemplates = templates;

    const metadataUpdates = {
      ...exerciseMetadata,
    };

    completedWorkout.exercises.forEach((exercise) => {
      const exerciseMetadataId = getExerciseMetadataId(exercise);

      if (!exerciseMetadataId) {
        return;
      }

      const existing = metadataUpdates[exerciseMetadataId] || {};
      const hasStagedNote = Object.prototype.hasOwnProperty.call(
        exercise,
        "sessionNote"
      );

      if (hasStagedNote) {
        metadataUpdates[exerciseMetadataId] = {
          ...existing,
          note: exercise.sessionNote || "",
        };
      }

      let bestE1RM = null;

      exercise.sets
        .filter((set) => set.completed && !set.isDropSet)
        .forEach((set) => {
        const e1rm = calculateSessionE1RM(
          exercise,
          set.actualWeight,
          set.actualReps,
          set.actualRir
        );

        if (e1rm && (bestE1RM === null || e1rm > bestE1RM)) {
          bestE1RM = e1rm;
        }
      });

      if (bestE1RM === null) {
        return;
      }

      const currentMetadata = metadataUpdates[exerciseMetadataId] || {};

      metadataUpdates[exerciseMetadataId] = {
        ...currentMetadata,

        latestE1RM: {
          value: bestE1RM,
          date: completedWorkout.completedAt,
        },

        maxE1RM:
          !currentMetadata.maxE1RM || bestE1RM > currentMetadata.maxE1RM.value
            ? {
                value: bestE1RM,
                date: completedWorkout.completedAt,
              }
            : currentMetadata.maxE1RM,
      };
    });

    completedWorkout = stripSessionOnlySetValuesForHistory(completedWorkout);

    const nextHistory = [completedWorkout, ...history];
    const planCompletionUpdate = getPlanCompletionUpdate(completedWorkout);
    const completedPlan = planCompletionUpdate.completedPlan;

    nextTemplates = nextTemplates.map((t) =>
      t.id === session.templateId
        ? {
            ...t,

            name: completedWorkout.templateName,

            lastCompleted: completedWorkout.completedAt,

            ...(selectedTemplateExercises
              ? {
                  exercises: selectedTemplateExercises,
                }
              : {}),
          }
        : t
    );

    setExerciseMetadata(metadataUpdates);

    setHistory(nextHistory);

    setPlans(planCompletionUpdate.plans);

    setTemplates(nextTemplates);

    setConfirmComplete(false);

    const committedWorkoutData = {
      exerciseMetadata: metadataUpdates,
      history: nextHistory,
      plans: planCompletionUpdate.plans,
      selectedSessionId: null,
      sessions: sessions.filter((s) => s.id !== session.id),
      templates: nextTemplates,
    };

    onWorkoutDataCommitted?.(committedWorkoutData);

    if (completedPlan) {
      onPlanCompletionNeeded?.({
        completedWorkout,
        planId: completedPlan.id,
        planName: completedPlan.name,
      });
    }

    finishCompletedWorkout(completedWorkout);
  }

  const warmupExercise = warmupExerciseId
    ? session.exercises.find((exercise) => exercise.id === warmupExerciseId)
    : null;
  const warmupRecommendations = warmupExercise
    ? getWarmupRecommendations(warmupExercise)
    : null;
  const workoutUpdateOptions = showApplyChangesPrompt
    ? getWorkoutUpdateOptions()
    : [];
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
  const targetAttributesPreviewSet = session.exercises
    .flatMap((exercise) => exercise.sets || [])
    .find((set) => !set.isDropSet) || null;
  const resolvedTargetAttributes = getTargetAttributesForSet(
    targetAttributesPreviewSet
  );
  const configuredTargetAttributes = session.targetAttributes || {};
  return (
    <div
      style={{
        background: session.workoutTimerPaused
          ? "linear-gradient(rgba(0,0,0,.16), rgba(0,0,0,.16)), var(--bg)"
          : "var(--bg)",
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        transition: "background 180ms ease",
      }}
    >
      <style>
        {`
          .session-exercise-strip {
            scrollbar-width: none;
            -webkit-touch-callout: none;
            -webkit-user-select: none;
            user-select: none;
          }

          .session-exercise-strip * {
            -webkit-touch-callout: none;
            -webkit-user-select: none;
            user-select: none;
          }

          .session-exercise-strip::-webkit-scrollbar {
            display: none;
          }

          .session-utilities__timer-summary-button {
            flex: 1 1 auto;
          }

          .session-utilities__timer-summary-button--icon-only {
            box-sizing: border-box;
            flex: 0 0 40px;
            width: 40px;
          }

          .session-utilities__timer-pill--active {
            box-shadow: 0 0 0 1px color-mix(in srgb, currentColor 14%, transparent),
              0 5px 14px rgba(0, 0, 0, 0.06);
          }

          .session-utilities__spotify-pill--secondary {
            background: var(--surface-muted) !important;
            border-color: color-mix(in srgb, var(--border) 82%, transparent) !important;
          }

          .session-utilities__compact-action,
          .session-utilities__expanded-action,
          .session-utilities__spotify-summary-button,
          .session-utilities__spotify-artwork-button {
            touch-action: manipulation;
          }

          .session-utilities__expanded {
            box-shadow: 0 7px 18px rgba(0, 0, 0, 0.065);
          }

          .session-utilities__expanded--timer {
            position: relative;
          }

          .session-utilities__expanded--spotify {
            border-left: 3px solid color-mix(in srgb, #1db954 60%, var(--border)) !important;
          }

          @media (max-width: 390px) {
            .session-utilities__summary {
              grid-template-columns: minmax(0, 1fr);
            }

            .session-utilities__spotify-pill {
              justify-self: end;
            }
          }

          .session-current-exercise-panel {
            animation-duration: 260ms;
            animation-fill-mode: both;
            animation-timing-function: cubic-bezier(.2, .8, .2, 1);
            will-change: opacity, transform;
          }

          .session-current-exercise-panel[data-direction="next"] {
            animation-name: sessionExerciseSlideNext;
          }

          .session-current-exercise-panel[data-direction="previous"] {
            animation-name: sessionExerciseSlidePrevious;
          }

          .session-workout-actions-sheet,
          .session-target-options-sheet,
          .session-plate-loading-sheet {
            animation: sessionSheetSlideUp 320ms cubic-bezier(.16, 1, .3, 1) both;
            will-change: opacity, transform;
          }

          .session-workout-actions-sheet[data-closing="true"],
          .session-target-options-sheet[data-closing="true"],
          .session-plate-loading-sheet[data-closing="true"] {
            animation-name: sessionSheetSlideDown;
          }

          @keyframes sessionExerciseSlideNext {
            from {
              opacity: 0.82;
              transform: translateX(22px);
            }

            to {
              opacity: 1;
              transform: translateX(0);
            }
          }

          @keyframes sessionExerciseSlidePrevious {
            from {
              opacity: 0.82;
              transform: translateX(-22px);
            }

            to {
              opacity: 1;
              transform: translateX(0);
            }
          }

          @keyframes sessionSheetSlideUp {
            from {
              opacity: 0.25;
              transform: translateY(calc(100% + 24px));
            }

            to {
              opacity: 1;
              transform: translateY(0);
            }
          }

          @keyframes sessionSheetSlideDown {
            from {
              opacity: 1;
              transform: translateY(0);
            }

            to {
              opacity: 0;
              transform: translateY(calc(100% + 24px));
            }
          }

          @media (prefers-reduced-motion: reduce) {
            .session-current-exercise-panel,
            .session-workout-actions-sheet,
            .session-target-options-sheet,
            .session-plate-loading-sheet {
              animation: none;
            }
          }
        `}
      </style>
      <div
        style={{
          position: "sticky",
          top: 0,
          background: "var(--surface)",
          zIndex: 10,
          padding: "20px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        {confirmExitWorkout && (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background: "rgba(0,0,0,.45)",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              zIndex: 9999,
            }}
          >
            <div
              style={{
                background: "var(--danger-bg)",
                color: "var(--danger-text)",
                border: "2px solid #c66",
                borderRadius: "12px",
                padding: "20px",
                minWidth: "260px",
                boxShadow: "0 0 20px rgba(0,0,0,.35)",
              }}
            >
              <div
                style={{
                  marginBottom: "12px",
                  fontWeight: "bold",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontWeight: "bold",
                    marginBottom: "12px",
                  }}
                >
                  <AlertTriangle size={22} />
                  <span>End Workout?</span>
                </div>
              </div>

              <div
                style={{
                  marginBottom: "16px",
                }}
              >
                Any entered info will be lost.
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <IconButton
                  label="Cancel"
                  onClick={() => setConfirmExitWorkout(false)}
                >
                  <X size={18} />
                </IconButton>

                <IconButton
                  label="End workout"
                  tone="danger"
                  onClick={endWorkoutWithoutSaving}
                >
                  <Check size={18} />
                </IconButton>
              </div>
            </div>
          </div>
        )}
        {pendingDeleteExercise && (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background: "rgba(0,0,0,.45)",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              zIndex: 9999,
            }}
          >
            <div
              style={{
                background: "var(--danger-bg)",
                color: "var(--danger-text)",
                border: "2px solid #c66",
                borderRadius: "12px",
                padding: "20px",
                width: "280px",
                textAlign: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  marginBottom: "10px",
                  fontWeight: "bold",
                  fontSize: "18px",
                }}
              >
                <AlertTriangle size={22} />
                <span>Delete Exercise?</span>
              </div>

              <div
                style={{
                  fontSize: "14px",
                  marginBottom: "16px",
                }}
              >
                {pendingDeleteExercise.name}
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <IconButton
                  label="Cancel"
                  onClick={() => setPendingDeleteExercise(null)}
                >
                  <X size={18} />
                </IconButton>

                <IconButton
                  label="Delete exercise"
                  tone="danger"
                  onClick={() => {
                    deleteExercise(pendingDeleteExercise.id);

                    setPendingDeleteExercise(null);
                  }}
                >
                  <Check size={18} />
                </IconButton>
              </div>
            </div>
          </div>
        )}
        {pendingDeleteSet && (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background: "rgba(0,0,0,.45)",
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              zIndex: 9999,
            }}
          >
            <div
              style={{
                background: "var(--danger-bg)",
                color: "var(--danger-text)",
                border: "2px solid #c66",
                borderRadius: "12px",
                padding: "20px",
                width: "280px",
                textAlign: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  marginBottom: "16px",
                  fontWeight: "bold",
                  fontSize: "18px",
                }}
              >
                <AlertTriangle size={22} />
                <span>Delete Set?</span>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <IconButton
                  label="Cancel"
                  onClick={() => setPendingDeleteSet(null)}
                >
                  <X size={18} />
                </IconButton>

                <IconButton
                  label="Delete set"
                  tone="danger"
                  onClick={() => {
                    deleteSet(
                      pendingDeleteSet.exerciseId,
                      pendingDeleteSet.setId
                    );

                    setPendingDeleteSet(null);
                  }}
                >
                  <Check size={18} />
                </IconButton>
              </div>
            </div>
          </div>
        )}
        <RestTimerTick
          restSeconds={restSeconds}
          restTimerRunDuration={restTimerRunDuration}
          timerExpiredAt={timerExpiredAt}
          timerFinished={timerFinished}
          timerPaused={timerPaused}
          timerRunning={timerRunning}
          timerStartedAt={timerStartedAt}
        >
          {({
            displayedRestSeconds,
            restTimerStateLabel,
            restTimerTimeLabel,
          }) => (
        <div
          aria-label="Workout utilities"
          className="session-utilities"
          style={{
            background: "color-mix(in srgb, var(--surface-raised) 88%, transparent)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            marginBottom: "12px",
            marginTop: "10px",
            padding: "6px",
          }}
        >
          <div
            className="session-utilities__summary"
            style={{
              alignItems: "center",
              display: "grid",
              gap: "6px",
              gridTemplateColumns:
                expandedSessionUtility === "timer"
                  ? "auto minmax(0, 1fr)"
                  : expandedSessionUtility === "spotify"
                  ? "auto auto"
                  : "minmax(0, 1fr) auto",
              justifyContent:
                expandedSessionUtility === "spotify" ? "space-between" : undefined,
            }}
          >
            <div
              className={`session-utilities__timer-pill${
                timerRunning || timerPaused || timerFinished
                  ? " session-utilities__timer-pill--active"
                  : ""
              }`}
              style={{
                alignItems: "center",
                background: timerFinished
                  ? "var(--danger-bg)"
                  : timerPaused
                  ? "color-mix(in srgb, var(--accent) 14%, var(--surface-raised))"
                  : timerRunning
                  ? "var(--warning-bg, rgba(255, 193, 7, .18))"
                  : expandedSessionUtility === "timer"
                  ? "color-mix(in srgb, var(--accent) 12%, var(--surface-raised))"
                  : "var(--surface-raised)",
                border: timerFinished
                  ? "1px solid #c66"
                  : timerPaused
                  ? "1px solid var(--accent)"
                  : timerRunning
                  ? "1px solid #d6a100"
                  : "1px solid var(--border)",
                borderRadius: "999px",
                boxSizing: "border-box",
                color: "var(--text)",
                display: "inline-flex",
                fontSize: "13px",
                fontWeight: 700,
                gap: "3px",
                minHeight: "44px",
                minWidth: 0,
                padding: expandedSessionUtility === "timer" ? "2px" : "0 3px",
                width: expandedSessionUtility === "timer" ? "44px" : undefined,
              }}
            >
              <button
                className={`session-utilities__timer-summary-button${
                  expandedSessionUtility === "timer"
                    ? " session-utilities__timer-summary-button--icon-only"
                    : ""
                }`}
                aria-expanded={expandedSessionUtility === "timer"}
                aria-label={
                  `${restTimerStateLabel}, ${
                    timerFinished ? `over ${restTimerTimeLabel}` : restTimerTimeLabel
                  }. ${
                    expandedSessionUtility === "timer"
                      ? "Collapse rest timer"
                      : "Show rest timer"
                  }`
                }
                onClick={() =>
                  setExpandedSessionUtility((current) =>
                    current === "timer" ? null : "timer"
                  )
                }
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  color: "inherit",
                  display: "inline-flex",
                  fontSize: "13px",
                  fontWeight: 700,
                  gap: "6px",
                  justifyContent:
                    expandedSessionUtility === "timer" ? "center" : undefined,
                  minHeight: "42px",
                  minWidth: 0,
                  padding: expandedSessionUtility === "timer" ? 0 : "3px 5px",
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  style={{
                    display: "inline-flex",
                    flex: "0 0 21px",
                    height: "21px",
                    width: "21px",
                  }}
                >
                  <Timer size={21} strokeWidth={2.25} />
                </span>
                {expandedSessionUtility !== "timer" && (
                  <span
                    aria-hidden="true"
                    style={{
                      display: "grid",
                      flex: "1 1 auto",
                      lineHeight: 1.05,
                      minWidth: "54px",
                      textAlign: "left",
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
                      {restTimerStateLabel}
                    </span>
                    <span
                      style={{
                        fontSize: "13px",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {timerFinished ? `Over ${restTimerTimeLabel}` : restTimerTimeLabel}
                    </span>
                    {(timerRunning || timerPaused) && (
                      <span
                        style={{
                          background: "color-mix(in srgb, currentColor 20%, transparent)",
                          borderRadius: "inherit",
                          display: "block",
                          height: "3px",
                          marginTop: "3px",
                          overflow: "hidden",
                          width: "100%",
                        }}
                      >
                        <span
                          style={{
                            background: "currentColor",
                            borderRadius: "inherit",
                            display: "block",
                            height: "100%",
                            transition: timerPaused ? "none" : "width 1s linear",
                            width: `${Math.max(
                              0,
                              Math.min(
                                100,
                                (displayedRestSeconds /
                                  Math.max(1, restTimerProgressTotal)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </span>
                    )}
                  </span>
                )}
              </button>

              {expandedSessionUtility !== "timer" && (
                <>
                  {!timerFinished && (
                    <button
                      className="session-utilities__compact-action"
                      aria-label={timerRunning ? "Pause rest timer" : "Start rest timer"}
                      disabled={
                        !timerRunning &&
                        !timerPaused &&
                        restMinutes * 60 + restRemainder <= 0
                      }
                      onClick={toggleRestTimer}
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
                      {timerRunning ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                  )}
                  <button
                    className="session-utilities__compact-action"
                    aria-label="Reset rest timer"
                    disabled={!timerRunning && !timerPaused && !timerFinished}
                    onClick={resetRestTimer}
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
                    <RefreshCw size={15} />
                  </button>
                </>
              )}
            </div>

            {canUseNativeSpotifyPlayback() && (
              <div
                className={`session-utilities__spotify-pill${
                  timerRunning || timerPaused || timerFinished
                    ? " session-utilities__spotify-pill--secondary"
                    : ""
                }`}
                style={{
                  alignItems: "center",
                  background:
                    expandedSessionUtility === "spotify"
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
                  className="session-utilities__spotify-summary-button"
                  aria-expanded={expandedSessionUtility === "spotify"}
                  aria-label={`${spotifyCompactLabel}. ${
                    expandedSessionUtility === "spotify"
                      ? "Collapse Spotify controls"
                      : "Show Spotify controls"
                  }`}
                  onClick={() =>
                    setExpandedSessionUtility((current) =>
                      current === "spotify" ? null : "spotify"
                    )
                  }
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
                {expandedSessionUtility !== "spotify" && (
                  <div
                    aria-label="Spotify playback controls"
                    style={{
                      alignItems: "center",
                      display: "inline-flex",
                      gap: "1px",
                    }}
                  >
                    <button
                      className="session-utilities__compact-action"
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
                      className="session-utilities__compact-action"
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
                      {spotifyState.connected &&
                      spotifyState.isPaused === false ? (
                        <Pause size={16} />
                      ) : (
                        <Play size={16} />
                      )}
                    </button>
                    <button
                      className="session-utilities__compact-action"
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
                {expandedSessionUtility !== "spotify" && (
                  <div
                    style={{
                      bottom: "3px",
                      left: "12px",
                      pointerEvents: "none",
                      position: "absolute",
                      right: "12px",
                    }}
                  >
                    <SpotifyTrackProgressDisplay
                      compact
                      spotifyState={spotifyState}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {expandedSessionUtility === "timer" && (
        <div
          aria-label={`${restTimerStateLabel} rest timer controls`}
          className="session-utilities__expanded session-utilities__expanded--timer"
          style={{
            background: timerFinished
              ? "var(--danger-bg)"
              : timerPaused
              ? "color-mix(in srgb, var(--accent) 14%, var(--surface-raised))"
              : timerRunning
              ? "var(--warning-bg, rgba(255, 193, 7, .18))"
              : "var(--surface-raised)",

            border: timerFinished
              ? "2px solid #c66"
              : timerPaused
              ? "2px solid var(--accent)"
              : timerRunning
              ? "2px solid #d6a100"
              : "1px solid var(--border)",

            borderRadius: "12px",
            padding: "8px",
            marginTop: "6px",
            display: "grid",
            gap: "6px",
          }}
        >
          <div
            style={{
              alignItems: "center",
              display: "flex",
              gap: "6px",
              justifyContent: "center",
              minWidth: 0,
            }}
          >
          <button
            className="session-utilities__expanded-action"
            aria-label="Subtract 15 seconds from rest timer"
            onClick={() => adjustRestTimer(-15)}
            style={{
              alignItems: "center",
              borderRadius: "999px",
              display: "inline-flex",
              height: "44px",
              justifyContent: "center",
              minWidth: "44px",
              padding: "6px",
            }}
            type="button"
          >
            <Minus size={18} />
          </button>

          <div
            style={{
              alignItems: "center",
              display: "flex",
              flexDirection: "row",
              justifyContent: "center",
              minWidth:
                timerRunning || timerPaused || timerFinished ? "72px" : "100px",
            }}
          >
            {timerRunning || timerPaused || timerFinished ? (
              <strong
                aria-live={timerFinished ? "polite" : "off"}
                style={{
                  fontSize: "20px",
                  fontVariantNumeric: "tabular-nums",
                  lineHeight: 1,
                  textAlign: "center",
                }}
              >
                {timerFinished ? "Over " : ""}
                {restTimerTimeLabel}
              </strong>
            ) : (
              <>
                <select
                  aria-label="Rest timer minutes"
                  style={{
                    fontSize: "18px",
                    minHeight: "44px",
                    minWidth: "44px",
                    padding: "5px",
                  }}
                  value={restMinutes}
                  onChange={(e) => setRestMinutes(Number(e.target.value))}
                >
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true" style={{ padding: "0 2px" }}>
                  :
                </span>
                <select
                  aria-label="Rest timer seconds"
                  style={{
                    fontSize: "18px",
                    minHeight: "44px",
                    minWidth: "44px",
                    padding: "5px",
                  }}
                  value={restRemainder}
                  onChange={(e) => setRestRemainder(Number(e.target.value))}
                >
                  {Array.from(
                    new Set([0, 5, 15, 30, 45, restRemainder])
                  )
                    .sort((left, right) => left - right)
                    .map((n) => (
                    <option key={n} value={n}>
                      {String(n).padStart(2, "0")}
                    </option>
                    ))}
                </select>
              </>
            )}
          </div>

          <button
            className="session-utilities__expanded-action"
            aria-label="Add 15 seconds to rest timer"
            onClick={() => adjustRestTimer(15)}
            style={{
              alignItems: "center",
              borderRadius: "999px",
              display: "inline-flex",
              height: "44px",
              justifyContent: "center",
              minWidth: "44px",
              padding: "6px",
            }}
            type="button"
          >
            <Plus size={18} />
          </button>

          <button
            className="session-utilities__expanded-action"
            aria-hidden={timerFinished ? "true" : undefined}
            aria-label={
              timerFinished
                ? "Rest timer finished"
                : timerRunning
                ? "Pause rest timer"
                : timerPaused
                ? "Resume rest timer"
                : "Start rest timer"
            }
            disabled={
              timerFinished ||
              (!timerPaused && restMinutes * 60 + restRemainder <= 0)
            }
            style={{
              alignItems: "center",
              display: "inline-flex",
              justifyContent: "center",
              lineHeight: "1",
              minHeight: "44px",
              minWidth: "44px",
              padding: "8px 6px",
              visibility: timerFinished ? "hidden" : "visible",
            }}
            tabIndex={timerFinished ? -1 : undefined}
            onClick={toggleRestTimer}
          >
            {timerRunning ? <Pause size={20} /> : <Play size={20} />}
          </button>

          <button
            className="session-utilities__expanded-action"
            aria-label="Reset rest timer"
            disabled={!timerRunning && !timerPaused && !timerFinished}
            style={{
              alignItems: "center",
              display: "inline-flex",
              justifyContent: "center",
              minHeight: "44px",
              minWidth: "44px",
              padding: "8px 6px",
            }}
            onClick={() => {
              resetRestTimer();
              setExpandedSessionUtility("timer");
            }}
          >
            <RefreshCw size={19} />
          </button>
          </div>

          {(timerRunning || timerPaused || timerFinished) && (
            <div
              style={{
                width: "100%",
              }}
            >
              <div
                aria-label={`Rest timer countdown: ${
                  timerFinished ? `over ${restTimerTimeLabel}` : restTimerTimeLabel
                }`}
                aria-valuemax={restTimerProgressTotal}
                aria-valuemin={0}
                aria-valuenow={timerFinished ? 0 : displayedRestSeconds}
                role="progressbar"
                style={{
                  background: "color-mix(in srgb, currentColor 18%, transparent)",
                  borderRadius: "999px",
                  height: "5px",
                  overflow: "hidden",
                  width: "100%",
                }}
              >
                <span
                  style={{
                    background: "currentColor",
                    borderRadius: "inherit",
                    display: "block",
                    height: "100%",
                    transition:
                      timerPaused || timerFinished ? "none" : "width 1s linear",
                    width: `${
                      timerFinished
                        ? 0
                        : Math.max(
                            0,
                            Math.min(
                              100,
                              (displayedRestSeconds /
                                Math.max(1, restTimerProgressTotal)) *
                                100
                            )
                          )
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
        )}

        {canUseNativeSpotifyPlayback() &&
          expandedSessionUtility === "spotify" && (
          <div
            className="session-utilities__expanded session-utilities__expanded--spotify"
            style={{
              alignItems: "center",
              background: "var(--surface-raised)",
              border: "1px solid var(--border)",
              borderRadius: "10px",
              display: "grid",
              gap: "8px",
              marginTop: "6px",
              padding: "8px 10px",
            }}
          >
            <div
              style={{
                alignItems: "center",
                display: "grid",
                gap: "8px",
                gridTemplateColumns: "44px minmax(0, 1fr) auto",
                minWidth: 0,
              }}
            >
              <button
                className="session-utilities__spotify-artwork-button"
                aria-label="Open Spotify"
                onClick={() => void openSpotifyApp()}
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  display: "inline-flex",
                  justifyContent: "center",
                  minHeight: "44px",
                  minWidth: "44px",
                  padding: "6px",
                }}
                type="button"
              >
                <SpotifyArtwork
                  imageDataURL={spotifyState.playlistImageDataURL}
                />
              </button>
              <div
                style={{
                  display: "grid",
                  gap: 0,
                  lineHeight: 1.15,
                  minWidth: 0,
                }}
              >
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {spotifyState.trackName ||
                  (spotifyState.connected
                    ? "Spotify connected"
                    : spotifyState.error
                    ? "Reconnect Spotify"
                    : spotifyState.authorized
                    ? "Connecting to Spotify…"
                    : "Connect Spotify")}
              </div>
              <div
                style={{
                  color: spotifyState.error
                    ? "var(--danger, #b42318)"
                    : "var(--text-muted)",
                  fontSize: "11px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {spotifyState.error ||
                  spotifyState.artistName ||
                  "Control playback without leaving your workout"}
              </div>
              </div>
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  flexShrink: 0,
                  gap: "2px",
                }}
              >
              <button
                className="session-utilities__expanded-action"
                aria-label="Previous Spotify track"
                disabled={
                  spotifyBusy ||
                  !spotifyState.connected ||
                  !spotifyState.canSkipPrevious
                }
                onClick={() => void handleSpotifySkip("previous")}
                style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }}
                title="Previous"
                type="button"
              >
                <SkipBack size={18} />
              </button>
              <button
                className="session-utilities__expanded-action"
                aria-label={
                  spotifyState.connected
                    ? spotifyState.isPaused
                      ? "Resume Spotify"
                      : "Pause Spotify"
                    : "Connect Spotify"
                }
                disabled={spotifyBusy}
                onClick={() => void handleSpotifyPlayback()}
                style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }}
                title={spotifyState.connected ? "Play or pause" : "Connect Spotify"}
                type="button"
              >
                {spotifyState.connected && spotifyState.isPaused === false ? (
                  <Pause size={18} />
                ) : (
                  <Play size={18} />
                )}
              </button>
              <button
                className="session-utilities__expanded-action"
                aria-label="Next Spotify track"
                disabled={
                  spotifyBusy ||
                  !spotifyState.connected ||
                  !spotifyState.canSkipNext
                }
                onClick={() => void handleSpotifySkip("next")}
                style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }}
                title="Next"
                type="button"
              >
                <SkipForward size={18} />
              </button>
              </div>
            </div>
            <SpotifyTrackProgressDisplay spotifyState={spotifyState} />
          </div>
        )}
        </div>
          )}
        </RestTimerTick>

        <div
          style={{
            display: "grid",
            gap: "8px",
          }}
        >
          <div
            style={{
              alignItems: "center",
              display: "grid",
              gap: "6px",
              gridTemplateColumns: "32px minmax(0, 1fr) 44px",
              justifyItems: "center",
              marginInline: "-8px",
            }}
          >
            <span />
            <button
              aria-label={`Open workout controls: ${session.templateName}`}
              onClick={openSessionActions}
              style={{
                alignItems: "center",
                background: session.workoutTimerPaused
                  ? "var(--text-h)"
                  : "transparent",
                border: session.workoutTimerPaused
                  ? "1px solid var(--text-h)"
                  : "none",
                borderRadius: session.workoutTimerPaused ? "999px" : 0,
                color: session.workoutTimerPaused
                  ? "var(--surface-raised)"
                  : "var(--text-h)",
                display: "inline-flex",
                fontSize: session.workoutTimerPaused
                  ? "clamp(15px, 4.6vw, 18px)"
                  : "20px",
                fontWeight: session.workoutTimerPaused ? 900 : "bold",
                gap: "6px",
                justifyContent: "center",
                lineHeight: 1.15,
                maxWidth: "100%",
                minWidth: 0,
                overflow: "hidden",
                padding: session.workoutTimerPaused ? "5px 10px" : "0 6px",
                textAlign: "center",
                textOverflow: "ellipsis",
                transition:
                  "background 160ms ease, border-color 160ms ease, color 160ms ease",
                whiteSpace: "nowrap",
                width: "100%",
              }}
              title={session.templateName}
            >
              {session.workoutTimerPaused && (
                <Pause aria-hidden="true" size={16} />
              )}
              {session.workoutTimerPaused && (
                <span
                  aria-label="Paused for"
                  style={{
                    flex: "0 0 auto",
                    fontSize: "0.83em",
                    fontVariantNumeric: "tabular-nums",
                    letterSpacing: 0,
                  }}
                >
                  <WorkoutPauseDurationDisplay session={session} />
                </span>
              )}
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
                {session.templateName}
              </span>
            </button>
            <button
              aria-label={`Open workout controls: ${session.templateName}`}
              onClick={openSessionActions}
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
            aria-label={`${completedWorkoutSets} of ${totalWorkoutSets} workout sets complete`}
            style={{
              display: "grid",
              gap: "6px",
            }}
          >
            <div
              style={{
                alignItems: "center",
                color: "var(--text-muted)",
                display: "flex",
                fontSize: "12px",
                fontWeight: 700,
                justifyContent: "space-between",
              }}
            >
              <span>
                {currentExerciseIndex >= 0
                  ? `Exercise ${currentExerciseIndex + 1} of ${session.exercises.length}`
                  : `${session.exercises.length} exercises`}
              </span>
              <span>
                {completedWorkoutSets} of {totalWorkoutSets} sets
              </span>
            </div>
            <div
              aria-valuemax={totalWorkoutSets}
              aria-valuemin={0}
              aria-valuenow={completedWorkoutSets}
              role="progressbar"
              style={{
                background: "var(--surface-muted)",
                border: "1px solid var(--border)",
                borderRadius: "999px",
                height: "8px",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  background: allSetsCompleted ? "#16a34a" : "var(--accent)",
                  borderRadius: "inherit",
                  display: "block",
                  height: "100%",
                  transition: "width 220ms ease",
                  width: `${workoutProgressPercent}%`,
                }}
              />
            </div>
          </div>

          <div
            aria-label="Workout exercises"
            className="session-exercise-strip"
            onContextMenu={(event) => event.preventDefault()}
            ref={exerciseStripRef}
            style={{
              alignItems: "center",
              display: "flex",
              gap: "8px",
              margin: "0 -20px",
              overflowX: "auto",
              padding: "2px 20px 4px",
              userSelect: "none",
              WebkitOverflowScrolling: "touch",
              WebkitTouchCallout: "none",
              WebkitUserSelect: "none",
            }}
          >
            <DndContext
              collisionDetection={closestCenter}
              onDragEnd={handleExerciseThumbnailDragEnd}
              onDragStart={() => window.getSelection?.()?.removeAllRanges()}
              sensors={exerciseDragSensors}
            >
              <SortableContext
                items={session.exercises.map((exercise) => exercise.id)}
                strategy={horizontalListSortingStrategy}
              >
                {groupedExercises.map((group) => (
                  <div
                    key={group.group || group.exercises[0].id}
                    style={{
                      border: group.group
                        ? "2px solid color-mix(in srgb, var(--accent) 12%, var(--surface-raised))"
                        : "none",
                      borderRadius: "8px",
                      alignItems: "center",
                      display: "flex",
                      flex: "0 0 auto",
                      gap: "5px",
                      padding: group.group ? "4px" : 0,
                    }}
                  >
                    {group.exercises.map((exercise) => {
                      const exerciseDetail = getExerciseDetailRecord(exercise);
                      const isCurrent = currentExercise?.id === exercise.id;
                      const isWorkoutCurrent = idsMatch(
                        activeSet?.exerciseId,
                        exercise.id
                      );
                      const isBenchmark = isExerciseBenchmark(exerciseDetail);
                      const isExerciseComplete =
                        exercise.sets.length > 0 &&
                        exercise.sets.every((set) => set.completed);

                      return (
                        <SortableExerciseThumbnail
                          exerciseId={exercise.id}
                          key={exercise.id}
                        >
                          {({ attributes, isDragging, listeners }) => (
                            <button
                              {...attributes}
                              {...listeners}
                              aria-label={`Show ${exercise.name}${
                                isWorkoutCurrent ? ", current workout position" : ""
                              }`}
                              onContextMenu={(event) => event.preventDefault()}
                              onClick={() => activateExerciseFromThumbnail(exercise)}
                              ref={(element) => {
                                if (element) {
                                  exerciseThumbnailRefs.current[exercise.id] = element;
                                } else {
                                  delete exerciseThumbnailRefs.current[exercise.id];
                                }
                              }}
                              style={{
                                alignItems: "center",
                                background: isCurrent
                                  ? "color-mix(in srgb, var(--accent) 12%, var(--surface-raised))"
                                  : "var(--surface-raised)",
                                border: "none",
                                borderRadius: "8px",
                                boxShadow: isCurrent
                                  ? "inset 0 0 0 2px var(--accent)"
                                  : "none",
                                cursor: isDragging ? "grabbing" : "pointer",
                                display: "inline-flex",
                                flex: "0 0 60px",
                                height: "60px",
                                justifyContent: "center",
                                opacity: isDragging ? 0.72 : isCurrent ? 1 : 0.42,
                                padding: "4px",
                                position: "relative",
                                touchAction: "pan-x",
                                userSelect: "none",
                                WebkitTouchCallout: "none",
                                width: "60px",
                              }}
                              title={exercise.name}
                              type="button"
                            >
                              <ExerciseThumbnail
                                active={isCurrent}
                                alt={
                                  exerciseDetail.imageAlt ||
                                  `${exercise.name} demonstration`
                                }
                                imageUrl={exerciseDetail.imageUrl}
                                size={50}
                              />
                              {isBenchmark ? (
                                <span
                                  title="Benchmark exercise"
                                  style={{
                                    alignItems: "center",
                                    background: "var(--surface-raised)",
                                    borderRadius: "999px",
                                    boxShadow: "0 0 0 1px color-mix(in srgb, #ca8a04 35%, transparent)",
                                    display: "inline-flex",
                                    height: "18px",
                                    justifyContent: "center",
                                    left: "1px",
                                    position: "absolute",
                                    top: "1px",
                                    width: "18px",
                                  }}
                                >
                                  <BenchmarkTrophy size={12} />
                                </span>
                              ) : null}
                              {isExerciseComplete ? (
                                <span
                                  aria-hidden="true"
                                  style={{
                                    alignItems: "center",
                                    background: "#16a34a",
                                    borderRadius: "999px",
                                    color: "white",
                                    display: "inline-flex",
                                    fontWeight: 700,
                                    height: "16px",
                                    justifyContent: "center",
                                    right: "2px",
                                    lineHeight: 1,
                                    position: "absolute",
                                    top: "2px",
                                    width: "16px",
                                  }}
                                >
                                  <Check size={11} strokeWidth={3} />
                                </span>
                              ) : null}
                              {isWorkoutCurrent && !isCurrent ? (
                                <span
                                  aria-hidden="true"
                                  style={{
                                    background: "var(--accent)",
                                    borderRadius: "999px",
                                    bottom: "-5px",
                                    height: "3px",
                                    left: "8px",
                                    position: "absolute",
                                    right: "8px",
                                  }}
                                />
                              ) : null}
                            </button>
                          )}
                        </SortableExerciseThumbnail>
                      );
                    })}
                  </div>
                ))}
              </SortableContext>
            </DndContext>
            <button
              aria-label={showAddExercise ? "Cancel adding exercise" : "Add exercise"}
              disabled={session.workoutTimerPaused}
              onClick={() => {
                setShowAddExercise((isOpen) => !isOpen);
                setReplacingExerciseId(null);
                setSearch("");
              }}
              ref={addExerciseButtonRef}
              title={showAddExercise ? "Cancel" : "Add exercise"}
              type="button"
              style={{
                alignItems: "center",
                background: showAddExercise
                  ? "color-mix(in srgb, var(--accent) 12%, var(--surface-raised))"
                  : "var(--surface-raised)",
                border: "none",
                borderRadius: "8px",
                boxShadow: showAddExercise
                  ? "inset 0 0 0 2px var(--accent)"
                  : "inset 0 0 0 1px var(--border)",
                color: "var(--accent)",
                display: "inline-flex",
                flex: "0 0 52px",
                height: "52px",
                justifyContent: "center",
                padding: 0,
                width: "52px",
              }}
            >
              {showAddExercise ? <X size={30} /> : <Plus size={32} />}
            </button>
          </div>

          {isPreviewingExercise && (
            <button
              aria-label={`Return to current set: ${
                activeWorkoutPosition.exercise.name
              }, set ${activeWorkoutSetIndex + 1}`}
              onClick={returnToCurrentSet}
              style={{
                alignItems: "center",
                background:
                  "color-mix(in srgb, var(--accent) 10%, var(--surface-raised))",
                border: "1px solid var(--accent-border)",
                borderRadius: "8px",
                color: "var(--text)",
                display: "grid",
                fontSize: "12px",
                gap: "2px",
                gridTemplateColumns: "auto minmax(0, 1fr)",
                minHeight: "36px",
                padding: "5px 10px",
                textAlign: "left",
                width: "100%",
              }}
              type="button"
            >
              <CornerUpLeft aria-hidden="true" size={16} />
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                <strong>Return to current set</strong>
                {` · ${activeWorkoutPosition.exercise.name} · Set ${
                  activeWorkoutSetIndex + 1
                }`}
              </span>
            </button>
          )}
        </div>
      </div>

      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "20px",
          minHeight: 0,
        }}
      >
        {restComplete && (
          <div
            style={{
              alignItems: "center",
              background: "rgba(34, 197, 94, .72)",
              color: "white",
              display: "flex",
              fontSize: "28px",
              fontWeight: "bold",
              inset: 0,
              justifyContent: "center",
              letterSpacing: "0.04em",
              pointerEvents: "none",
              position: "fixed",
              textAlign: "center",
              textShadow: "0 2px 12px rgba(0,0,0,.35)",
              zIndex: 20000,
            }}
          >
            REST COMPLETE
          </div>
        )}

        {(pauseWarningFlash || inactivityWarningFlash) && (
          <div
            aria-hidden="true"
            style={{
              background: "rgba(245, 158, 11, .64)",
              inset: 0,
              pointerEvents: "none",
              position: "fixed",
              zIndex: 20000,
            }}
          />
        )}

        {pauseReminderOpen && session.workoutTimerPaused && (
          <div
            aria-label="Workout pause reminder"
            aria-modal="true"
            role="alertdialog"
            style={{
              alignItems: "center",
              background: "rgba(0, 0, 0, .48)",
              display: "flex",
              inset: 0,
              justifyContent: "center",
              padding: "20px",
              position: "fixed",
              zIndex: 20001,
            }}
          >
            <div
              style={{
                background: "var(--surface-raised)",
                border: "2px solid #d6a100",
                borderRadius: "18px",
                boxShadow: "0 18px 50px rgba(0, 0, 0, .3)",
                display: "grid",
                gap: "16px",
                maxWidth: "360px",
                padding: "22px",
                textAlign: "center",
                width: "100%",
              }}
            >
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  justifyContent: "center",
                  position: "relative",
                }}
              >
                <img
                  alt="Workout app"
                  src={NATIVE_APP_ICON}
                  style={{
                    borderRadius: "14px",
                    height: "64px",
                    width: "64px",
                  }}
                />
                <span
                  aria-hidden="true"
                  style={{
                    alignItems: "center",
                    background: "#f59e0b",
                    border: "3px solid var(--surface-raised)",
                    borderRadius: "999px",
                    bottom: "-6px",
                    color: "#111",
                    display: "inline-flex",
                    height: "28px",
                    justifyContent: "center",
                    marginLeft: "42px",
                    position: "absolute",
                    width: "28px",
                  }}
                >
                  <AlertTriangle size={16} />
                </span>
              </div>

              <div>
                <h2 style={{ fontSize: "21px", margin: "0 0 8px" }}>
                  Workout paused for{" "}
                  {formatWorkoutPauseDuration(WORKOUT_PAUSE_REMINDER_SECONDS)}
                </h2>
                <p
                  style={{
                    color: "var(--text-muted)",
                    fontSize: "15px",
                    lineHeight: 1.4,
                    margin: 0,
                  }}
                >
                  Are you still working out?
                </p>
              </div>

              <div style={{ display: "grid", gap: "8px" }}>
                <button
                  autoFocus
                  onClick={() => {
                    setPauseReminderOpen(false);
                    toggleWorkoutTimerPaused();
                  }}
                  style={{
                    alignItems: "center",
                    display: "inline-flex",
                    fontSize: "15px",
                    fontWeight: 800,
                    gap: "8px",
                    justifyContent: "center",
                    minHeight: "46px",
                  }}
                  type="button"
                >
                  <Play size={17} />
                  Resume Workout
                </button>
                <button
                  onClick={() => {
                    const nextReminderStartedAtIso = new Date().toISOString();
                    pauseReminderHandledKeyRef.current = null;
                    setPauseReminderOpen(false);
                    updateSession((currentSession) => ({
                      ...currentSession,
                      workoutPauseReminderStartedAtIso:
                        nextReminderStartedAtIso,
                    }));
                  }}
                  style={{ minHeight: "42px" }}
                  type="button"
                >
                  Keep Paused
                </button>
              </div>
            </div>
          </div>
        )}

        {inactivityReminderOpen && !session.workoutTimerPaused && (
          <div
            aria-label="Workout inactivity reminder"
            aria-modal="true"
            role="alertdialog"
            style={{
              alignItems: "center",
              background: "rgba(0, 0, 0, .48)",
              display: "flex",
              inset: 0,
              justifyContent: "center",
              padding: "20px",
              position: "fixed",
              zIndex: 20001,
            }}
          >
            <div
              style={{
                background: "var(--surface-raised)",
                border: "2px solid #d6a100",
                borderRadius: "18px",
                boxShadow: "0 18px 50px rgba(0, 0, 0, .3)",
                display: "grid",
                gap: "16px",
                maxWidth: "360px",
                padding: "22px",
                textAlign: "center",
                width: "100%",
              }}
            >
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  justifyContent: "center",
                  position: "relative",
                }}
              >
                <img
                  alt="Workout app"
                  src={NATIVE_APP_ICON}
                  style={{
                    borderRadius: "14px",
                    height: "64px",
                    width: "64px",
                  }}
                />
                <span
                  aria-hidden="true"
                  style={{
                    alignItems: "center",
                    background: "#f59e0b",
                    border: "3px solid var(--surface-raised)",
                    borderRadius: "999px",
                    bottom: "-6px",
                    color: "#111",
                    display: "inline-flex",
                    height: "28px",
                    justifyContent: "center",
                    marginLeft: "42px",
                    position: "absolute",
                    width: "28px",
                  }}
                >
                  <AlertTriangle size={16} />
                </span>
              </div>

              <div>
                <h2 style={{ fontSize: "21px", margin: "0 0 8px" }}>
                  No sets completed in{" "}
                  {formatWorkoutPauseDuration(
                    WORKOUT_INACTIVITY_REMINDER_SECONDS
                  )}
                </h2>
                <p
                  style={{
                    color: "var(--text-muted)",
                    fontSize: "15px",
                    lineHeight: 1.4,
                    margin: 0,
                  }}
                >
                  Are you still working out?
                </p>
              </div>

              <div style={{ display: "grid", gap: "8px" }}>
                <button
                  autoFocus
                  onClick={() => {
                    const nextReminderStartedAtIso = new Date().toISOString();
                    inactivityReminderHandledKeyRef.current = null;
                    setInactivityReminderOpen(false);
                    updateSession((currentSession) => ({
                      ...currentSession,
                      workoutInactivityReminderStartedAtIso:
                        nextReminderStartedAtIso,
                    }));
                  }}
                  style={{
                    alignItems: "center",
                    display: "inline-flex",
                    fontSize: "15px",
                    fontWeight: 800,
                    gap: "8px",
                    justifyContent: "center",
                    minHeight: "46px",
                  }}
                  type="button"
                >
                  <Dumbbell size={17} />
                  Keep Working Out
                </button>
                <button
                  onClick={() => {
                    setInactivityReminderOpen(false);
                    toggleWorkoutTimerPaused();
                  }}
                  style={{
                    alignItems: "center",
                    display: "inline-flex",
                    gap: "7px",
                    justifyContent: "center",
                    minHeight: "42px",
                  }}
                  type="button"
                >
                  <Pause size={16} />
                  Pause Workout
                </button>
              </div>
            </div>
          </div>
        )}

        {editingSessionName && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit workout name"
            style={{
              alignItems: "center",
              background: "rgba(0,0,0,.42)",
              display: "flex",
              inset: 0,
              justifyContent: "center",
              padding: "18px",
              position: "fixed",
              zIndex: 1000,
            }}
          >
            <div
              style={{
                background: "var(--surface-raised)",
                borderRadius: "12px",
                boxShadow: "0 10px 28px rgba(0,0,0,.25)",
                boxSizing: "border-box",
                maxWidth: "360px",
                padding: "16px",
                width: "100%",
              }}
            >
              <h2
                style={{
                  fontSize: "20px",
                  marginBottom: "12px",
                }}
              >
                Workout name
              </h2>
              <input
                autoFocus
                value={sessionNameDraft}
                onChange={(event) => setSessionNameDraft(event.target.value)}
                style={{
                  boxSizing: "border-box",
                  font: "inherit",
                  marginBottom: "12px",
                  minHeight: "42px",
                  padding: "7px 10px",
                  width: "100%",
                }}
              />
              <div
                style={{
                  display: "flex",
                  gap: "8px",
                  justifyContent: "space-between",
                }}
              >
                <button onClick={() => setEditingSessionName(false)}>
                  Cancel
                </button>
                <button
                  disabled={!sessionNameDraft.trim()}
                  onClick={saveSessionName}
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        )}

        <div
          style={{
            marginTop: "8px",
            overflow: "hidden",
          }}
        >
          <div
            className={
              shouldAnimateExercisePanel ? "session-current-exercise-panel" : ""
            }
            data-direction={exercisePanelTransition.direction}
            key={`${currentExercise?.id || "none"}-${
              exercisePanelTransition.sequence
            }`}
          >
            {visibleExerciseGroups.map((group) => (
              <div
                key={group.group || group.exercises[0].id}
                style={{
                  background: group.group
                    ? "var(--surface-muted)"
                    : "transparent",

                  borderTop: group.group ? "3px solid #777" : "none",

                  borderBottom: group.group ? "3px solid #777" : "none",

                  padding: "12px",

                  paddingTop: group.group ? "8px" : "12px",

                  marginBottom: "8px",

                  borderRadius: "8px",
                }}
              >
                {group.exercises.map((exercise) => {
                  const exerciseNote = getExerciseNote(exercise);
                  const exerciseNoteText = exerciseNote.trim();
                  const editingNote = !!expandedNotes[exercise.id];
                  const prescriptionDisplay =
                    getExercisePrescriptionDisplay(exercise);

                  return (
                    <div
                    key={exercise.id}
                    style={{
                      marginBottom: "20px",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ minWidth: 0 }}>
                        <button
                          type="button"
                          onClick={() =>
                            setDetailExercise(
                              getExerciseDetailRecord(exercise)
                            )
                          }
                          style={{
                            background: "transparent",
                            border: 0,
                            color: "var(--accent)",
                            cursor: "pointer",
                            display: "block",
                            font: "inherit",
                            fontSize: "1.1rem",
                            fontWeight: 800,
                            lineHeight: 1.2,
                            maxWidth: "100%",
                            overflow: "hidden",
                            padding: 0,
                            textAlign: "left",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            width: "100%",
                          }}
                        >
                          {exercise.name}
                        </button>
                      </strong>
                    </div>

                    {exercise.equipment?.[0] ? (
                      <div
                        style={{
                          color: "var(--accent)",
                          fontSize: "0.8rem",
                          fontWeight: 400,
                          lineHeight: 1.3,
                          marginTop: "3px",
                          overflow: "hidden",
                          textAlign: "left",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {exercise.equipment.join(", ")}
                      </div>
                    ) : null}

                    {editingNote ? (
                      <ExerciseNoteEditor
                        disabled={session.workoutTimerPaused}
                        initialNote={exerciseNote}
                        onCancel={() => cancelExerciseNoteEdit(exercise)}
                        onSave={(note) => acceptExerciseNoteEdit(exercise, note)}
                      />
                    ) : exerciseNoteText ? (
                      <button
                        disabled={session.workoutTimerPaused}
                        type="button"
                        onClick={() => openExerciseNoteEditor(exercise)}
                        style={{
                          background: "transparent",
                          border: 0,
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: "0.85rem",
                          lineHeight: 1.35,
                          marginTop: "8px",
                          overflowWrap: "anywhere",
                          padding: 0,
                          textAlign: "left",
                          whiteSpace: "pre-wrap",
                          width: "100%",
                          wordBreak: "break-word",
                        }}
                      >
                        <ExerciseNoteText note={exerciseNoteText} />
                      </button>
                    ) : null}

                    <div
                      style={{
                        alignItems: "center",
                        display: "flex",
                        gap: "8px",
                        justifyContent: "space-between",
                        marginTop: "8px",
                      }}
                    >
                      <div
                        aria-label="Prescribed reps, RIR, and rest time"
                        title="Prescribed reps, RIR, and rest time"
                        style={{
                          alignItems: "center",
                          border: "1px solid var(--border)",
                          borderRadius: "6px",
                          color: "var(--text)",
                          display: "inline-flex",
                          fontSize: "13px",
                          fontWeight: 700,
                          justifyContent: "flex-start",
                          minHeight: "24px",
                          padding: "2px 8px",
                          textAlign: "left",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {prescriptionDisplay.reps} reps ·{" "}
                        {prescriptionDisplay.rir} RIR ·{" "}
                        {prescriptionDisplay.restSeconds == null
                          ? "—"
                          : formatWorkoutDuration(
                              prescriptionDisplay.restSeconds
                            )}{" "}
                        rest
                      </div>

                      <div
                        style={{
                          display: "flex",
                          flexShrink: 0,
                          gap: "4px",
                          justifyContent: "flex-end",
                        }}
                      >
                        <IconButton
                          disabled={session.workoutTimerPaused}
                          label="Exercise notes"
                          size={34}
                          onClick={() => openExerciseNoteEditor(exercise)}
                        >
                          <NotebookPen size={17} />
                        </IconButton>
                        <IconButton
                          label="Replace exercise"
                          size={34}
                          onClick={() => {
                            const nextReplacingExerciseId =
                              replacingExerciseId === exercise.id
                                ? null
                                : exercise.id;

                            setShowAddExercise(false);
                            setReplacingExerciseId(nextReplacingExerciseId);

                            if (!nextReplacingExerciseId) {
                              setSelectedMuscle("");
                              setSearch("");
                              return;
                            }

                            const originalExercise =
                              getExerciseDetailRecord(exercise);

                            setSelectedMuscle(
                              originalExercise?.muscles?.[0] || ""
                            );
                            setSearch("");
                          }}
                        >
                          <RefreshCw size={17} />
                        </IconButton>
                        <IconButton
                          label="Delete exercise"
                          size={34}
                          tone="danger"
                          onClick={() => {
                            void triggerNativeWarningHaptic();
                            setPendingDeleteExercise(exercise);
                          }}
                        >
                          <Trash2 size={17} />
                        </IconButton>
                      </div>
                    </div>

                    <div style={{ marginTop: "8px", textAlign: "left" }}>
                      <button
                        type="button"
                        onClick={() => setWarmupExerciseId(exercise.id)}
                        style={{
                          alignItems: "center",
                          display: "inline-flex",
                          gap: "6px",
                          minHeight: "24px",
                          padding: "2px 8px",
                        }}
                      >
                        <Flame size={15} /> Warmup sets
                      </button>
                    </div>

                    {
                      <>
                        <div
                          style={{
                            width: "120px",
                            height: "1px",
                            background: "var(--border)",
                            margin: "6px auto",
                          }}
                        />

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            fontSize: "14px",
                            fontWeight: "bold",
                            color: "var(--text-muted)",
                            marginBottom: "6px",
                            marginLeft: "8px",
                            gap: "3px",
                          }}
                        >
                          <span
                            aria-hidden="true"
                            className="session-set-number"
                          />
                          <span
                            style={{
                              width: "24px",
                              whiteSpace: "nowrap",
                              fontSize: "14px",
                              alignItems: "center",
                              display: "inline-flex",
                              justifyContent: "center",
                            }}
                            title="Target"
                          >
                            <Target aria-label="Target" size={15} />
                          </span>

                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              flex: "1 1 auto",
                              justifyContent: "space-between",
                              minWidth: 0,
                            }}
                          >
                            <button
                              aria-label="Open plate loading calculator"
                              onClick={() => {
                                const targetSet =
                                  exercise.sets.find(
                                    (set) => activeSet?.setId === set.id
                                  ) ||
                                  exercise.sets.find((set) => !set.completed) ||
                                  exercise.sets[0];

                                openPlateLoadingCalculator(exercise, targetSet);
                              }}
                              title="Actual weight"
                              style={{
                                background: "transparent",
                                border: "none",
                                color: "inherit",
                                width: "46px",
                                whiteSpace: "nowrap",
                                fontSize: "14px",
                                alignItems: "center",
                                cursor: "pointer",
                                display: "inline-flex",
                                font: "inherit",
                                justifyContent: "center",
                                padding: 0,
                              }}
                              type="button"
                            >
                              <Weight size={15} aria-label="Actual weight" />
                            </button>

                            <span aria-hidden="true" style={{ width: "12px" }} />

                            <button
                            aria-label="Edit prescribed reps"
                            disabled={session.workoutTimerPaused}
                            onClick={() => {
                              const targetSet =
                                exercise.sets.find((set) => !set.completed) ||
                                exercise.sets[0];

                              setRepsPickerData({
                                exerciseId: exercise.id,
                                field: "prescribedReps",
                                value: Number(getSetPrescribedReps(targetSet) || 0),
                              });
                              setShowRepsPicker(true);
                            }}
                            title="Prescribed reps"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "inherit",
                              width: "28px",
                              whiteSpace: "nowrap",
                              fontSize: "14px",
                              alignItems: "center",
                              cursor: "pointer",
                              display: "inline-flex",
                              font: "inherit",
                              justifyContent: "center",
                              padding: 0,
                            }}
                            type="button"
                          >
                            <Hash size={15} aria-label="Target reps" />
                            </button>

                            <span aria-hidden="true" style={{ width: "12px" }} />

                            <button
                            aria-label="Edit prescribed RIR"
                            disabled={session.workoutTimerPaused}
                            onClick={() => {
                              const targetSet =
                                exercise.sets.find((set) => !set.completed) ||
                                exercise.sets[0];

                              setRirPickerData({
                                exerciseId: exercise.id,
                                field: "prescribedRir",
                                value: Number(getSetPrescribedRir(targetSet) || 0),
                              });
                              setShowRirPicker(true);
                            }}
                            title="Prescribed RIR"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "inherit",
                              width: "30px",
                              whiteSpace: "nowrap",
                              fontSize: "14px",
                              alignItems: "center",
                              cursor: "pointer",
                              display: "inline-flex",
                              font: "inherit",
                              justifyContent: "center",
                              padding: 0,
                            }}
                            type="button"
                          >
                            <BatteryMedium size={15} aria-label="Target RIR" />
                            </button>

                            <span
                              title="e1RM"
                              style={{
                                width: "48px",
                              whiteSpace: "nowrap",
                              fontSize: "14px",
                              alignItems: "center",
                              display: "inline-flex",
                              justifyContent: "center",
                            }}
                            >
                              <Dumbbell size={15} aria-label="e1RM" />
                            </span>
                          </span>

                          <span
                            title="Completed"
                            style={{
                              marginLeft: 0,
                              width: "30px",
                              justifyContent: "center",
                              whiteSpace: "nowrap",
                              fontSize: "14px",
                              alignItems: "center",
                              display: "inline-flex",
                            }}
                          >
                            <CheckCircle2 size={15} aria-label="Completed" />
                          </span>
                          <span aria-hidden="true" style={{ width: "33px" }} />
                        </div>

                        {exercise.sets.map((set, setIndex) => {
                          const isActive =
                            activeSet?.exerciseId === exercise.id &&
                            activeSet?.setId === set.id;

                          const isCompleted = !!set.completed;
                          const isFirstIncompleteSet =
                            !isCompleted &&
                            !exercise.sets
                              .slice(0, setIndex)
                              .some((previousSet) => !previousSet.completed);
                          const emphasizeActualValues =
                            isActive ||
                            (isPreviewingExercise && isFirstIncompleteSet);
                          const dropSetActualReps = parseSessionNumber(
                            set.actualReps
                          );
                          const hasValidDropSetActualReps =
                            !set.isDropSet ||
                            (Number.isInteger(dropSetActualReps) &&
                              dropSetActualReps > 0);
                          const targetMatchStatus = set.isDropSet
                            ? isBlankValue(set.actualWeight)
                              ? "match"
                              : valuesMatch(set.actualWeight, set.targetWeight)
                                ? "suggested"
                                : "off-target"
                            : getActualTargetMatchStatus(
                                exercise,
                                set,
                                setIndex
                              );
                          const targetStatusStyle =
                            targetMatchStatus === "suggested"
                              ? {
                                  iconColor:
                                    "color-mix(in srgb, #16a34a 72%, var(--text-muted))",
                                  label: set.isDropSet
                                    ? "Actual weight matches the suggested drop set weight"
                                    : "Actual values match the first suggested target",
                                }
                              : targetMatchStatus === "alternative"
                              ? {
                                  iconColor:
                                    "color-mix(in srgb, #ca8a04 72%, var(--text-muted))",
                                  label:
                                    "Actual values match an alternate target",
                                }
                              : targetMatchStatus === "off-target"
                              ? {
                                  iconColor:
                                    "color-mix(in srgb, #ef4444 72%, var(--text-muted))",
                                  label: set.isDropSet
                                    ? "Actual weight differs from the suggested drop set weight"
                                    : "Actual values do not match target options",
                                }
                              : {
                                  iconColor: set.isDropSet
                                    ? "var(--accent)"
                                    : "var(--text-muted)",
                                  label: set.isDropSet
                                    ? "Apply suggested drop set weight"
                                    : "View suggested target",
                                };
                          const canActivate = canActivateSet(
                            exercise.id,
                            set.id
                          );
                          const canUncomplete = canUncompleteSet(
                            exercise.id,
                            set.id
                          );

                          const valueColor = isActive
                            ? "var(--accent)"
                            : isPreviewingExercise && isFirstIncompleteSet
                            ? "var(--text)"
                            : isCompleted
                            ? "#444"
                            : "#aaa";
                          const actualWeightDisplay = isBlankValue(
                            set.actualWeight
                          )
                            ? "—"
                            : weightUnit === "kg"
                            ? lbsToKg(set.actualWeight)
                            : set.actualWeight;
                          const actualRepsDisplay = isBlankValue(set.actualReps)
                            ? set.isDropSet
                              ? "A"
                              : "—"
                            : set.actualReps === "AMRAP"
                              ? "A"
                              : set.actualReps;
                          const actualRirDisplay = isBlankValue(set.actualRir)
                            ? "—"
                            : set.actualRir;
                          const dropSetIndex = set.isDropSet
                            ? exercise.sets
                                .slice(0, setIndex + 1)
                                .filter((item) => item.isDropSet).length
                            : null;
                          const actualE1RM = set.isDropSet || isBlankValue(set.actualReps)
                            ? null
                            : calculateSessionE1RM(
                                exercise,
                                set.actualWeight,
                                set.actualReps,
                                set.actualRir
                              );
                          const targetPreviewOpen = Boolean(
                            !set.isDropSet &&
                              targetSuggestionPreview?.exerciseId === exercise.id &&
                              targetSuggestionPreview?.setId === set.id
                          );
                          const targetPrescription = set.isDropSet
                            ? null
                            : getSuggestedTargetPrescription(
                                exercise,
                                set,
                                setIndex
                              );
                          const suggestedTarget = {
                            e1rm: calculateSessionE1RM(
                              exercise,
                              "",
                              "",
                              "",
                              targetPrescription?.weight ?? set.targetWeight,
                              targetPrescription?.reps ?? getSetTargetReps(set),
                              targetPrescription?.rir ?? getSetTargetRir(set)
                            ),
                            reps: set.isDropSet
                              ? "AMRAP"
                              : targetPrescription?.reps ?? getSetTargetReps(set),
                            rir: set.isDropSet
                              ? ""
                              : targetPrescription?.rir ?? getSetTargetRir(set),
                            weight: targetPrescription?.weight ?? set.targetWeight,
                          };
                          const previousSameSetE1RM = getPreviousSameSetE1RM(
                            exercise,
                            setIndex
                          );

                          return (
                            <div
                              aria-current={isActive ? "step" : undefined}
                              aria-label={`Set ${setIndex + 1}${
                                isActive ? ", current set" : ""
                              }${isCompleted ? ", completed" : ""}`}
                              key={set.id}
                              role="group"
                              ref={(el) => {
                                if (el) {
                                  setRowRefs.current[set.id] = el;
                                }
                              }}
                              onClick={() => {
                                if (!session.workoutTimerPaused && canActivate) {
                                  lockSupersetOrderForSet(exercise.id, set.id);
                                  setActiveWorkoutFocus({
                                    exerciseId: exercise.id,

                                    setId: set.id,
                                  });
                                }
                              }}
                              style={{
                                borderRadius: "8px",
                                padding: isActive ? "6px 4px" : "3px 4px",
                                marginBottom: "3px",
                                display: "flex",
                                alignItems: "center",
                                flexWrap: targetPreviewOpen ? "wrap" : "nowrap",
                                width: "calc(100% + 12px)",
                                marginRight: "-12px",
                                boxSizing: "border-box",
                                gap: "3px",

                                borderLeft: `4px solid ${
                                  isActive ? "var(--accent)" : "transparent"
                                }`,

                                boxShadow: isActive
                                  ? "inset 0 0 0 2px color-mix(in srgb, var(--accent) 75%, transparent)"
                                  : "none",

                                background: isActive
                                  ? "color-mix(in srgb, var(--accent) 22%, var(--surface))"
                                  : set.isDropSet
                                    ? "color-mix(in srgb, var(--accent) 5%, var(--surface))"
                                    : "transparent",

                                fontWeight: isActive ? "bold" : "normal",
                              }}
                            >
                              <span
                                aria-hidden="true"
                                className="session-set-number"
                              >
                                {setIndex + 1}
                              </span>
                              <button
                                aria-expanded={targetPreviewOpen}
                                aria-label={
                                  set.isDropSet
                                    ? `${targetStatusStyle.label} for drop set ${dropSetIndex}`
                                    : `${targetStatusStyle.label}. Show suggested target for set ${
                                        setIndex + 1
                                      }`
                                }
                                type="button"
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    if (set.isDropSet) {
                                      applyDropSetTargetWeight(
                                        exercise.id,
                                        set.id
                                      );
                                    } else {
                                      toggleTargetSuggestionPreview(
                                        exercise.id,
                                        set.id
                                      );
                                    }
                                  }

                                  if (event.key === " ") {
                                    event.preventDefault();
                                    if (!set.isDropSet) {
                                      openTargetAlternatives(
                                        exercise,
                                        set,
                                        setIndex
                                      );
                                    }
                                  }
                                }}
                                onPointerCancel={() => {
                                  if (!set.isDropSet) {
                                    cancelTargetPressTimer();
                                  }
                                }}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  targetLongPressRef.current = false;
                                  cancelTargetPressTimer();

                                  if (!set.isDropSet) {
                                    targetPressTimerRef.current = setTimeout(
                                      () => {
                                        targetLongPressRef.current = true;
                                        openTargetAlternatives(
                                          exercise,
                                          set,
                                          setIndex
                                        );
                                      },
                                      520
                                    );
                                  }
                                }}
                                onPointerLeave={() => {
                                  if (!set.isDropSet) {
                                    cancelTargetPressTimer();
                                  }
                                }}
                                onPointerUp={(event) => {
                                  event.stopPropagation();
                                  cancelTargetPressTimer();

                                  if (targetLongPressRef.current) {
                                    targetLongPressRef.current = false;
                                    return;
                                  }

                                  if (set.isDropSet) {
                                    applyDropSetTargetWeight(
                                      exercise.id,
                                      set.id
                                    );
                                    setTargetSuggestionPreview(null);
                                  } else {
                                    toggleTargetSuggestionPreview(
                                      exercise.id,
                                      set.id
                                    );
                                  }
                                }}
                                title={
                                  set.isDropSet
                                    ? "Apply suggested drop set weight"
                                    : "Show suggested target; hold for all target options"
                                }
                                style={{
                                  alignItems: "center",
                                  background: targetPreviewOpen
                                    ? "color-mix(in srgb, var(--accent) 14%, var(--surface-raised))"
                                    : "transparent",
                                  border: targetPreviewOpen
                                    ? "1px solid var(--accent-border)"
                                    : "1px solid transparent",
                                  borderRadius: "999px",
                                  color: targetStatusStyle.iconColor,
                                  cursor: "pointer",
                                  boxSizing: "border-box",
                                  display: "inline-flex",
                                  flex: "0 0 24px",
                                  font: "inherit",
                                  height: "30px",
                                  justifyContent: "center",
                                  opacity: isActive ? 1 : 0.52,
                                  padding: 0,
                                  position: "relative",
                                  width: "24px",
                                  touchAction: "manipulation",
                                  userSelect: "none",
                                  WebkitUserSelect: "none",
                                }}
                              >
                                <Target size={18} strokeWidth={2.5} />
                                {set.isDropSet && (
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      alignItems: "center",
                                      background: "var(--accent)",
                                      borderRadius: "999px",
                                      color: "white",
                                      display: "inline-flex",
                                      fontSize: "8px",
                                      fontWeight: 800,
                                      height: "14px",
                                      justifyContent: "center",
                                      position: "absolute",
                                      right: "-2px",
                                      top: "-3px",
                                      width: "14px",
                                    }}
                                  >
                                    D{dropSetIndex}
                                  </span>
                                )}
                              </button>

                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  flex: "1 1 auto",
                                  justifyContent: "space-between",
                                  minWidth: 0,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <button
                                  disabled={session.workoutTimerPaused}
                                  type="button"
                                  onClick={() => {
                                    const calculationExercise =
                                      getExerciseForCalculation(exercise);

                                    setWeightPickerData({
                                      exerciseId: exercise.id,
                                      increment: getExerciseWeightIncrement(
                                        calculationExercise,
                                        undefined,
                                        set.actualWeight
                                      ),
                                      setId: set.id,
                                      value: set.actualWeight,
                                    });

                                    setShowWeightPicker(true);
                                  }}
                                  style={{
                                    width: "46px",
                                    marginLeft: 0,
                                    fontSize: isActive ? "14px" : "12px",
                                    border: isCompleted
                                      ? "1px solid var(--surface-raised)"
                                      : "1px solid var(--border)",
                                    background: "var(--surface-raised)",
                                    height: "28px",
                                    textAlign: "center",
                                    boxSizing: "border-box",
                                    color: valueColor,
                                    fontWeight: emphasizeActualValues
                                      ? "bold"
                                      : "normal",
                                    overflow: "hidden",
                                    padding: 0,
                                  }}
                                >
                                  <ShrinkToFitText
                                    maxFontSize={isActive ? 14 : 12}
                                    minFontSize={8}
                                    style={{
                                      fontVariantNumeric: "tabular-nums",
                                      letterSpacing: "-0.2px",
                                    }}
                                  >
                                    {actualWeightDisplay}
                                  </ShrinkToFitText>
                                </button>

                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "12px",
                                    textAlign: "center",
                                    fontSize: isActive ? "14px" : "12px",
                                  }}
                                >
                                  ×
                                </span>

                                <button
                                  disabled={session.workoutTimerPaused}
                                  type="button"
                                  onClick={() => {
                                    setRepsPickerData({
                                      exerciseId: exercise.id,

                                      setId: set.id,

                                      value: Number(set.actualReps || 0),
                                    });

                                    setShowRepsPicker(true);
                                  }}
                                  style={{
                                    width: "28px",
                                    marginLeft: "0px",
                                    fontSize: isActive ? "14px" : "12px",
                                    border: isCompleted
                                      ? "1px solid var(--surface-raised)"
                                      : "1px solid var(--border)",
                                    background: "var(--surface-raised)",
                                    height: "28px",
                                    boxSizing: "border-box",
                                    color: valueColor,
                                    fontWeight: emphasizeActualValues
                                      ? "bold"
                                      : "normal",
                                    overflow: "hidden",
                                    padding: 0,
                                  }}
                                >
                                  <ShrinkToFitText
                                    maxFontSize={isActive ? 14 : 12}
                                    minFontSize={10}
                                    style={{ fontVariantNumeric: "tabular-nums" }}
                                  >
                                    {actualRepsDisplay}
                                  </ShrinkToFitText>
                                </button>

                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "12px",
                                    textAlign: "center",
                                    fontSize: isActive ? "14px" : "12px",
                                  }}
                                >
                                  @
                                </span>

                                <button
                                  disabled={session.workoutTimerPaused}
                                  type="button"
                                  onClick={() => {
                                    setRirPickerData({
                                      exerciseId: exercise.id,

                                      setId: set.id,

                                      value: Number(set.actualRir || 0),
                                    });

                                    setShowRirPicker(true);
                                  }}
                                  style={{
                                    width: "30px",
                                    height: "28px",
                                    marginLeft: "0px",
                                    fontSize: isActive ? "14px" : "12px",
                                    border: isCompleted
                                      ? "1px solid var(--surface-raised)"
                                      : "1px solid var(--border)",
                                    background: "var(--surface-raised)",
                                    boxSizing: "border-box",
                                    color: valueColor,
                                    fontWeight: emphasizeActualValues
                                      ? "bold"
                                      : "normal",
                                    overflow: "hidden",
                                    padding: 0,
                                  }}
                                >
                                  <ShrinkToFitText
                                    maxFontSize={isActive ? 14 : 12}
                                    minFontSize={10}
                                    style={{ fontVariantNumeric: "tabular-nums" }}
                                  >
                                    {actualRirDisplay}
                                  </ShrinkToFitText>
                                </button>

                                <span
                                  style={{
                                  display: "inline-block",
                                  width: "48px",
                                  textAlign: "center",
                                  fontSize: isActive ? "14px" : "13px",
                                  color: "var(--text-muted)",
                                }}
                                >
                                  <ShrinkToFitText
                                    maxFontSize={isActive ? 14 : 13}
                                    minFontSize={10}
                                    style={{ fontVariantNumeric: "tabular-nums" }}
                                  >
                                    {set.isDropSet
                                      ? ""
                                      : formatSessionE1RMDisplay(actualE1RM)}
                                  </ShrinkToFitText>
                                </span>
                              </span>

                              <IconButton
                                label={
                                  set.completed
                                    ? "Set completed"
                                    : !hasValidDropSetActualReps
                                      ? "Enter actual reps before completing drop set"
                                    : "Complete set"
                                }
                                size={30}
                                style={{
                                  background: set.completed
                                    ? "var(--success-bg)"
                                    : "var(--surface-raised)",
                                  marginLeft: 0,
                                }}
                                tone={set.completed ? "success" : "neutral"}
                                disabled={
                                  session.workoutTimerPaused ||
                                  (!set.completed &&
                                    !hasValidDropSetActualReps) ||
                                  (set.completed ? !canUncomplete : !canActivate)
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  lockSupersetOrderForSet(exercise.id, set.id);
                                  markSetComplete(
                                    exercise.id,
                                    set.id,
                                    Date.now()
                                  );
                                }}
                              >
                                {set.completed ? (
                                  <CheckCircle2 size={16} />
                                ) : (
                                  <Circle size={16} />
                                )}
                              </IconButton>

                              <IconButton
                                disabled={session.workoutTimerPaused}
                                label="Delete set"
                                size={30}
                                style={{ marginLeft: "3px" }}
                                tone="danger"
                                onClick={(e) => {
                                  e.stopPropagation();

                                  void triggerNativeWarningHaptic();
                                  setPendingDeleteSet({
                                    exerciseId: exercise.id,
                                    setId: set.id,
                                  });
                                }}
                              >
                                <Trash2 size={15} />
                              </IconButton>

                              {targetPreviewOpen && (
                                <div
                                  aria-label={`Suggested target for set ${
                                    setIndex + 1
                                  }`}
                                  onClick={(event) => event.stopPropagation()}
                                  style={{
                                    alignItems: "center",
                                    background: "var(--surface-raised)",
                                    border: "1px solid var(--accent-border)",
                                    borderRadius: "7px",
                                    boxSizing: "border-box",
                                    display: "grid",
                                    flex: "0 0 100%",
                                    gap: "6px",
                                    gridTemplateColumns: set.isDropSet
                                      ? "minmax(0, 1fr) auto"
                                      : "minmax(0, 1fr) auto auto",
                                    marginTop: "4px",
                                    minWidth: 0,
                                    padding: "6px",
                                    width: "100%",
                                  }}
                                >
                                  <button
                                    aria-label={`Use suggested target ${formatPrescriptionLabel(
                                      suggestedTarget
                                    )}`}
                                    onClick={() => {
                                      applyTargetToActual(exercise.id, set.id);
                                      setTargetSuggestionPreview(null);
                                    }}
                                    style={{
                                      background:
                                        "color-mix(in srgb, var(--accent) 12%, var(--surface-raised))",
                                      borderColor: "var(--accent)",
                                      fontSize: "13px",
                                      fontWeight: 800,
                                      minHeight: "42px",
                                      minWidth: 0,
                                      overflow: "hidden",
                                      padding: "5px 8px",
                                      textAlign: "left",
                                      textOverflow: "ellipsis",
                                    }}
                                    type="button"
                                  >
                                    <span
                                      style={{
                                        display: "block",
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {formatPrescriptionLabel(suggestedTarget)}
                                    </span>
                                    <span
                                      style={{
                                        color: "var(--text-muted)",
                                        display: "block",
                                        fontSize: "11px",
                                        fontWeight: 700,
                                        marginTop: "2px",
                                      }}
                                    >
                                      e1RM{" "}
                                      {formatSessionE1RMDisplay(
                                        suggestedTarget.e1rm
                                      )}
                                      {formatTargetE1RMChangeSuffix(
                                        suggestedTarget.e1rm,
                                        previousSameSetE1RM
                                      )}
                                    </span>
                                  </button>
                                  {!set.isDropSet && (
                                    <button
                                      aria-label="Show all target options"
                                      onClick={() =>
                                        openTargetAlternatives(
                                          exercise,
                                          set,
                                          setIndex
                                        )
                                      }
                                      style={{
                                        minHeight: "36px",
                                        padding: "5px 8px",
                                      }}
                                      type="button"
                                    >
                                      More options
                                    </button>
                                  )}
                                  <button
                                    aria-label="Close suggested target"
                                    onClick={() => setTargetSuggestionPreview(null)}
                                    style={{
                                      alignItems: "center",
                                      display: "inline-flex",
                                      height: "36px",
                                      justifyContent: "center",
                                      padding: 0,
                                      width: "36px",
                                    }}
                                    type="button"
                                  >
                                    <X size={16} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </>
                    }

                    <div
                      style={{
                        alignItems: "center",
                        display: "inline-flex",
                        gap: "5px",
                        justifyContent: "center",
                        marginTop: "2px",
                      }}
                    >
                      <button
                        disabled={session.workoutTimerPaused}
                        style={{
                          alignItems: "center",
                          boxSizing: "border-box",
                          display: "inline-flex",
                          gap: "5px",
                          minHeight: exercise.supersetGroup ? "40px" : "34px",
                        }}
                        onClick={() =>
                          addSet(
                            exercise.id,

                            [...exercise.sets]

                              .reverse()

                              .find((s) => s.actualWeight || s.targetWeight)
                          )
                        }
                      >
                        <Plus size={15} /> Add Set
                      </button>

                      <button
                        disabled={
                          session.workoutTimerPaused ||
                          exercise.sets.filter((set) => set.isDropSet).length >= 3
                        }
                        onClick={() => addDropSet(exercise)}
                        style={{
                          alignItems: "center",
                          boxSizing: "border-box",
                          display: "inline-flex",
                          gap: "5px",
                          minHeight: exercise.supersetGroup ? "40px" : "34px",
                        }}
                        type="button"
                      >
                        <Plus size={15} /> Add Drop Set
                      </button>

                      <IconButton
                        disabled={session.workoutTimerPaused}
                        label={
                          exercise.supersetGroup
                            ? `Edit superset ${exercise.supersetGroup}`
                            : "Link superset"
                        }
                        onClick={() => editExerciseSupersetGroup(exercise)}
                        size={exercise.supersetGroup ? 40 : 34}
                        style={{
                          color: exercise.supersetGroup
                            ? "var(--accent)"
                            : "var(--text-muted)",
                        }}
                      >
                        <Link2 size={16} />
                        {exercise.supersetGroup && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: "bold",
                              marginLeft: "-3px",
                            }}
                          >
                            {exercise.supersetGroup}
                          </span>
                        )}
                      </IconButton>
                    </div>

                    {renderLatestSetHistory(exercise)}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {showAddExercise && (
          <ExercisePickerSheet
            bodyWeightEntries={bodyWeightEntries}
            title="Add exercise"
            actionLabel="Create exercise"
            exerciseLibrary={exerciseLibrary}
            history={history}
            search={search}
            selectedMuscle={selectedMuscle}
            setSearch={setSearch}
            setSelectedMuscle={setSelectedMuscle}
            onAction={() => {
              setShowAddExercise(false);
              setShowCreateExercise(true);
            }}
            onClose={() => {
              setShowAddExercise(false);
              setSearch("");
            }}
            onSelect={(exercise) => {
              setPendingExercise(exercise);
              setShowAddExercise(false);

              setNewExerciseValues(getAddExerciseDefaults(exercise));
            }}
          />
        )}

        {pendingExercise && (
          <div
            style={{
              position: "fixed",
              top: "50%",
              left: "50%",
              transform: "translate(-50%,-50%)",
              background: "var(--surface-raised)",
              border: "1px solid var(--border)",
              borderRadius: "12px",
              padding: "20px",
              width: "280px",
              zIndex: 1000,
              boxShadow: "0 4px 12px rgba(0,0,0,.2)",
            }}
          >
            <h3>
              {`${pendingExercise.name}${
                pendingExercise.equipment?.[0]
                  ? ", " + pendingExercise.equipment[0]
                  : ""
              }`}
            </h3>

            <ExerciseSetupDialog
              exercise={pendingExercise}
              exerciseMetadata={exerciseMetadata}
              getLatestWorkoutPerformance={getLatestWorkoutPerformance}
              calculateE1RM={calculateE1RM}
              values={newExerciseValues}
              setValues={setNewExerciseValues}
            />

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <IconButton
                label="Cancel add exercise"
                onClick={() => {
                  setPendingExercise(null);
                  setShowAddExercise(false);
                }}
              >
                <X size={18} />
              </IconButton>

              <IconButton
                label="Add exercise"
                tone="success"
                onClick={() =>
                  addExercise(
                    pendingExercise,
                    newExerciseValues.weight,
                    newExerciseValues.minimumReps || newExerciseValues.reps,
                    newExerciseValues.reps,
                    newExerciseValues.sets,
                    newExerciseValues.rir
                  )
                }
              >
                <Check size={18} />
              </IconButton>
            </div>
          </div>
        )}

        {replacingExerciseId && !showReplaceExercise && (
          <ExercisePickerSheet
            bodyWeightEntries={bodyWeightEntries}
            title="Replace exercise"
            exerciseLibrary={exerciseLibrary}
            history={history}
            search={search}
            selectedMuscle={selectedMuscle}
            setSearch={setSearch}
            setSelectedMuscle={setSelectedMuscle}
            onClose={() => {
              setReplacingExerciseId(null);
              setSelectedMuscle("");
              setSearch("");
            }}
            onSelect={(exercise) => {
              setReplacementTarget(replacingExerciseId);
              setReplacementExercise(exercise);
              setReplacementValues(
                getReplacementDefaults(replacingExerciseId, exercise)
              );
              setShowReplaceExercise(true);
            }}
          />
        )}

        {showReplaceExercise && replacementExercise && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0,0,0,0.5)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1000,
            }}
          >
            <div
              style={{
                background: "var(--surface-raised)",
                padding: "20px",
                borderRadius: "8px",
                minWidth: "300px",
              }}
            >
              <h3>
                {`${replacementExercise.name}${
                  replacementExercise.equipment?.[0]
                    ? ", " + replacementExercise.equipment[0]
                    : ""
                }`}
              </h3>

              <ExerciseSetupDialog
                exercise={replacementExercise}
                exerciseMetadata={exerciseMetadata}
                getLatestWorkoutPerformance={getLatestWorkoutPerformance}
                calculateE1RM={calculateE1RM}
                values={replacementValues}
                setValues={setReplacementValues}
              />

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: "20px",
                }}
              >
                <button
                  onClick={() => {
                    setShowReplaceExercise(false);
                    setReplacingExerciseId(null);
                    setReplacementExercise(null);
                    setReplacementTarget(null);
                  }}
                >
                  Cancel
                </button>

                <button
                  onClick={() => {
                    replaceExercise(
                      replacementTarget,
                      replacementExercise,
                      replacementValues
                    );

                    setShowReplaceExercise(false);
                    setReplacementExercise(null);
                    setReplacementTarget(null);
                  }}
                >
                  Replace
                </button>
              </div>
            </div>
          </div>
        )}

        <>
          {showSupersetEditor && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(0,0,0,.45)",
                display: "flex",
                justifyContent: "center",
                alignItems: "flex-end",
                zIndex: 9999,
              }}
            >
              <div
                style={{
                  background: "var(--surface-raised)",
                  borderRadius: "18px 18px 0 0",
                  boxSizing: "border-box",
                  maxHeight: "78vh",
                  overflowY: "auto",
                  padding: "16px",
                  paddingBottom: "calc(16px + env(safe-area-inset-bottom))",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    alignItems: "center",
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: "12px",
                  }}
                >
                  <h2
                    style={{
                      fontSize: "18px",
                      margin: 0,
                    }}
                  >
                    Supersets
                  </h2>

                  <button onClick={() => setShowSupersetEditor(false)}>
                    ✕
                  </button>
                </div>

                {session.exercises.map((exercise) => (
                  <div
                    key={exercise.id}
                    style={{
                      alignItems: "center",
                      borderBottom: "1px solid var(--border)",
                      display: "grid",
                      gap: "8px",
                      gridTemplateColumns: "minmax(0, 1fr) auto auto",
                      padding: "10px 0",
                    }}
                  >
                    <div
                      style={{
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          fontWeight: "bold",
                          lineHeight: 1.15,
                        }}
                      >
                        {exercise.name}
                      </div>

                      <div
                        style={{
                          color: "var(--text-muted)",
                          fontSize: "12px",
                          marginTop: "3px",
                        }}
                      >
                        {exercise.supersetGroup
                          ? `Linked as ${exercise.supersetGroup}`
                          : "Not linked"}
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        const group = prompt(
                          "Superset group (A, B, etc). Use the same group for exercises you want linked.",
                          exercise.supersetGroup || ""
                        );

                        if (group === null) {
                          return;
                        }

                        updateExerciseSupersetGroup(
                          exercise.id,
                          group.trim() || null
                        );
                      }}
                    >
                      Set
                    </button>

                    <button
                      disabled={!exercise.supersetGroup}
                      onClick={() =>
                        updateExerciseSupersetGroup(exercise.id, null)
                      }
                    >
                      Clear
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showCreateExercise && (
            <div
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                background: "rgba(0,0,0,.45)",
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                zIndex: 9999,
              }}
            >
              <div
                style={{
                  background: "var(--surface-raised)",
                  borderRadius: "12px",
                  padding: "20px",
                  minWidth: "280px",
                  boxShadow: "0 0 20px rgba(0,0,0,.35)",
                }}
              >
                <h3>Create Exercise</h3>

                <input
                  placeholder="Exercise name"
                  value={newExercise.name}
                  onChange={(e) =>
                    setNewExercise({
                      ...newExercise,
                      name: e.target.value,
                    })
                  }
                  style={{
                    width: "100%",
                    marginTop: "12px",
                    padding: "8px",
                    boxSizing: "border-box",
                  }}
                />

                <select
                  value={newExercise.muscle}
                  onChange={(e) =>
                    setNewExercise({
                      ...newExercise,
                      muscle: e.target.value,
                    })
                  }
                  style={{
                    width: "100%",
                    marginTop: "12px",
                    padding: "8px",
                  }}
                >
                  <option value="">Select muscle</option>

                  {muscleGroups.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  value={newExercise.equipment}
                  onChange={(e) =>
                    setNewExercise({
                      ...newExercise,
                      equipment: e.target.value,
                    })
                  }
                  style={{
                    width: "100%",
                    marginTop: "12px",
                    padding: "8px",
                  }}
                >
                  <option value="">Select equipment</option>

                  {equipmentOptions.map((equipment) => (
                    <option key={equipment} value={equipment}>
                      {equipment}
                    </option>
                  ))}
                </select>

                <div
                  style={{
                    marginTop: "20px",
                    display: "flex",
                    gap: "8px",
                    justifyContent: "flex-end",
                  }}
                >
                  <button onClick={() => setShowCreateExercise(false)}>
                    Cancel
                  </button>

                  <button
                    onClick={() => {
                      if (!newExercise.name.trim()) return;

                      const createdExercise = {
                        active: EXERCISE_STATUS.active,

                        id: Date.now(),

                        name: newExercise.name.trim(),

                        muscles: [newExercise.muscle],

                        equipment: [newExercise.equipment],
                      };

                      setExerciseLibrary([...exerciseLibrary, createdExercise]);

                      setPendingExercise(createdExercise);

                      setShowCreateExercise(false);

                      setNewExercise({
                        name: "",
                        muscle: "",
                        equipment: "",
                      });
                    }}
                  >
                    Save
                  </button>
                </div>
            </div>
          </div>
        )}

        {(plateCalculatorData || plateCalculatorClosing) && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Plate loading calculator"
            onClick={() => closePlateLoadingCalculator()}
            style={{
              alignItems: "flex-end",
              background: "rgba(0,0,0,.45)",
              display: "flex",
              inset: 0,
              justifyContent: "center",
              position: "fixed",
              zIndex: 10000,
            }}
          >
            <div
              className="session-plate-loading-sheet"
              data-closing={plateCalculatorClosing ? "true" : "false"}
              onAnimationEnd={(event) => {
                if (
                  event.currentTarget === event.target &&
                  plateCalculatorClosing
                ) {
                  setPlateCalculatorClosing(false);
                  setPlateCalculatorData(null);
                }
              }}
              onClick={(event) => event.stopPropagation()}
              style={{
                background: "var(--surface-raised)",
                borderRadius: "18px 18px 0 0",
                boxShadow: "0 -8px 28px rgba(0,0,0,.22)",
                boxSizing: "border-box",
                display: "grid",
                gap: "12px",
                maxHeight: "94dvh",
                maxWidth: "760px",
                overflowY: "auto",
                padding: "16px 16px calc(16px + env(safe-area-inset-bottom))",
                width: "100%",
              }}
            >
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  gap: "12px",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <h2
                    style={{
                      fontSize: "18px",
                      margin: 0,
                    }}
                  >
                    {plateCalculatorData?.fixedWeights
                      ? "Warmup Loading"
                      : "Plate Loading"}
                  </h2>
                  <div
                    style={{
                      color: "var(--text-muted)",
                      fontSize: "12px",
                      marginTop: "2px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {plateCalculatorData?.subtitle
                      ? `${plateCalculatorData.subtitle} · `
                      : ""}
                    {plateCalculatorData?.exerciseName}
                  </div>
                </div>

                <button
                  aria-label="Close plate loading calculator"
                  onClick={() => closePlateLoadingCalculator()}
                  style={{
                    alignItems: "center",
                    background: "transparent",
                    border: "1px solid var(--border)",
                    borderRadius: "999px",
                    color: "var(--text)",
                    display: "inline-flex",
                    height: "32px",
                    justifyContent: "center",
                    width: "32px",
                  }}
                  type="button"
                >
                  <X size={16} />
                </button>
              </div>

              <PlateLoadingCalculator
                fixedWeights={plateCalculatorData?.fixedWeights || null}
                fullWidth
                initialEquipmentId={plateCalculatorData?.equipmentId || "barbell"}
                initialWeight={plateCalculatorData?.weight || ""}
                inventory={plateInventory}
                onApplyManualLoading={
                  plateCalculatorData?.setId && !plateCalculatorData?.fixedWeights
                    ? applyManualLoadingToCurrentSet
                    : null
                }
                showInputs={!plateCalculatorData?.fixedWeights}
                warmupLoadContexts={plateCalculatorData?.warmupLoadContexts || []}
              />
            </div>
          </div>
        )}

        {(sessionActionsOpen || sessionActionsClosing) &&
          createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Workout actions"
            onClick={() => closeSessionActions()}
            style={{
              alignItems: "flex-end",
              background: "rgba(0,0,0,.45)",
              boxSizing: "border-box",
              display: "block",
              inset: 0,
              position: "fixed",
              zIndex: 2200,
            }}
          >
            <div
              className="session-workout-actions-sheet"
              data-closing={sessionActionsClosing ? "true" : "false"}
              onAnimationEnd={(event) => {
                if (
                  event.currentTarget === event.target &&
                  sessionActionsClosing
                ) {
                  setSessionActionsClosing(false);
                  setSessionActionsOpen(false);
                }
              }}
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
              <div
                style={{
                  alignItems: "center",
                  display: "flex",
                  minWidth: 0,
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    flex: "1 1 0",
                    minWidth: 0,
                    overflow: "hidden",
                    width: 0,
                  }}
                >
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
                    {session.templateName}
                  </h2>
                  <div
                    style={{
                      color: "var(--text-muted)",
                      fontSize: "12px",
                      marginTop: "3px",
                    }}
                  >
                    Workout controls
                  </div>
                </div>

                <IconButton
                  label="Close workout actions"
                  onClick={() => closeSessionActions()}
                  size={36}
                >
                  <X size={18} />
                </IconButton>
              </div>

              <div
                style={{
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    alignItems: "center",
                    background: "var(--surface-muted)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    display: "grid",
                    gap: "10px",
                    gridTemplateColumns: "minmax(0, 1fr) auto",
                    padding: "12px",
                  }}
                >
                  <div
                    style={{
                      alignItems: "center",
                      display: "flex",
                      gap: "10px",
                      minWidth: 0,
                    }}
                  >
                    <Timer size={18} color="var(--text-muted)" />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          color: "var(--text-muted)",
                          fontSize: "12px",
                          fontWeight: 700,
                        }}
                      >
                        Workout Duration
                      </div>
                      <div
                        style={{
                          color: "var(--text-h)",
                          fontSize: "26px",
                          fontVariantNumeric: "tabular-nums",
                          fontWeight: 800,
                          letterSpacing: 0,
                          lineHeight: 1.1,
                        }}
                      >
                        <WorkoutDurationDisplay session={session} />
                      </div>
                    </div>
                  </div>

                  <button
                    aria-label={
                      session.workoutTimerPaused
                        ? "Resume workout timer"
                        : "Pause workout timer"
                    }
                    onClick={toggleWorkoutTimerPaused}
                    type="button"
                    style={{
                      alignItems: "center",
                      display: "inline-flex",
                      gap: "6px",
                      justifyContent: "center",
                      minHeight: "40px",
                      minWidth: "104px",
                      padding: "8px 10px",
                    }}
                  >
                    {session.workoutTimerPaused ? (
                      <Play size={16} />
                    ) : (
                      <Pause size={16} />
                    )}
                    {session.workoutTimerPaused ? "Resume" : "Pause"}
                  </button>
                </div>

                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    overflow: "hidden",
                  }}
                >
                  <button
                    aria-expanded={targetAttributesExpanded}
                    onClick={() => setTargetAttributesExpanded((value) => !value)}
                    type="button"
                    style={{
                      alignItems: "center",
                      background: "var(--surface-muted)",
                      border: 0,
                      color: "var(--text)",
                      display: "flex",
                      fontSize: "15px",
                      fontWeight: 700,
                      justifyContent: "space-between",
                      minHeight: "44px",
                      padding: "10px 12px",
                      textAlign: "left",
                      width: "100%",
                    }}
                  >
                    <span>Target attributes</span>
                    <span aria-hidden="true">
                      {targetAttributesExpanded ? "▴" : "▾"}
                    </span>
                  </button>

                  {targetAttributesExpanded && (
                    <div
                      style={{
                        borderTop: "1px solid var(--border)",
                        display: "grid",
                        gap: "10px",
                        padding: "12px",
                      }}
                    >
                      <div
                        style={{
                          display: "grid",
                          gap: "8px",
                          gridTemplateColumns: "1fr 1fr",
                        }}
                      >
                        <label style={{ display: "grid", gap: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700 }}>
                            Min rep deviation
                          </span>
                          <select
                            aria-label="Minimum rep deviation"
                            onChange={(event) =>
                              updateTargetAttribute(
                                "minRepDeviation",
                                event.target.value
                              )
                            }
                            value={
                              configuredTargetAttributes.minRepDeviation == null
                                ? -resolvedTargetAttributes.minRepDeviation
                                : Number(configuredTargetAttributes.minRepDeviation) > 0
                                  ? -Number(configuredTargetAttributes.minRepDeviation)
                                  : configuredTargetAttributes.minRepDeviation
                            }
                          >
                            {MIN_REP_DEVIATION_VALUES.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label style={{ display: "grid", gap: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700 }}>
                            Max rep deviation
                          </span>
                          <select
                            aria-label="Maximum rep deviation"
                            onChange={(event) =>
                              updateTargetAttribute(
                                "maxRepDeviation",
                                event.target.value
                              )
                            }
                            value={
                              configuredTargetAttributes.maxRepDeviation ??
                              resolvedTargetAttributes.maxRepDeviation
                            }
                          >
                            {MAX_REP_DEVIATION_VALUES.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label style={{ display: "grid", gap: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700 }}>
                            Progress target (%)
                          </span>
                          <select
                            aria-label="Progression percentage target"
                            onChange={(event) =>
                              updateTargetAttribute(
                                "progressionPercent",
                                Number(event.target.value) / 100
                              )
                            }
                            value={
                              (configuredTargetAttributes.progressionPercent ??
                                resolvedTargetAttributes.progressionPercent) *
                              100
                            }
                          >
                            {PROGRESSION_PERCENT_VALUES.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label style={{ display: "grid", gap: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 700 }}>
                            Progress cap (%)
                          </span>
                          <select
                            aria-label="Maximum progression percentage"
                            onChange={(event) =>
                              updateTargetAttribute(
                                "maxProgressionPercent",
                                Number(event.target.value) / 100
                              )
                            }
                            value={
                              (configuredTargetAttributes.maxProgressionPercent ??
                                resolvedTargetAttributes.maxProgressionPercent) *
                              100
                            }
                          >
                            {PROGRESSION_PERCENT_VALUES.map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <button
                        onClick={resetTargetAttributes}
                        type="button"
                        style={{
                          background: "transparent",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          minHeight: "36px",
                        }}
                      >
                        Restore automatic defaults
                      </button>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => {
                    void triggerNativeWarningHaptic();
                    setSessionActionsOpen(false);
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
                  onClick={() => setWeightUnit(weightUnit === "lb" ? "kg" : "lb")}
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
                  <span>Weight Unit</span>
                  <span>{weightUnit === "lb" ? "LB" : "KG"}</span>
                </button>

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
                  disabled={session.workoutTimerPaused}
                  onClick={() => {
                    setSessionActionsOpen(false);
                    setShowSupersetEditor(true);
                  }}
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
                  <span>Supersets</span>
                  <Link2 size={18} />
                </button>

                <button
                  disabled={session.workoutTimerPaused}
                  ref={completeWorkoutButtonRef}
                  onClick={() => {
                    if (!allSetsCompleted) {
                      void triggerNativeWarningHaptic();
                    }
                    setSessionActionsOpen(false);
                    setConfirmComplete(true);
                  }}
                  type="button"
                  style={{
                    alignItems: "center",
                    background: allSetsCompleted
                      ? "color-mix(in srgb, #4caf50 16%, var(--surface-muted))"
                      : "var(--surface-muted)",
                    border: allSetsCompleted
                      ? "3px solid #4caf50"
                      : "1px solid var(--border)",
                    borderRadius: "8px",
                    boxShadow: allSetsCompleted
                      ? "0 0 8px rgba(76,175,80,.5)"
                      : undefined,
                    color: "var(--text)",
                    display: "flex",
                    fontSize: "15px",
                    fontWeight: allSetsCompleted ? 800 : 700,
                    justifyContent: "space-between",
                    minHeight: "44px",
                    padding: "10px 12px",
                    textAlign: "left",
                  }}
                >
                  <span>Complete Workout</span>
                  <Trophy size={18} />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {confirmComplete && (
            <div
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                background: "rgba(0,0,0,.45)",
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                zIndex: 9999,
              }}
            >
              <div
                style={{
                  background: "var(--success-bg)",
                  color: "var(--success-text)",
                  border: "2px solid #5aa469",
                  borderRadius: "12px",
                  padding: "20px",
                  minWidth: "260px",
                  boxShadow: "0 0 20px rgba(0,0,0,.35)",
                }}
              >
                <div
                  style={{
                    marginBottom: "16px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      fontWeight: "bold",
                      marginBottom: "16px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "56px",
                        marginBottom: "24px",
                      }}
                    >
                      <Trophy size={28} />
                    </div>
                    <div>Complete Workout?</div>
                  </div>
                </div>

                {!allSetsCompleted && (
                  <div
                    style={{
                      alignItems: "center",
                      background: "var(--warning-bg, rgba(255, 193, 7, .14))",
                      border: "1px solid var(--warning-border, #d6a100)",
                      borderRadius: "8px",
                      color: "var(--warning-text, var(--text))",
                      display: "flex",
                      gap: "8px",
                      marginBottom: "16px",
                      padding: "10px",
                    }}
                  >
                    <AlertTriangle size={18} />
                    <span>Warning: not all sets have been completed</span>
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                  }}
                >
                  <IconButton
                    label="Cancel"
                    onClick={() => setConfirmComplete(false)}
                  >
                    <X size={18} />
                  </IconButton>

                  <IconButton
	                    label="Complete workout"
	                    tone="success"
	                    onClick={() => {
	                      const options = getWorkoutUpdateOptions();

	                      if (options.length) {
	                        setWorkoutUpdateSelections(
	                          getDefaultWorkoutUpdateSelections(options)
	                        );
	                        setConfirmComplete(false);
	                        setShowApplyChangesPrompt(true);
	                        return;
                      }

                      completeWorkout();
                    }}
                  >
                    <Check size={18} />
                  </IconButton>
                </div>
              </div>
            </div>
          )}

          {showApplyChangesPrompt && (
            <div
              style={{
                alignItems: "center",
                background: "rgba(0,0,0,.45)",
                display: "flex",
                height: "100%",
                justifyContent: "center",
                left: 0,
                position: "fixed",
                top: 0,
                width: "100%",
                zIndex: 9999,
              }}
            >
              <div
                style={{
                  background: "var(--surface-raised)",
                  border: "1px solid var(--border)",
                  borderRadius: "12px",
                  boxShadow: "0 0 20px rgba(0,0,0,.35)",
                  maxWidth: "320px",
                  padding: "20px",
                  width: "calc(100% - 32px)",
                }}
              >
                <div
                  style={{
                    fontSize: "18px",
                    fontWeight: "bold",
                    marginBottom: "8px",
                  }}
	                >
	                  Update workout prescription?
	                </div>

                <div
                  style={{
                    color: "var(--text-muted)",
                    fontSize: "13px",
                    marginBottom: "16px",
                  }}
                >
	                  Choose which changes should be saved to this workout for
	                  next time.
	                </div>

	                <div
	                  style={{
	                    display: "grid",
	                    gap: "8px",
	                    marginBottom: "16px",
	                  }}
	                >
	                  {workoutUpdateOptions.map((option) => (
	                    <label
	                      key={option.id}
	                      style={{
	                        alignItems: "center",
	                        background: "var(--surface-muted)",
	                        border: "1px solid var(--border)",
	                        borderRadius: "8px",
	                        display: "flex",
	                        gap: "8px",
	                        padding: "8px 10px",
	                      }}
	                    >
	                      <input
	                        checked={workoutUpdateSelections[option.id] !== false}
	                        onChange={(event) => {
	                          setWorkoutUpdateSelections((current) => ({
	                            ...current,
	                            [option.id]: event.target.checked,
	                          }));
	                        }}
	                        type="checkbox"
	                      />
	                      <span>{option.label}</span>
	                    </label>
	                  ))}
	                </div>

                <div
                  style={{
                    display: "grid",
                    gap: "8px",
                    gridTemplateColumns: "1fr 1fr 1fr",
                  }}
                >
                  <button onClick={() => setShowApplyChangesPrompt(false)}>
                    Cancel
                  </button>

	                  <button
	                    onClick={() => {
	                      setShowApplyChangesPrompt(false);
	                      completeWorkout({
	                        workoutUpdateSelections: {},
	                      });
	                    }}
	                  >
                    No
                  </button>

	                  <button
	                    onClick={() => {
	                      setShowApplyChangesPrompt(false);
	                      completeWorkout({
	                        workoutUpdateSelections,
	                      });
	                    }}
	                  >
                    Yes
                  </button>
                </div>
              </div>
            </div>
          )}

          {(targetAlternativesData || targetAlternativesClosing) && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Target alternatives"
              onClick={() => closeTargetAlternatives()}
              style={{
                alignItems: "flex-end",
                background: "rgba(0,0,0,.45)",
                display: "flex",
                inset: 0,
                justifyContent: "center",
                position: "fixed",
                zIndex: 2200,
              }}
            >
              <div
                className="session-target-options-sheet"
                data-closing={targetAlternativesClosing ? "true" : "false"}
                onAnimationEnd={(event) => {
                  if (
                    event.currentTarget === event.target &&
                    targetAlternativesClosing
                  ) {
                    setTargetAlternativesClosing(false);
                    setTargetAlternativesData(null);
                  }
                }}
                onClick={(event) => event.stopPropagation()}
                style={{
                  background: "var(--surface-raised)",
                  borderRadius: "18px 18px 0 0",
                  boxShadow: "0 -8px 28px rgba(0,0,0,.22)",
                  boxSizing: "border-box",
                  maxHeight: "78vh",
                  maxWidth: "520px",
                  overflowY: "auto",
                  padding: "16px 16px calc(16px + env(safe-area-inset-bottom))",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    alignItems: "center",
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: "12px",
                  }}
                >
                  <div>
                    <h2
                      style={{
                        fontSize: "18px",
                        lineHeight: 1.15,
                        margin: 0,
                      }}
                    >
                      Target Options
                    </h2>
                    <div
                      style={{
                        color: "var(--text-muted)",
                        fontSize: "12px",
                        marginTop: "3px",
                      }}
                    >
                      Alternatives ordered by estimated strength
                    </div>
                  </div>

                  <IconButton
                    label="Close target options"
                    onClick={() => closeTargetAlternatives()}
                    size={36}
                  >
                    <X size={18} />
                  </IconButton>
                </div>

                <div
                  style={{
                    display: "grid",
                    gap: "8px",
                    marginBottom: "12px",
                  }}
                >
                  <div
                    style={{
                      alignItems: "center",
                      background: "var(--surface-muted)",
                      border: "1px solid var(--border)",
                      borderRadius: "10px",
                      display: "grid",
                      gap: "10px",
                      gridTemplateColumns: "32px minmax(0, 1fr)",
                      padding: "10px",
                    }}
                  >
                    <span
                      style={{
                        alignItems: "center",
                        background: "var(--surface-raised)",
                        border: "1px solid var(--border)",
                        borderRadius: "999px",
                        color: "var(--text-muted)",
                        display: "inline-flex",
                        height: "32px",
                        justifyContent: "center",
                        width: "32px",
                      }}
                    >
                      <History size={17} />
                    </span>
                    <div>
                      <div
                        style={{
                          color: "var(--text-muted)",
                          fontSize: "12px",
                          marginBottom: "4px",
                        }}
                      >
                        Most recent actual
                      </div>
                      <strong>
                        {!isBlankValue(targetAlternativesData.current?.weight)
                          ? formatPrescriptionLabel(
                              targetAlternativesData.current
                            )
                          : "No previous actual value"}
                      </strong>
                      {targetAlternativesData.current?.e1rm != null && (
                        <span
                          style={{
                            color: "var(--text-muted)",
                            marginLeft: "8px",
                          }}
                        >
                          e1RM{" "}
                          {formatSessionE1RMDisplay(
                            targetAlternativesData.current.e1rm
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                </div>

                <div
                  style={{
                    display: "grid",
                    gap: "8px",
                  }}
                >
                  {targetAlternativesData.targetOptions.length === 0 ? (
                    <div
                      style={{
                        color: "var(--text-muted)",
                        fontSize: "13px",
                        padding: "8px 0",
                      }}
                    >
                      No alternatives are available for this target yet.
                    </div>
                  ) : (
                    targetAlternativesData.targetOptions.map((option) => (
                      <button
                        key={`${option.isSuggested ? "suggested" : "alternative"}-${option.weight}-${option.reps}-${option.rir}`}
                        onClick={() => {
                          applyTargetSelection(
                            targetAlternativesData.exerciseId,
                            targetAlternativesData.setId,
                            option,
                            option.isSuggested ? "suggested" : "alternative"
                          );
                          closeTargetAlternatives({ immediate: true });
                        }}
                        style={{
                          alignItems: "center",
                          background: option.isSuggested
                            ? "color-mix(in srgb, var(--accent) 12%, var(--surface-raised))"
                            : undefined,
                          borderColor: option.isSuggested
                            ? "var(--accent)"
                            : undefined,
                          display: "grid",
                          gap: "8px",
                          gridTemplateColumns: "minmax(0, 1fr) auto",
                          minHeight: "44px",
                          textAlign: "left",
                        }}
                      >
                        <span>
                          {option.isSuggested && (
                            <span
                              style={{
                                alignItems: "center",
                                color: "var(--accent)",
                                display: "inline-flex",
                                fontSize: "11px",
                                fontWeight: 700,
                                gap: "4px",
                                marginRight: "8px",
                                textTransform: "uppercase",
                              }}
                            >
                              <Target size={14} />
                              Suggested
                            </span>
                          )}
                          {option.exceedsProgressionCap && (
                            <span
                              style={{
                                alignItems: "center",
                                color: "var(--danger-text)",
                                display: "inline-flex",
                                fontSize: "11px",
                                fontWeight: 700,
                                marginRight: "8px",
                                textTransform: "uppercase",
                              }}
                            >
                              Above cap
                            </span>
                          )}
                          {formatPrescriptionLabel(option)}
                        </span>
                        <span
                          style={{
                            color: "var(--text-muted)",
                            fontSize: "13px",
                          }}
                        >
                          e1RM {formatSessionE1RMDisplay(option.e1rm)}
                          {formatTargetE1RMChangeSuffix(
                            option.e1rm,
                            targetAlternativesData.previousSameSetE1RM
                          )}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          <WeightPickerModal
            isOpen={showWeightPicker}
            onClose={() => {
              setShowWeightPicker(false);
              setWeightPickerData(null);
            }}
            increment={weightPickerData?.increment}
            value={weightPickerData?.value}
            weightUnit={weightUnit}
            onSelect={(value) => {
              if (!weightPickerData) {
                return;
              }

              updateActual(
                weightPickerData.exerciseId,
                weightPickerData.setId,
                "actualWeight",
                String(value)
              );
            }}
          />

          <WeightPickerModal
            isOpen={showRirPicker}
            onClose={() => {
              setShowRirPicker(false);
              setRirPickerData(null);
            }}
            value={rirPickerData?.value}
            title="Select RIR"
            values={
              rirPickerData?.field === "prescribedRir"
                ? TARGET_RIR_PICKER_VALUES
                : RIR_PICKER_VALUES
            }
            onSelect={(value) => {
              if (!rirPickerData) {
                return;
              }

              if (rirPickerData.field === "prescribedRir") {
                updateExercisePrescription(
                  rirPickerData.exerciseId,
                  "prescribedRir",
                  String(value)
                );
                return;
              }

              updateActual(
                rirPickerData.exerciseId,
                rirPickerData.setId,
                "actualRir",
                String(value)
              );
            }}
          />

          <WeightPickerModal
            isOpen={showRepsPicker}
            onClose={() => {
              setShowRepsPicker(false);
              setRepsPickerData(null);
            }}
            value={repsPickerData?.value}
            increment={1}
            title="Select Reps"
            values={REPS_PICKER_VALUES}
            onSelect={(value) => {
              if (!repsPickerData) {
                return;
              }

              if (repsPickerData.field === "prescribedReps") {
                updateExercisePrescription(
                  repsPickerData.exerciseId,
                  "prescribedReps",
                  String(value)
                );
                return;
              }

              updateActual(
                repsPickerData.exerciseId,
                repsPickerData.setId,
                "actualReps",
                String(value)
              );
            }}
          />

          {warmupExercise && (
            <div
              style={{
                alignItems: "flex-end",
                background: "rgba(0,0,0,.45)",
                display: "flex",
                inset: 0,
                justifyContent: "center",
                position: "fixed",
                zIndex: 9999,
              }}
            >
              <div
                style={{
                  background: "var(--surface-raised)",
                  borderRadius: "18px 18px 0 0",
                  boxSizing: "border-box",
                  maxHeight: "82vh",
                  overflowY: "auto",
                  padding: "16px",
                  paddingBottom: "calc(16px + env(safe-area-inset-bottom))",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    alignItems: "center",
                    display: "flex",
                    gap: "12px",
                    justifyContent: "space-between",
                    marginBottom: "12px",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        alignItems: "center",
                        display: "flex",
                        gap: "8px",
                        fontWeight: "bold",
                      }}
                    >
                      <Flame size={18} />
                      <span>Warmup sets</span>
                    </div>
                    <div
                      style={{
                        color: "var(--text-muted)",
                        fontSize: "13px",
                        marginTop: "3px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {warmupExercise.name}
                    </div>
                  </div>

                  <IconButton
                    label="Close warmup sets"
                    onClick={() => setWarmupExerciseId(null)}
                    size={34}
                  >
                    <X size={17} />
                  </IconButton>
                </div>

                {!warmupRecommendations?.baseE1RM ? (
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      color: "var(--text-muted)",
                      fontSize: "14px",
                      padding: "12px",
                    }}
                  >
                    Add actual weight and actual reps to the first working set
                    to calculate warmups.
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        background: "var(--surface-muted)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        fontSize: "13px",
                        marginBottom: "12px",
                        padding: "10px",
                      }}
                    >
                      Based on set 1:{" "}
                      <strong>
                        {formatWarmupWeight(warmupRecommendations.baseWeight)}
                        {weightUnit} x {warmupRecommendations.baseReps} @{" "}
                        {warmupRecommendations.targetRir}
                      </strong>
                      <span style={{ color: "var(--text-muted)" }}>
                        {" "}
                        (e1RM{" "}
                        {formatWarmupWeight(warmupRecommendations.baseE1RM)}
                        {weightUnit})
                      </span>
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gap: "12px",
                      }}
                    >
                      {warmupRecommendations.options.map((option) => (
                        <div
                          key={option.label}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: "8px",
                            padding: "12px",
                          }}
                        >
                          <div
                            style={{
                              fontWeight: "bold",
                              marginBottom: "12px",
                            }}
                          >
                            {option.label}
                          </div>

                          <div
                            style={{
                              display: "grid",
                              gap: "8px",
                            }}
                          >
                            <div
                              style={{
                                alignItems: "center",
                                color: "var(--text-muted)",
                                display: "grid",
                                fontSize: "12px",
                                fontWeight: "bold",
                                gap: "8px",
                                gridTemplateColumns: "46px 1fr 44px 54px",
                                textAlign: "center",
                              }}
                            >
                              <span style={{ textAlign: "left" }}>Set</span>
                              <button
                                aria-label={`Open plate loading calculator for ${option.label}`}
                                onClick={() =>
                                  openWarmupPlateLoadingCalculator(
                                    warmupExercise,
                                    option
                                  )
                                }
                                title="Weight"
                                style={{
                                  alignItems: "center",
                                  background: "transparent",
                                  border: "none",
                                  color: "inherit",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  font: "inherit",
                                  justifyContent: "center",
                                  padding: 0,
                                }}
                                type="button"
                              >
                                <Weight size={15} aria-label="Weight" />
                              </button>
                              <span
                                title="Reps"
                                style={{
                                  alignItems: "center",
                                  display: "inline-flex",
                                  justifyContent: "center",
                                }}
                              >
                                <Hash size={15} aria-label="Reps" />
                              </span>
                              <span>%</span>
                            </div>

                            {option.sets.map((warmupSet, index) => (
                              <div
                                key={`${option.label}-${warmupSet.reps}`}
                                style={{
                                  alignItems: "center",
                                  display: "grid",
                                  gap: "8px",
                                  gridTemplateColumns: "46px 1fr 44px 54px",
                                  textAlign: "center",
                                }}
                              >
                                <span
                                  style={{
                                    color: "var(--text-muted)",
                                    fontSize: "13px",
                                    textAlign: "left",
                                  }}
                                >
                                  Set {index + 1}
                                </span>
                                <strong style={{ whiteSpace: "nowrap" }}>
                                  {formatWarmupWeight(warmupSet.target?.weight)}
                                  {weightUnit}
                                </strong>
                                <span>{warmupSet.reps}</span>
                                <span
                                  style={{
                                    color: "var(--text-muted)",
                                    fontSize: "13px",
                                  }}
                                >
                                  {formatWarmupPercent(
                                    warmupSet.target?.percent
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {detailExercise && (
            <ExerciseDetailDialog
              bodyWeightEntries={bodyWeightEntries}
              exercise={detailExercise}
              exerciseLibrary={exerciseLibrary}
              history={history}
              onClose={() => setDetailExercise(null)}
              onEdit={
                !detailExercise.builtin || canEditBuiltInExercises
                  ? (exercise) => {
                      const exerciseKey = getExerciseKey(exercise);
                      const libraryExercise = exerciseLibrary.find(
                        (item) =>
                          String(item.id) === String(exercise.id) ||
                          String(item.exerciseId || "") === String(exercise.id) ||
                          getExerciseKey(item) === exerciseKey
                      );

                      if (libraryExercise) {
                        setLibraryEditingExercise(libraryExercise);
                      }
                    }
                  : undefined
              }
            />
          )}
          {libraryEditingExercise && (
            <ExerciseLibraryEditDialog
              canEditBuiltIn={canEditBuiltInExercises}
              exercise={libraryEditingExercise}
              exerciseLibrary={exerciseLibrary}
              onCancel={() => setLibraryEditingExercise(null)}
              onSaved={(savedExercise) => {
                updateSession((currentSession) => ({
                  ...currentSession,
                  exercises: currentSession.exercises.map((exercise) => {
                    const savedIds = [
                      savedExercise.id,
                      savedExercise.exerciseId,
                    ]
                      .filter((value) => value != null && value !== "")
                      .map(String);
                    const exerciseIds = [exercise.id, exercise.exerciseId]
                      .filter((value) => value != null && value !== "")
                      .map(String);
                    const matchesExercise =
                      savedIds.some((id) => exerciseIds.includes(id)) ||
                      getExerciseKey(exercise) ===
                        getExerciseKey(savedExercise);

                    if (!matchesExercise) {
                      return exercise;
                    }

                    return {
                      ...exercise,
                      bodyweightLoadPercent: savedExercise.bodyweightLoadPercent,
                      equipment: savedExercise.equipment,
                      imageAlt: savedExercise.imageAlt,
                      imageUrl: savedExercise.imageUrl,
                      minimumWeightIncrement: savedExercise.minimumWeightIncrement,
                      muscles: savedExercise.muscles,
                      primaryMuscle: savedExercise.muscles?.[0] || "",
                      secondaryMuscles: savedExercise.muscles?.slice(1) || [],
                      trainingModalities: savedExercise.trainingModalities,
                    };
                  }),
                }));
                setDetailExercise(savedExercise);
                setLibraryEditingExercise(null);
              }}
              plateInventory={plateInventory}
              session={authSession}
              setExerciseLibrary={setExerciseLibrary}
            />
          )}
        </>
      </div>
    </div>
  );
}
