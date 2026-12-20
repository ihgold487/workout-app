import { Activity, RefreshCw, Settings } from "lucide-react";
import {
  AppPageHeader,
  AppSectionCard,
  AppSectionHeading,
  AppStatusPill,
} from "./ui/AppSurface";

export default function CardioCompanionSettings({
  onRefreshCardio,
  onUseFullApp,
  refreshing,
  syncStatus,
}) {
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
    </div>
  );
}
