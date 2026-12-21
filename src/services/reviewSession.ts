import { stableConceptId } from "./conceptIdentity";
import type { Note, TipTapNode } from "../types/note";
import { chooseNextInterval } from "./learningCore";

export type ReviewRating = "again" | "hard" | "good" | "easy";
export type ReviewSchedule = {
  level: number;
  nextReviewAt: number;
  lastReviewedAt: number;
  streak: number;
  attempts: number;
};

type ReviewBlock = {
  kind: "heading" | "text";
  text: string;
};

export type ReviewConcept = {
  id: string;
  noteId: string;
  noteTitle: string;
  title: string;
  prompt: string;
  answer: string;
  index: number;
  totalInNote: number;
  subjectName?: string;
  subjectId?: number;
  tags: string[];
  sourceHeading?: string;
};

function getNodeText(node: TipTapNode): string {
  if (typeof node.text === "string") return node.text;
  if (node.type === "hardBreak") return "\n";
  const separator = ["paragraph","heading","codeBlock"].includes(node.type) ? "" : "\n";
  return (node.content ?? []).map(getNodeText).join(separator);
}

function collectBlocks(nodes: TipTapNode[], blocks: ReviewBlock[] = []): ReviewBlock[] {
  for (const node of nodes) {
    if (node.type === "heading") {
      const text = getNodeText(node).trim();
      if (text) blocks.push({ kind: "heading", text });
      continue;
    }

    if (node.type === "paragraph" || (node.type === "list_item" || node.type === "listItem" || node.type === "taskItem") || node.type === "blockquote" || node.type === "codeBlock") {
      const text = getNodeText(node);
      if (text.trim()) blocks.push({ kind: "text", text });
      continue;
    }

    if (node.content) collectBlocks(node.content, blocks);
  }
  return blocks;
}

function splitLongText(text: string, maxChars = 850): string[] {
  if (text.length <= maxChars) return [text];

  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > maxChars) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current.trim()) chunks.push(current.trim());

  if (chunks.length > 1) return chunks;

  const words = text.split(/\s+/);
  const fallback: string[] = [];
  let wordChunk = "";
  for (const word of words) {
    if (wordChunk && wordChunk.length + word.length + 1 > maxChars) {
      fallback.push(wordChunk);
      wordChunk = word;
    } else {
      wordChunk = wordChunk ? `${wordChunk} ${word}` : word;
    }
  }
  if (wordChunk) fallback.push(wordChunk);
  return fallback;
}

/** Extract the legacy chunks without changing their text. */
function extractReviewConcepts(note: Note, subjectName?: string): ReviewConcept[] {
  const blocks = collectBlocks(note.content.content);
  const concepts: Omit<ReviewConcept, "index" | "totalInNote">[] = [];

  const hasHeadings = blocks.some((block) => block.kind === "heading");
  if (hasHeadings) {
    let currentTitle = note.title;
    let sourceHeading = "";
    let currentBlocks: string[] = [];

    const flush = () => {
      if (!currentBlocks.length) return;
      const chunks = splitLongText(currentBlocks.join("\n\n"));
      chunks.forEach((answer, chunkIndex) => {
        const suffix = chunks.length > 1 ? ` · Part ${chunkIndex + 1}` : "";
        concepts.push({
          id: `${note.id}::${concepts.length}`,
          noteId: note.id,
          noteTitle: note.title,
          title: `${currentTitle}${suffix}`,
          prompt: `Explain ${currentTitle}${suffix} in your own words. Include the key ideas, relationships, and an example if you can.`,
          answer,
          subjectName,
          subjectId: note.subjectId,
          tags: note.tags,
          sourceHeading,
        });
      });
      currentBlocks = [];
    };

    for (const block of blocks) {
      if (block.kind === "heading") {
        flush();
        currentTitle = block.text;
        sourceHeading = block.text;
      } else {
        currentBlocks.push(block.text);
      }
    }
    flush();
  } else {
    const paragraphs = blocks.map((block) => block.text);
    const chunks: string[] = [];
    let current = "";

    for (const paragraph of paragraphs) {
      if (current && current.length + paragraph.length + 2 > 850) {
        chunks.push(current.trim());
        current = paragraph;
      } else {
        current = current ? `${current}\n\n${paragraph}` : paragraph;
      }
    }
    if (current.trim()) chunks.push(current.trim());

    if (!chunks.length && note.plainText.trim()) {
      chunks.push(...splitLongText(note.plainText.trim()));
    }

    chunks.forEach((answer, index) => {
      concepts.push({
        id: `${note.id}::${index}`,
        noteId: note.id,
        noteTitle: note.title,
        title: chunks.length > 1 ? `${note.title} · Part ${index + 1}` : note.title,
        prompt: `What are the most important ideas from this part of the note? Explain them from memory rather than trying to reproduce the wording.`,
        answer,
        subjectName,
        subjectId: note.subjectId,
        tags: note.tags,
      });
    });
  }

  const total = concepts.length;
  return concepts.map((concept, index) => ({ ...concept, index: index + 1, totalInNote: total }));
}

