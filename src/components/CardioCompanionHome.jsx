import { History } from "lucide-react";
import WorkoutCalendar from "./WorkoutCalendar";
import {
  AppPageHeader,
  AppSectionCard,
  AppSectionHeading,
  AppStatusPill,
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
  onRefreshCardio,
  pendingLogCount,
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
        action={<AppStatusPill tone="accent">Companion</AppStatusPill>}
        icon={
          <img
            alt=""
            aria-hidden="true"
            className="cardio-companion-home__icon"
            src="/cardio-companion-icon.png"
          />
        }
        subtitle="A focused device for cardio"
        title="Cardio Companion"
      />

      <AppSectionCard className="cardio-companion-home__status" tone="accent">
        <AppSectionHeading
          eyebrow="Companion mode"
          subtitle="Completed workouts save on this iPhone first, then upload through the cardio-only sync queue."
          title="Ready for cardio"
        />
        <CardioCompanionSyncIndicator
          health={companionSyncHealth}
          lastSyncedAt={lastCardioCompanionSyncAt}
          onRefresh={onRefreshCardio}
          refreshing={refreshing}
          syncStatus={syncStatus}
        />
      </AppSectionCard>

      <AppSectionCard className="cardio-companion-home__library">
        <AppSectionHeading
          eyebrow="Saved workouts"
          subtitle="Tap a workout to review it or begin."
          title="Cardio library"
        />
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
                    <span>History</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </AppSectionCard>

      <section aria-label="Cardio calendar" className="cardio-companion-home__calendar">
        <AppSectionHeading
          eyebrow="Activity"
          subtitle="Your completed cardio workouts. Tap the calendar to browse by date."
          title="Calendar"
        />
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

      <div className="cardio-companion-home__footer">
        {history.length} completed cardio workout{history.length === 1 ? "" : "s"}
        {pendingLogCount > 0 && (
          <>
            {" · "}{pendingLogCount} waiting to upload
          </>
        )}
        {" · "}Use Settings to return to the full app.
      </div>
    </div>
  );
}
