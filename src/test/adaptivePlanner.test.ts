import { describe, expect, it } from "vitest";
import { buildAdaptivePlan } from "../services/adaptivePlanner";
import type { ConceptMastery } from "../services/learningCore";

const concept = (overrides: Partial<ConceptMastery> = {}): ConceptMastery => ({
  attempts: 2,
  correct: 1,
  partial: 0,
  incorrect: 1,
  confidenceSum: 100,
  confidenceCount: 2,
  streak: 0,
  bestLevel: 0,
  dimensionScores: { recall: 30, understanding: 20 },
  questionTypeAttempts: {},
  ...overrides,
});

describe("buildAdaptivePlan", () => {
  it("turns tracked concepts into explainable suggestions linked to their source note", () => {
    const plan = buildAdaptivePlan({ "note-123::0": concept() }, Date.now());
    expect(plan).toHaveLength(1);
    expect(plan[0].noteId).toBe("note-123");
    expect(plan[0].action.label).toBeTruthy();
    expect(plan[0].action.reason).toBeTruthy();
    expect(plan[0].durationMinutes).toBeGreaterThan(0);
  });

  it("prioritizes new concepts and never needs to mutate a timetable", () => {
    const plan = buildAdaptivePlan({
      "note-new::0": concept({ attempts: 0, correct: 0, incorrect: 0, dimensionScores: {} }),
      "note-known::0": concept({ nextReviewAt: Date.now() + 7 * 24 * 60 * 60 * 1000 }),
    }, Date.now());
    expect(plan[0].noteId).toBe("note-new");
    expect(plan[0].status).toBe("New concept");
    expect(plan[0].durationMinutes).toBe(15);
  });

  it("respects the requested suggestion limit", () => {
    const plan = buildAdaptivePlan({
      "note-a::0": concept(),
      "note-b::0": concept(),
      "note-c::0": concept(),
    }, Date.now(), 2);
    expect(plan).toHaveLength(2);
  });
});