/** A changed source revision starts fresh instead of inheriting unrelated scores.
 * Exact duplicate chunks in the same heading are one retrievable concept. */
export function buildReviewConcepts(note: Note, subjectName?: string): ReviewConcept[] {
  const revisions = new Map<string, ReviewConcept>();
  for (const concept of extractReviewConcepts(note, subjectName)) {
    const id = stableConceptId(note.id, concept.sourceHeading ?? "", concept.answer);
    if (!revisions.has(id)) revisions.set(id, { ...concept, id });
  }
  const result = [...revisions.values()];
  return result.map((concept, index) => ({ ...concept, index: index+1, totalInNote: result.length }));
}

/** Remaining workload is a cap, not a replenishing window. */
export function remainingReviewSlots(sessionSize: string, reviewed: number): number {
  if (sessionSize === "all") return Infinity;
  const limit = Number(sessionSize);
  return Number.isFinite(limit) ? Math.max(0, Math.floor(limit) - reviewed) : 0;
}

export function isReviewDue(state: Partial<ReviewSchedule> | undefined, now: number): boolean {
  return !state?.lastReviewedAt || !Number.isFinite(state.nextReviewAt) || (state.nextReviewAt ?? 0) <= now;
}

/** Keep scheduled reviews ahead of new material so large imports cannot starve due concepts. */
export function compareDueDates(left: Partial<ReviewSchedule> | undefined, right: Partial<ReviewSchedule> | undefined): number {
  const due = (state: Partial<ReviewSchedule> | undefined) =>
    typeof state?.nextReviewAt === "number" && Number.isFinite(state.nextReviewAt) ? state.nextReviewAt : Infinity;
  return due(left) - due(right) || 0;
}

export function getReviewRatingPlan(rating: ReviewRating, previous: Partial<ReviewSchedule> | undefined, timestamp: number) {
  const previousLevel = Math.min(5, Math.max(0, Math.floor(previous?.level ?? 0)));
  const outcome: "correct" | "partial" | "incorrect" =
    rating === "again" ? "incorrect" : rating === "hard" ? "partial" : "correct";
  const confidence = rating === "again" ? 30 : rating === "hard" ? 55 : rating === "good" ? 80 : 95;
  const interval = chooseNextInterval(outcome, confidence, previousLevel);
  const level = rating === "again" ? 0 : rating === "hard" ? previousLevel
    : Math.min(previousLevel + (rating === "easy" ? 2 : 1), 5);
  const schedule: ReviewSchedule = {
    level, nextReviewAt: timestamp + interval, lastReviewedAt: timestamp,
    streak: outcome === "correct" ? (previous?.streak ?? 0) + 1 : 0,
    attempts: (previous?.attempts ?? 0) + 1,
  };
  return { outcome, confidence, interval, schedule };
}
