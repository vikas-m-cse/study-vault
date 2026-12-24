import { beforeEach, describe, expect, it } from "vitest";
import type { Note, TipTapNode } from "../types/note";
import { buildReviewConcepts, compareDueDates, getReviewRatingPlan, isReviewDue, remainingReviewSlots } from "../services/reviewSession";
import { stableConceptId, isStableConceptId } from "../services/conceptIdentity";
import { getMastery, recordLearningEvent } from "../services/learningCore";

const now = 1_800_000_000_000;
const paragraph = (text: string): TipTapNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const heading = (text: string): TipTapNode => ({ type: "heading", content: [{ type: "text", text }] });
const note = (content: TipTapNode[]): Note => ({
  id: "note-1", title: "Mechanics", content: { type: "doc", content },
  plainText: "", subjectId: 3, tags: ["physics"], pinned: false, favourite: false, status: "active",
  createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), linkedNoteIds: [],
});

beforeEach(() => localStorage.clear());

describe("shared review concepts", () => {
  it("creates deterministic content IDs, headings, answers, and subject", () => {
    const concepts = buildReviewConcepts(note([
      heading("Force"), paragraph("Force changes motion."),
      heading("Energy"), paragraph("Energy can be transferred."),
    ]), "Physics");
    expect(concepts.map(c=>c.id)).toEqual([stableConceptId("note-1","Force","Force changes motion."),stableConceptId("note-1","Energy","Energy can be transferred.")]);
    expect(concepts.map((c) => c.title)).toEqual(["Force", "Energy"]);
    expect(concepts[0]).toMatchObject({ answer: "Force changes motion.", subjectId: 3, subjectName: "Physics", index: 1, totalInNote: 2 });
  });

  it("splits a long headed block including prose without sentence boundaries", () => {
    const concepts = buildReviewConcepts(note([heading("Force"), paragraph("motion ".repeat(300).trim())]));
    expect(concepts.length).toBeGreaterThan(1);
    expect(concepts.every((c) => c.answer.length <= 850)).toBe(true);
    expect(concepts.every(c=>isStableConceptId(c.id))).toBe(true);
    expect(new Set(concepts.map(c=>c.id)).size).toBe(concepts.length);
  });

  it("does not create review concepts from empty notes", () => {
    expect(buildReviewConcepts(note([paragraph("")]))).toEqual([]);
  });
});

describe("review session workload and schedule", () => {
  it("limits an entire session instead of replenishing the queue", () => {
    expect([0, 3, 5, 7].map((count) => remainingReviewSlots("5", count))).toEqual([5, 2, 0, 0]);
    expect(remainingReviewSlots("all", 50)).toBe(Infinity);
  });

  it("treats new, overdue, and exactly due concepts as eligible, but not future reviews", () => {
    expect(isReviewDue(undefined, now)).toBe(true);
    expect(isReviewDue({ lastReviewedAt: now - 100, nextReviewAt: now }, now)).toBe(true);
    expect(isReviewDue({ lastReviewedAt: now - 100, nextReviewAt: now + 1 }, now)).toBe(false);
  });

  it("prioritizes scheduled reviews ahead of unseen concepts", () => {
    expect(compareDueDates({ nextReviewAt: now - 1 }, undefined)).toBeLessThan(0);
    expect(compareDueDates({ nextReviewAt: now - 2 }, { nextReviewAt: now - 1 })).toBeLessThan(0);
    expect(compareDueDates(undefined, undefined)).toBe(0);
  });

  it("schedules a forgotten answer for 10 minutes with a reset level and streak", () => {
    const { schedule, interval, outcome } = getReviewRatingPlan("again", { level: 4, streak: 3, attempts: 8 }, now);
    expect(outcome).toBe("incorrect");
    expect(interval).toBe(10 * 60_000);
    expect(schedule).toEqual({ level: 0, nextReviewAt: now + interval, lastReviewedAt: now, streak: 0, attempts: 9 });
  });

  it("keeps the calculated schedule and mastery event consistent", () => {
    const { schedule, outcome, confidence } = getReviewRatingPlan("good", { level: 2 }, now);
    recordLearningEvent({ conceptId: "note-1::0", questionType: "recall", outcome, confidence, at: now,
      nextReviewAt: schedule.nextReviewAt, reviewLevel: schedule.level });
    expect(getMastery()["note-1::0"]).toMatchObject({ nextReviewAt: schedule.nextReviewAt, bestLevel: schedule.level, lastReviewedAt: now });
  });
});
