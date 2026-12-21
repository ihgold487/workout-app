import { AlertTriangle, CheckCircle2, Cloud, CloudOff, RefreshCw } from "lucide-react";

const PRESENTATION = {
  attention: {
    Icon: AlertTriangle,
    label: "Refresh needs attention",
    tone: "attention",
  },
  checking: {
    Icon: RefreshCw,
    label: "Refreshing cardio…",
    tone: "checking",
  },
  local: {
    Icon: CloudOff,
    label: "Local only",
    tone: "local",
  },
  "needs-refresh": {
    Icon: Cloud,
    label: "Cardio refresh needed",
    tone: "needs-refresh",
  },
  synced: {
    Icon: CheckCircle2,
    label: "Cardio up to date",
    tone: "synced",
  },
};

function formatLastSynced(value) {
  const date = new Date(value || "");

  if (!Number.isFinite(date.getTime())) {
    return "Pull the latest cardio templates and history from the cloud.";
  }

  return `Last confirmed ${date.toLocaleString([], {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
  })}.`;
}

export default function CardioCompanionSyncIndicator({
  compact = false,
  health,
  lastSyncedAt,
  onRefresh,
  refreshing,
  syncStatus,
}) {
  const presentation = PRESENTATION[health?.state] || PRESENTATION["needs-refresh"];
  const { Icon } = presentation;
  const isActionable = health?.state !== "checking";
  const detail =
    health?.state === "attention"
      ? syncStatus || "The last cardio refresh did not complete. Try again."
      : health?.state === "checking"
        ? "Refreshing cardio data and safely uploading any completed workouts waiting on this iPhone."
        : health?.state === "local"
          ? "Sign in to refresh cardio data from the cloud."
          : formatLastSynced(lastSyncedAt);

  const content = (
    <>
      <span className="cardio-companion-sync-indicator__icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className="cardio-companion-sync-indicator__copy">
        <strong>{presentation.label}</strong>
        <span>{detail}</span>
      </span>
      {isActionable && <RefreshCw aria-hidden="true" size={16} />}
    </>
  );

  if (compact) {
    const compactContent = (
      <>
        <Icon aria-hidden="true" size={13} />
        <span>{presentation.label}</span>
      </>
    );
    const compactClassName = `cardio-companion-sync-indicator cardio-companion-sync-indicator--${presentation.tone} cardio-companion-sync-indicator--compact`;

    return isActionable ? (
      <button
        aria-label={`${presentation.label}. ${detail} Refresh cardio from cloud.`}
        className={compactClassName}
        disabled={refreshing || !onRefresh}
        onClick={onRefresh}
        title={detail}
        type="button"
      >
        {compactContent}
      </button>
    ) : (
      <div aria-live="polite" className={compactClassName} role="status" title={detail}>
        {compactContent}
      </div>
    );
  }

  return isActionable ? (
    <button
      aria-label={`${presentation.label}. ${detail} Refresh cardio from cloud.`}
      className={`cardio-companion-sync-indicator cardio-companion-sync-indicator--${presentation.tone}`}
      disabled={refreshing || !onRefresh}
      onClick={onRefresh}
      type="button"
    >
      {content}
    </button>
  ) : (
    <div
      aria-live="polite"
      className={`cardio-companion-sync-indicator cardio-companion-sync-indicator--${presentation.tone}`}
      role="status"
    >
      {content}
    </div>
  );
}
