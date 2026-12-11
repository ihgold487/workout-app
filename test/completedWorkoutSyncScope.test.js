import test from "node:test";
import assert from "node:assert/strict";

import { getCompletedWorkoutSyncScope } from "../src/sync/completedWorkoutSyncScope.js";

test("completion sync scopes uploads to the changed workout records", () => {
  const previousData = {
    history: [],
    plans: [
      { id: "plan-a", status: "active" },
      { id: "plan-b", status: "active" },
    ],
    templates: [
      { id: "template-a", lastCompleted: null },
      { id: "template-b", lastCompleted: null },
    ],
  };
  const nextData = {
    history: [{ id: "history-a", templateId: "template-a" }],
    plans: [
      { id: "plan-a", status: "active", completions: [{ weekNumber: 1 }] },
      { id: "plan-b", status: "active" },
    ],
    templates: [
      { id: "template-a", lastCompleted: "2026-12-09" },
      { id: "template-b", lastCompleted: null },
    ],
  };

  assert.deepEqual(getCompletedWorkoutSyncScope({ previousData, nextData }), {
    history: [{ id: "history-a", templateId: "template-a" }],
    plans: [
      { id: "plan-a", status: "active", completions: [{ weekNumber: 1 }] },
    ],
    templates: [{ id: "template-a", lastCompleted: "2026-12-09" }],
  });
});

test("completion sync falls back when any record was deleted", () => {
  assert.equal(
    getCompletedWorkoutSyncScope({
      previousData: {
        history: [],
        plans: [{ id: "plan-a" }],
        templates: [{ id: "template-a" }, { id: "template-b" }],
      },
      nextData: {
        history: [{ id: "history-a", templateId: "template-a" }],
        plans: [{ id: "plan-a" }],
        templates: [{ id: "template-a" }],
      },
    }),
    null
  );
});
