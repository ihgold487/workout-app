import { Activity, BellRing, RefreshCw, Settings } from "lucide-react";
import {
  AppPageHeader,
  AppSectionCard,
  AppSectionHeading,
  AppStatusPill,
} from "./ui/AppSurface";

export default function CardioCompanionSettings({
  expirationReminderLoading,
  expirationReminderStatus,
  expiresAt,
  onEnableExpirationReminders,
  onRefreshCardio,
  onUseFullApp,
  refreshing,
  syncStatus,
}) {
  const expiration = new Date(expiresAt || "");
  const hasExpiration = Number.isFinite(expiration.getTime());
  const expirationMessage = {
    denied: "Notifications are disabled for this app in iOS Settings.",
    error: "The reminders could not be scheduled. Try again.",
    expired: "This development build has expired. Rebuild and reinstall it from Xcode.",
    "permission-required": "Enable notifications to receive advance reminders.",
    scheduled: "12-hour and 2-hour expiration reminders are scheduled.",
  }[expirationReminderStatus];

  return (
    <div className="cardio-companion-settings">
      <AppPageHeader
        action={<AppStatusPill tone="accent">Preview</AppStatusPill>}
        icon={<Settings size={20} />}
        subtitle="Controls for this dedicated cardio device"
        title="Settings"
      />

      <AppSectionCard tone="accent">
        <AppSectionHeading
          eyebrow="This iPhone"
          subtitle="Cardio Companion hides the full-app areas on this device only."
          title="Cardio Companion"
        />
        <button
          className="app-secondary-action"
          onClick={onUseFullApp}
          type="button"
        >
          <Activity size={16} />
          Use full app
        </button>
      </AppSectionCard>

      <AppSectionCard>
        <AppSectionHeading
          eyebrow="Cloud status"
          subtitle="Refreshes only cardio templates and completed cardio workouts. This device does not upload, edit, or delete cloud data in preview mode."
          title="Read-only cloud refresh"
        />
        <div className="cardio-companion-settings__status" role="status">
          {syncStatus}
        </div>
        <button
          className="app-secondary-action"
          disabled={refreshing}
          onClick={onRefreshCardio}
          type="button"
        >
          <RefreshCw size={16} />
          {refreshing ? "Refreshing…" : "Refresh cardio from cloud"}
        </button>
      </AppSectionCard>

      {hasExpiration && (
        <AppSectionCard>
          <AppSectionHeading
            eyebrow="Development install"
            subtitle="This Personal Team install needs to be rebuilt from Xcode before it expires."
            title="Build expiration"
          />
          <div className="cardio-companion-settings__expiration">
            <div>
              Expires <strong>{expiration.toLocaleString()}</strong>
            </div>
            <div role="status">{expirationMessage || "Checking reminders…"}</div>
            {expirationReminderStatus !== "scheduled" &&
              expirationReminderStatus !== "expired" && (
                <button
                  className="app-secondary-action"
                  disabled={expirationReminderLoading}
                  onClick={onEnableExpirationReminders}
                  type="button"
                >
                  <BellRing size={16} />
                  {expirationReminderLoading
                    ? "Enabling…"
                    : "Enable expiration reminders"}
                </button>
              )}
          </div>
        </AppSectionCard>
      )}
    </div>
  );
}
