import { adaptiveNeed, getAdaptiveAction, learningPriority, type ConceptMastery } from "./learningCore";

export type AdaptiveSuggestion = {
  conceptId: string;
  noteId: string;
  need: ReturnType<typeof adaptiveNeed>;
  action: ReturnType<typeof getAdaptiveAction>;
  priority: number;
  durationMinutes: number;
  nextReviewAt?: number;
  status: "New concept" | "Ready to review" | "Build mastery";
};

const durationForNeed: Record<AdaptiveSuggestion["need"], number> = {
  new: 15,
  retention: 10,
  calibration: 12,
  recall: 12,
  understanding: 15,
  application: 20,
  transfer: 20,
};

/** Builds explainable study suggestions; it never changes the user's timetable. */
export function buildAdaptivePlan(
  mastery: Record<string, ConceptMastery>,
  now = Date.now(),
  limit = 3,
): AdaptiveSuggestion[] {
  return Object.entries(mastery)
    .map(([conceptId, value]) => {
      const need = adaptiveNeed(value);
      const action = getAdaptiveAction(value);
      const noteId = conceptId.split("::")[0] || conceptId;
      const isNew = value.attempts === 0;
      const isDue = !value.nextReviewAt || value.nextReviewAt <= now;
      return {
        conceptId,
        noteId,
        need,
        action,
        priority: learningPriority(value, now),
        durationMinutes: durationForNeed[need],
        nextReviewAt: value.nextReviewAt,
        status: isNew ? "New concept" as const : isDue ? "Ready to review" as const : "Build mastery" as const,
      };
    })
    .sort((a, b) => Number(b.status !== "Build mastery") - Number(a.status !== "Build mastery") || b.priority - a.priority)
    .slice(0, Math.max(0, limit));
}
