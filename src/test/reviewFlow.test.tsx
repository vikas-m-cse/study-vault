import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Note } from "../types/note";
import Review from "../Review";
import { getMastery, getLearningEvents } from "../services/learningCore";

const notes: Note[] = Array.from({ length: 7 }, (_, i): Note => ({
  id: `note-${i}`, title: `Topic ${i}`,
  content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Reference for topic ${i}.` }] }] },
  plainText: `Reference for topic ${i}.`, tags: [], pinned: false, favourite: false, status: "active",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", linkedNoteIds: [],
}));

vi.mock("../services/noteStorage", () => ({ getAllNotes: vi.fn(async () => notes) }));

beforeEach(() => localStorage.clear());

describe("Review workflow", () => {
  it("captures optional confidence before revealing feedback and does not infer it from a rating", async () => {
    render(<Review resources={[]} subjects={[]} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "Active recall answer" }), { target: { value: "My answer" } });
    fireEvent.change(screen.getByLabelText("Pre-feedback review confidence"), { target: { value: "75" } });
    fireEvent.click(screen.getByRole("button", { name: "Reveal reference" }));
    expect(screen.queryByLabelText("Pre-feedback review confidence")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Good:/ }));
    expect(getLearningEvents()[0]).toMatchObject({ source:"review", confidenceBefore:75 });
    fireEvent.change(screen.getByRole("textbox", { name: "Active recall answer" }), { target: { value: "My next answer" } });
    fireEvent.click(screen.getByRole("button", { name: "Reveal reference" }));
    fireEvent.click(screen.getByRole("button", { name: /^Good:/ }));
    expect(getLearningEvents()[1].confidenceBefore).toBeUndefined();
  });
  it("ends a five-concept session even when more concepts match", async () => {
    render(<Review resources={[]} subjects={[]} />);
    await screen.findByRole("textbox", { name: "Active recall answer" });
    fireEvent.change(screen.getByLabelText("Session size"), { target: { value: "5" } });

    for (let i = 0; i < 5; i++) {
      fireEvent.change(screen.getByRole("textbox", { name: "Active recall answer" }), { target: { value: "My recalled idea" } });
      fireEvent.click(screen.getByRole("button", { name: "Reveal reference" }));
      fireEvent.click(screen.getByRole("button", { name: /^Good:/ }));
    }
    expect(screen.getByRole("heading", { name: "Session complete." })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Active recall answer" })).toBeNull();
    expect(Object.keys(getMastery())).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: /Start another session/ }));
    expect(screen.getByRole("textbox", { name: "Active recall answer" })).toBeTruthy();
  });

  it("records complete retrieval failure without requiring a fabricated answer", async () => {
    render(<Review resources={[]} subjects={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "I can't recall" }));
    expect((screen.getByRole("button", { name: /^Good:/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Again:/ }));
    const mastery = Object.values(getMastery());
    expect(mastery).toHaveLength(1);
    expect(mastery[0].lastOutcome).toBe("incorrect");
    expect(mastery[0].nextReviewAt).toBeDefined();
  });
});
