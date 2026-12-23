import { History, MapPin } from "lucide-react";
import outdoorActivityIcon from "../assets/cardio-phase-icons/OutdoorActivityButton.png";
import WorkoutCalendar from "./WorkoutCalendar";
import {
  AppPageHeader,
  AppSectionCard,
  AppSectionHeading,
} from "./ui/AppSurface";
import CardioCompanionSyncIndicator from "./CardioCompanionSyncIndicator";
import { getCardioWorkoutFormatLabel } from "../utils/cardioWorkouts";

function formatLastCompleted(value) {
  const parsed = new Date(value || "");

  return Number.isFinite(parsed.getTime())
    ? `Last completed ${parsed.toLocaleDateString()}`
    : "Not completed yet";
}

export default function CardioCompanionHome({
  companionSyncHealth,
  history,
  lastCardioCompanionSyncAt,
  onOpenHistory,
  onOpenWorkout,
  onRecordOutdoorActivity,
  onRefreshCardio,
  refreshing,
  syncStatus,
  templates,
}) {
  const sortedTemplates = [...templates].sort((left, right) =>
    String(right.lastCompletedAt || "").localeCompare(
      String(left.lastCompletedAt || "")
    )
  );

  return (
    <div className="cardio-companion-home">
      <AppPageHeader
        action={
          <CardioCompanionSyncIndicator
            compact
            health={companionSyncHealth}
            lastSyncedAt={lastCardioCompanionSyncAt}
            onRefresh={onRefreshCardio}
            refreshing={refreshing}
            syncStatus={syncStatus}
          />
        }
        icon={
          <img
            alt=""
            aria-hidden="true"
            className="cardio-companion-home__icon"
            src="/cardio-companion-icon.png"
          />
        }
        title="Cardio Companion"
      />

      <AppSectionCard className="cardio-companion-home__library">
        <AppSectionHeading
          subtitle="Tap a workout to review it or begin."
          title={
            <span className="cardio-companion-home__library-title">
              <img alt="" aria-hidden="true" src="/cardio-workouts-icon.png" />
              <span>Cardio workouts</span>
            </span>
          }
        />
        <button
          className="app-primary-action outdoor-record-action"
          onClick={onRecordOutdoorActivity}
          type="button"
        >
          <img alt="" aria-hidden="true" className="outdoor-record-action__activity-icon" src={outdoorActivityIcon} />
          <span>Record outdoor walk or run</span>
          <MapPin aria-hidden="true" size={20} />
        </button>
        {sortedTemplates.length === 0 ? (
          <div className="home-today-card__empty">
            No saved cardio workouts are available yet.
          </div>
        ) : (
          <div className="cardio-companion-home__template-list">
            {sortedTemplates.map((template) => (
              <div className="cardio-companion-home__template" key={template.id}>
                <button
                  aria-label={`Open ${template.name}`}
                  className="cardio-companion-home__template-copy"
                  onClick={() => onOpenWorkout(template.id)}
                  type="button"
                >
                  <strong>{template.name}</strong>
                  <span className="cardio-companion-home__template-meta">
                    {[template.exercise?.name, getCardioWorkoutFormatLabel(template.format)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="cardio-companion-home__template-meta">
                    {formatLastCompleted(template.lastCompletedAt)}
                  </span>
                </button>
                <div className="cardio-companion-home__template-actions">
                  <button
                    aria-label={`View ${template.name} history`}
                    className="cardio-companion-home__history-link"
                    onClick={() => onOpenHistory(template.id)}
                    type="button"
                  >
                    <History size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </AppSectionCard>

      <section aria-label="Cardio calendar" className="cardio-companion-home__calendar">
        <AppSectionHeading title="Calendar" />
        <WorkoutCalendar
          bodyWeightEntries={[]}
          cardioHistory={history}
          exerciseLibrary={[]}
          history={[]}
          nutritionEntries={[]}
          plans={[]}
          templates={[]}
        />
      </section>

    </div>
  );
}
