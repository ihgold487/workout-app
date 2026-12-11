function recordsById(records) {
  if (!Array.isArray(records)) return null;

  const indexed = new Map();

  for (const record of records) {
    if (record?.id == null || indexed.has(String(record.id))) {
      return null;
    }
    indexed.set(String(record.id), record);
  }

  return indexed;
}

function changedRecords(previousRecords, nextRecords) {
  const previousById = recordsById(previousRecords);
  const nextById = recordsById(nextRecords);

  if (!previousById || !nextById) return null;

  // A narrowed upload must never represent a deletion. The normal full
  // checkpoint remains responsible for reconciling deletions safely.
  for (const id of previousById.keys()) {
    if (!nextById.has(id)) return null;
  }

  return nextRecords.filter(
    (record) =>
      JSON.stringify(previousById.get(String(record.id))) !==
      JSON.stringify(record)
  );
}

export function getCompletedWorkoutSyncScope({ previousData, nextData } = {}) {
  const changedHistory = changedRecords(
    previousData?.history || [],
    nextData?.history || []
  );
  const changedPlans = changedRecords(
    previousData?.plans || [],
    nextData?.plans || []
  );
  const changedTemplates = changedRecords(
    previousData?.templates || [],
    nextData?.templates || []
  );

  if (!changedHistory || !changedPlans || !changedTemplates) {
    return null;
  }

  const templatesById = new Map(
    (nextData?.templates || []).map((template) => [String(template.id), template])
  );
  const scopedTemplates = new Map(
    changedTemplates.map((template) => [String(template.id), template])
  );

  // History rows retain their planned-workout relationship only when their
  // corresponding template is included in the same bounded upload.
  for (const workout of changedHistory) {
    const template = templatesById.get(String(workout.templateId));
    if (template) scopedTemplates.set(String(template.id), template);
  }

  return {
    history: changedHistory,
    plans: changedPlans,
    templates: [...scopedTemplates.values()],
  };
}
