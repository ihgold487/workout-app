import assert from "node:assert/strict";
import test from "node:test";
import {
  isPlanCompleteFromCompletions,
  markPlanCompleted,
  reconcilePlanCompletionStatus,
  removeWeekFromWeeklyPrescriptions,
} from "../src/utils/planLifecycle.js";

const workouts = [{ planWorkoutId: "a" }, { planWorkoutId: "b" }];

test("a plan completes only after every final-week workout is recorded", () => {
  const plan = { durationWeeks: 2, workouts };

  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 2 },
      { planWorkoutId: "b", weekNumber: 2 },
    ]),
    true
  );
  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 2 },
      { planWorkoutId: "b", weekNumber: 1 },
    ]),
    false
  );
});

test("duplicate or unrelated completions cannot complete a plan", () => {
  const plan = { durationWeeks: 2, workouts };

  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 2 },
      { planWorkoutId: "a", weekNumber: 2 },
    ]),
    false
  );
  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 2 },
      { planWorkoutId: "unrelated", weekNumber: 2 },
    ]),
    false
  );
});

test("a deload plan completes only after its final deload week", () => {
  const plan = { config: { deload: true }, durationWeeks: 2, workouts };

  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 2 },
      { planWorkoutId: "b", weekNumber: 2 },
    ]),
    false
  );
  assert.equal(
    isPlanCompleteFromCompletions(plan, [
      { planWorkoutId: "a", weekNumber: 3 },
      { planWorkoutId: "b", weekNumber: 3 },
    ]),
    true
  );
});

test("removing an uncompleted final deload completes an otherwise finished plan", () => {
  const planWithDeload = {
    config: { deload: true },
    durationWeeks: 5,
    status: "active",
    workouts,
  };
  const completions = [
    { planWorkoutId: "a", weekNumber: 5 },
    { planWorkoutId: "b", weekNumber: 5 },
  ];

  assert.equal(
    reconcilePlanCompletionStatus(planWithDeload, completions).status,
    "active"
  );
  assert.equal(
    reconcilePlanCompletionStatus(
      { ...planWithDeload, config: { deload: false } },
      completions
    ).status,
    "completed"
  );
});

test("marking a plan complete leaves other plan states unchanged", () => {
  const plans = [
    { id: "finished", status: "active" },
    { id: "draft", status: "inactive" },
  ];

  assert.deepEqual(markPlanCompleted(plans, "finished"), [
    { id: "finished", status: "completed" },
    { id: "draft", status: "inactive" },
  ]);
});

test("removing a prescription week shifts following weeks forward", () => {
  const prescriptions = [
    { reps: 12, weekNumber: 1 },
    { reps: 10, weekNumber: 2 },
    { reps: 8, weekNumber: 3 },
    { isDeload: true, reps: 6, weekNumber: 4 },
  ];

  assert.deepEqual(removeWeekFromWeeklyPrescriptions(prescriptions, 2), [
    { reps: 12, weekNumber: 1 },
    { reps: 8, weekNumber: 2 },
    { isDeload: true, reps: 6, weekNumber: 3 },
  ]);
  assert.deepEqual(prescriptions[1], { reps: 10, weekNumber: 2 });
});
