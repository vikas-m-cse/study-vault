import { readReviewSchedules, writeReviewSchedule, readRevisionEntries, writeRevisionEntry, type RevisionEntry } from "./services/conceptRecovery";
import { useEffect, useMemo, useState } from "react";
import {
  BrainCircuit,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
  Target,
  SlidersHorizontal,
  RefreshCw,
  Lightbulb,
} from "lucide-react";
import { getAllNotes } from "./services/noteStorage";
import type { Note } from "./types/note";
import type { Resource } from "./types/resource";
import type { Subject } from "./Subjects";
import { masteryPercent, recordLearningEvent, getMastery, getAdaptiveAction, learningPriority, observedCalibrationGap, averageEvidence, type QuestionType } from "./services/learningCore";
import { buildReviewConcepts, compareDueDates, getReviewRatingPlan, isReviewDue, remainingReviewSlots, type ReviewRating as Rating, type ReviewSchedule as ReviewState } from "./services/reviewSession";

type ReviewProps = {
  resources: Resource[];
  subjects: Subject[];
  focusNoteId?: string | null;
  plannedConceptIds?: string[] | null;
  onBackToPlanner?: () => void;
  plannedReturnLabel?:string;
};

function readReviewState(): Record<string, ReviewState> {
  try { return readReviewSchedules(); } catch { return {}; }
}
function formatInterval(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export default function Review({ subjects, focusNoteId, plannedConceptIds, onBackToPlanner, plannedReturnLabel="study planner" }: ReviewProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [reviewState, setReviewState] = useState<Record<string, ReviewState>>(() => readReviewState());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recall, setRecall] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [confidenceBefore,setConfidenceBefore]=useState<number|null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [questionMode, setQuestionMode] = useState<"recall" | "questions">("recall");
  const [reviewMode, setReviewMode] = useState<"custom" | "due" | "smart">(focusNoteId ? "custom" : "due");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [conceptFilter, setConceptFilter] = useState<"weak" | "all" | "new">("all");
  const [sessionSize, setSessionSize] = useState("10");
  const [sessionReviewedIds, setSessionReviewedIds] = useState<string[]>([]);
  const [revisionEntries, setRevisionEntries] = useState<RevisionEntry[]>(() => readRevisionEntries());
  const [revisionActive, setRevisionActive] = useState(false);
  const [saveIssue,setSaveIssue]=useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAllNotes()
      .then((loaded) => {
        if (!cancelled) setNotes(loaded.filter((note) => note.status === "active"));
      })
      .catch(() => {
        if (!cancelled) setNotes([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const concepts = useMemo(
    () => notes.flatMap((note) => {
      const subjectName = note.subjectId === undefined
        ? undefined
        : subjects.find((subject) => subject.id === note.subjectId)?.name;
      return buildReviewConcepts(note, subjectName);
    }),
    [notes, subjects],
  );

  const dueConcepts = useMemo(
    () => concepts.filter((concept) =>
      (!focusNoteId || concept.noteId === focusNoteId) && isReviewDue(reviewState[concept.id], now)),
    [concepts, reviewState, now, focusNoteId],
  );

  const availableConcepts = useMemo(() => {
    if (plannedConceptIds) {
      const byId = new Map(concepts.map(concept => [concept.id, concept]));
      return [...new Set(plannedConceptIds)].filter(id => !sessionReviewedIds.includes(id))
        .map(id => byId.get(id)).filter((concept): concept is typeof concepts[number] => Boolean(concept));
    }
    const masteryById = getMastery();
    const revisionIds = new Set(revisionEntries.filter((entry) => now - entry.reviewedAt < 24 * 60 * 60 * 1000).map((entry) => entry.conceptId));
    const source = revisionActive ? concepts.filter((concept) => revisionIds.has(concept.id)) : reviewMode === "custom" ? concepts : dueConcepts;
    return source
      .filter((concept) => !sessionReviewedIds.includes(concept.id))
      .filter((concept) => !focusNoteId || concept.noteId === focusNoteId)
      .filter((concept) => subjectFilter === "all" || String(concept.subjectId) === subjectFilter)
      .filter((concept) => {
        const record = masteryById[concept.id];
        if (conceptFilter === "new") return !reviewState[concept.id]?.lastReviewedAt && !record?.attempts;
        if (conceptFilter === "weak") {
          if (!record || record.attempts === 0) return true;
          return masteryPercent(record) < 70 || record.lastOutcome === "incorrect" || record.lastOutcome === "partial";
        }
        return true;
      })
      .sort((a, b) => {
        // Keep the card currently being answered in view when the due queue refreshes.
        if (a.id === b.id) return 0;
        if (a.id === selectedId) return -1;
        if (b.id === selectedId) return 1;
        const aState = reviewState[a.id];
        const bState = reviewState[b.id];
        if (reviewMode === "smart") {
          const scheduledFirst = Number(!aState?.lastReviewedAt) - Number(!bState?.lastReviewedAt);
          return scheduledFirst || learningPriority(masteryById[b.id], now) - learningPriority(masteryById[a.id], now)
            || compareDueDates(aState, bState);
        }
        if (reviewMode === "due") return compareDueDates(aState, bState);
        return a.noteTitle.localeCompare(b.noteTitle) || a.index - b.index;
      })
      .slice(0, remainingReviewSlots(sessionSize, sessionReviewedIds.length));
  }, [concepts, dueConcepts, focusNoteId, subjectFilter, conceptFilter, reviewMode, reviewState, now, sessionSize, sessionReviewedIds, revisionEntries, revisionActive, selectedId, plannedConceptIds]);

  const selected = availableConcepts.find((concept) => concept.id === selectedId) ?? availableConcepts[0] ?? null;
  const currentState = selected ? reviewState[selected.id] : undefined;

  const reveal = () => {
    if (!selected || !recall.trim()) return;
    setSelectedId(selected.id);
    setRevealed(true);
  };

  const revealForgotten = () => {
    if (!selected || revealed || recall.trim()) return;
    setSelectedId(selected.id);
    setRevealed(true);
  };

  const selectedMastery = selected ? getMastery()[selected.id] : undefined;
  const adaptiveAction = selected ? getAdaptiveAction(selectedMastery) : null;
  const questionType: QuestionType = questionMode === "questions" ? (adaptiveAction?.questionType ?? "recall") : "recall";

  const adaptivePrompt = selected && adaptiveAction
    ? adaptiveAction.questionType === "why"
      ? `Why does ${selected.title} work? Explain the mechanism or reasoning, not just the definition.`
      : adaptiveAction.questionType === "how"
        ? `How would you use or derive ${selected.title}? Give the sequence of steps and explain why each matters.`
        : adaptiveAction.questionType === "application"
          ? `Apply ${selected.title} to a new problem or real-world situation. What would you do and why?`
          : adaptiveAction.questionType === "teach"
            ? `Teach ${selected.title} to a beginner in 60 seconds. Use a simple explanation, one analogy, and one example.`
            : adaptiveAction.questionType === "reverse"
              ? `Transfer test: given a new situation, how would ${selected.title} help you reason about it? Reconstruct the connection from first principles.`
              : selected.prompt
    : selected?.prompt ?? "";

  const rate = (rating: Rating) => {
    if (!selected || !revealed || (!recall.trim() && rating !== "again")) return;

    const timestamp = Date.now();
    const { outcome, confidence, schedule } = getReviewRatingPlan(rating, currentState, timestamp);
    const next = { ...reviewState, [selected.id]: schedule };

    try { writeReviewSchedule(selected.id,schedule); } catch { setSaveIssue("Could not save review schedule. Your answer is still open; retry after checking local storage."); return; }
    setSaveIssue("");
    setReviewState(next);
    const recapEntry: RevisionEntry = {
      conceptId: selected.id, noteId: selected.noteId, noteTitle: selected.noteTitle,
      title: selected.title, subjectName: selected.subjectName, prompt: selected.prompt,
      answer: selected.answer, reviewedAt: timestamp, rating,
    };
    try { writeRevisionEntry(recapEntry); } catch { /* Recap is supplemental; the schedule is saved. */ }
    setRevisionEntries(readRevisionEntries());
    recordLearningEvent({
      conceptId: selected.id,
      questionType,
      outcome,
      confidence,
      source: "review",
      ...(confidenceBefore!==null?{confidenceBefore}:{}),
      at: timestamp,
      nextReviewAt: schedule.nextReviewAt,
      reviewLevel: schedule.level,
    });
    setRecall("");
    setRevealed(false); setConfidenceBefore(null);
    setSessionReviewedIds((previousIds) => [...previousIds, selected.id]);
    setSelectedId(null);
  };

  if (isLoading) {
    return (
      <div className="review-page">
        <div className="content-card"><p>Building your review queue…</p></div>
      </div>
    );
  }

  const totalDue = dueConcepts.length;
  const sessionComplete = !selected && sessionReviewedIds.length > 0;
  const restartSession = () => {
    setSessionReviewedIds([]);
    setSelectedId(null);
    setRecall("");
    setRevealed(false); setConfidenceBefore(null);
  };
  const reviewedConcepts = concepts.filter((concept) => reviewState[concept.id]?.lastReviewedAt).length;
  const mastery = getMastery();
  const learnedConcepts = concepts.filter((concept) => masteryPercent(mastery[concept.id]) >= 70).length;
  const nextAction = selected ? getAdaptiveAction(mastery[selected.id]) : null;
  const selectedCalibrationGap = selected ? observedCalibrationGap(mastery[selected.id]) : null;
  const selectedEvidence = selected ? averageEvidence(mastery[selected.id]) : 0;

  return (
    <div className="review-page">
      <div className="review-v2-header">
        <div>
          <p className="eyebrow">STUDYVAULT / REVIEW</p>
          <h1>Remember what <em>you learn.</em></h1>
          <p className="review-v2-subtitle">
            StudyVault turns long notes into small, retrievable concepts. Recall first, get feedback second,
            then revisit the same concept after a delay.
          </p>
          <div className="review-mode-switch" role="tablist" aria-label="Review mode">
            <button
              type="button"
              className={questionMode === "recall" ? "active" : ""}
              onClick={() => { setQuestionMode("recall"); setRecall(""); setRevealed(false); setConfidenceBefore(null); }}
              role="tab"
              aria-selected={questionMode === "recall"}
            >
              Active recall
            </button>
            <button
              type="button"
              className={questionMode === "questions" ? "active" : ""}
              onClick={() => { setQuestionMode("questions"); setRecall(""); setRevealed(false); setConfidenceBefore(null); }}
              role="tab"
              aria-selected={questionMode === "questions"}
            >
              Questions
            </button>
          </div>
        </div>

        <div className="review-v2-stats">
          <div><strong>{totalDue}</strong><span>due or new</span></div>
          <div><strong>{reviewedConcepts}</strong><span>reviewed</span></div>
          <div><strong>{learnedConcepts}</strong><span>well practiced</span></div>
        </div>
      </div>

      {saveIssue&&<p role="alert" className="ap-alert">{saveIssue}</p>}
      <section className="review-selection" aria-label="Choose review topics">
        <div className="review-selection-heading">
          <div>
            <span className="review-selection-kicker"><SlidersHorizontal size={14} /> SESSION SETUP</span>
            <h2>{plannedConceptIds ? "Planned recall session" : "What do you want to review?"}</h2>
            <p>{plannedConceptIds ? "Review only the selected concepts. Your actual ratings will update learning analytics and the planner." : "Choose a subject and focus. Your existing review history and spacing schedule stay intact."}</p>
          </div>
          <span className="review-selection-count"><BookOpen size={15} /> {sessionReviewedIds.length} done · {availableConcepts.length} remaining</span>
        </div>
        {plannedConceptIds ? <button type="button" className="review-v2-reveal" onClick={onBackToPlanner}>Back to {plannedReturnLabel} <ChevronRight size={16}/></button> : <div className="review-selection-controls">
          <label><span>Review mode</span>
            <select value={reviewMode} onChange={(event) => { setRevisionActive(false); setReviewMode(event.target.value as "custom" | "due" | "smart"); setConceptFilter("all"); setSelectedId(null); setRecall(""); setRevealed(false); setConfidenceBefore(null); setSessionReviewedIds([]); }}>
              <option value="custom">My topics</option><option value="due">Due for review</option><option value="smart">Smart review</option>
            </select>
          </label>
          <label><span>Subject</span>
            <select value={subjectFilter} onChange={(event) => { setRevisionActive(false); setSubjectFilter(event.target.value); setSelectedId(null); setRecall(""); setRevealed(false); setConfidenceBefore(null); setSessionReviewedIds([]); }}>
              <option value="all">All subjects</option>
              {subjects.map((subject) => <option key={subject.id} value={String(subject.id)}>{subject.name}</option>)}
            </select>
          </label>
          <label><span>Concepts</span>
            <select value={conceptFilter} onChange={(event) => { setRevisionActive(false); setConceptFilter(event.target.value as "weak" | "all" | "new"); setSelectedId(null); setRecall(""); setRevealed(false); setConfidenceBefore(null); setSessionReviewedIds([]); }}>
              <option value="weak">Weak / missed</option><option value="all">All concepts</option><option value="new">Not reviewed yet</option>
            </select>
          </label>
          <label><span>Session size</span>
            <select value={sessionSize} onChange={(event) => { setRevisionActive(false); setSessionSize(event.target.value); setSelectedId(null); setRecall(""); setRevealed(false); setConfidenceBefore(null); setSessionReviewedIds([]); }}>
              <option value="5">5 concepts</option><option value="10">10 concepts</option><option value="20">20 concepts</option><option value="all">All matching</option>
            </select>
          </label>
        </div>}
        {availableConcepts.length === 0 && !sessionComplete && <p className="review-selection-empty">{plannedConceptIds ? "The planned concepts are unavailable. Return to the planner and refresh the plan." : "No concepts match these filters. Try another subject, or select “My topics” for extra practice."}</p>}
      </section>

      {!plannedConceptIds && revisionEntries.some((entry) => now - entry.reviewedAt < 24 * 60 * 60 * 1000) && (
        <section className="review-revision-checkpoint" aria-label="Revision checkpoint">
          <div className="review-revision-icon"><RefreshCw size={19} /></div>
          <div className="review-revision-copy">
            <span className="review-revision-kicker">REVISION CHECKPOINT</span>
            <h2>Before you move on, revisit what you studied.</h2>
            <p>Your recent session is saved on this device. Refresh the important ideas, then try recalling them without looking.</p>
            <div className="review-revision-keypoints">
              {revisionEntries.filter((entry) => now - entry.reviewedAt < 24 * 60 * 60 * 1000).slice(-3).reverse().map((entry) => (
                <div key={entry.conceptId}><Lightbulb size={14} /><span><strong>{entry.title}</strong><small>{entry.answer.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ").slice(0, 180)}{entry.answer.length > 180 ? "…" : ""}</small></span></div>
              ))}
            </div>
          </div>
          <button type="button" className="review-revision-start" onClick={() => {
            setRevisionActive(true); setReviewMode("custom"); setSubjectFilter("all"); setConceptFilter("all"); setSessionSize("all");
            setSessionReviewedIds([]); setSelectedId(null); setRecall(""); setRevealed(false); setConfidenceBefore(null);
          }}>Start revision <ChevronRight size={15} /></button>
        </section>
      )}
      <div className="review-v2-layout">
        <section className="review-v2-main">
          {!selected ? (
            <div className="review-v2-empty">
              <div className="review-v2-empty-icon"><CheckCircle2 size={26} /></div>
              <h2>{sessionComplete ? "Session complete." : concepts.length ? "You're ready for your next session." : "Your review system is ready"}</h2>
              <p>
                {sessionComplete
                  ? `You practised ${sessionReviewedIds.length} concept${sessionReviewedIds.length === 1 ? "" : "s"}. Your next reviews are scheduled.`
                  : concepts.length
                    ? "No concepts match the current selection. Choose another subject or switch to My topics for extra practice."
                    : "Create an active note first. StudyVault will automatically turn its sections into reviewable concepts."}
              </p>
              {sessionComplete && <button type="button" className="review-v2-reveal" onClick={plannedConceptIds ? onBackToPlanner : restartSession}>{plannedConceptIds ? "Return to "+plannedReturnLabel : "Start another session"} <ChevronRight size={16} /></button>}
            </div>
          ) : (
            <>
              <div className="review-v2-topline">
                <div className="review-v2-source">
                  <span className="review-v2-source-label">FROM NOTE</span>
                  <strong>{selected.noteTitle}</strong>
                </div>
                <div className="review-v2-progress">
                  Reviewed {sessionReviewedIds.length} this session · {availableConcepts.length} queued · {selected.index}/{selected.totalInNote} in note
                </div>
              </div>

              <div className="review-v2-concept">
                <div className="review-v2-kicker"><Target size={15} /> Active recall</div>
                <h2>{selected.title}</h2>

                <div className="review-v2-meta">
                  {selected.subjectName && <span>{selected.subjectName}</span>}
                  {selected.tags.slice(0, 4).map((tag) => <span key={tag}>#{tag}</span>)}
                  {currentState && <span>Streak {currentState.streak}</span>}
                  {mastery[selected.id] && <span>Practice score {masteryPercent(mastery[selected.id])}%</span>}
                  {selectedCalibrationGap!==null && Math.abs(selectedCalibrationGap)>=15 && <span>Pre-feedback confidence gap {selectedCalibrationGap>0?"+":""}{selectedCalibrationGap} pp</span>}
                  {mastery[selected.id] && selectedEvidence > 0 && <span>Evidence {selectedEvidence}%</span>}
                </div>

                {nextAction && (
                  <div className="review-v2-next-action">
                    <div>
                      <span className="review-v2-next-action-kicker">ADAPTIVE NEXT STEP</span>
                      <strong>{nextAction.label}</strong>
                      <p>{nextAction.reason}</p>
                    </div>
                    <span className="review-v2-next-action-dimension">{nextAction.dimension}</span>
                  </div>
                )}

                <div className="review-v2-question">
                  <strong>
                    {questionMode === "questions" ? adaptivePrompt : selected.prompt}
                  </strong>
                  <p>
                    {questionMode === "questions"
                      ? "Answer from memory. Start with the definition or core idea, then add key points, steps, relationships, or an example."
                      : "Try to reconstruct the idea from memory. Don't copy the note and don't worry about exact wording."}
                  </p>
                </div>

                <textarea
                  className="review-v2-recall"
                  value={recall}
                  onChange={(event) => { setSelectedId(selected.id); setRecall(event.target.value); setConfidenceBefore(null); }}
                  placeholder="Write what you can explain from memory…"
                  aria-label="Active recall answer"
                  disabled={revealed}
                />


                {!revealed&&<label className="analytics-confidence"><span>Expected answer quality before feedback (optional)</span><select aria-label="Pre-feedback review confidence" value={confidenceBefore??""} onChange={e=>{setSelectedId(selected.id);setConfidenceBefore(e.target.value===""?null:Number(e.target.value));}}><option value="">Skip confidence</option>{[0,25,50,75,100].map(n=><option key={n} value={n}>{n}%</option>)}</select><small>Estimate how much of the key answer you recalled. This does not change the schedule.</small></label>}
                <div className="review-v2-controls">
                  <button
                    type="button"
                    className="review-v2-reveal"
                    onClick={reveal}
                    disabled={!recall.trim() || revealed}
                  >
                    {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
                    {revealed ? "Reference shown" : "Reveal reference"}
                  </button>
                  {!revealed && !recall.trim() && <button type="button" className="review-v2-reveal" onClick={revealForgotten}>I can't recall</button>}

                  <span className="review-v2-rule">
                    <Clock3 size={14} />
                    Recall before feedback
                  </span>
                </div>
              </div>

              {revealed && (
                <div className="review-v2-compare">
                  <div className="review-v2-panel your-memory">
                    <div className="review-v2-panel-heading">
                      <span>YOUR RECALL</span>
                      <strong>{recall.trim().split(/\s+/).filter(Boolean).length} words</strong>
                    </div>
                    <p>{recall.trim() || "No recall yet. Compare the reference, then select Again to schedule another attempt."}</p>
                  </div>

                  <div className="review-v2-panel reference">
                    <div className="review-v2-panel-heading">
                      <span>REFERENCE FOR THIS CONCEPT</span>
                      <strong>Not the whole note</strong>
                    </div>
                    <p>{selected.answer}</p>
                  </div>
                </div>
              )}

              <div className="review-v2-rating">
                <div>
                  <strong>How well did you retrieve it?</strong>
                  <span>Rate your memory, not your writing quality.</span>
                </div>
                <div className="review-v2-rating-buttons">
                  <button type="button" disabled={!revealed} onClick={() => rate("again")} aria-label="Again: I could not recall the idea; review it again soon">
                    <span>Again</span><small>Forgot it · {formatInterval(getReviewRatingPlan("again", currentState, now).interval)}</small>
                  </button>
                  <button type="button" disabled={!revealed || !recall.trim()} onClick={() => rate("hard")} aria-label="Hard: I recalled only part of the idea or needed significant effort">
                    <span>Hard</span><small>Struggled · {formatInterval(getReviewRatingPlan("hard", currentState, now).interval)}</small>
                  </button>
                  <button type="button" className="good" disabled={!revealed || !recall.trim()} onClick={() => rate("good")} aria-label="Good: I recalled the main idea correctly">
                    <span>Good</span><small>Recalled it · {formatInterval(getReviewRatingPlan("good", currentState, now).interval)}</small>
                  </button>
                  <button type="button" disabled={!revealed || !recall.trim()} onClick={() => rate("easy")} aria-label="Easy: I recalled it clearly and confidently">
                    <span>Easy</span><small>Clear recall · {formatInterval(getReviewRatingPlan("easy", currentState, now).interval)}</small>
                  </button>
                </div>
              </div>

              <div className="review-v2-next">
                <Sparkles size={15} />
                <span>Next: another concept. The queue keeps long notes broken into manageable retrieval targets.</span>
                <ChevronRight size={15} />
              </div>
            </>
          )}
        </section>

        <aside className="review-v2-sidebar">
          <div className="review-v2-side-card">
            <h3><BrainCircuit size={17} /> Why this design</h3>
            <p>
              Retrieval practice is one of the strongest-supported learning techniques. A 2021 review
              coded 50 real classroom experiments (5,374 learners), with 57% showing medium or large
              retrieval benefits. A 2017 meta-analysis of 118 articles and 15,427 participants also found
              practice testing beneficial versus non-testing conditions.
            </p>
          </div>

          <div className="review-v2-side-card">
            <h3><RotateCcw size={17} /> Feedback matters</h3>
            <p>
              You don't just reveal an answer. You compare your recall with a focused reference excerpt.
              Recent meta-analytic work found the retrieval advantage was stronger when corrective feedback
              was provided.
            </p>
          </div>

          <div className="review-v2-side-card">
            <h3><Clock3 size={17} /> Spaced, not crammed</h3>
            <p className="review-v2-small">The interval shown on each rating button is the actual next interval for this concept. It is based on your previous review level and current rating, using a simple scheduling heuristic rather than a validated prediction of memory.</p>
          </div>

          <div className="review-v2-side-card review-v2-principles">
            <h3><Target size={17} /> The rule</h3>
            <ol>
              <li>Recall without looking.</li>
              <li>Compare with the focused reference.</li>
              <li>Notice what you missed.</li>
              <li>Rate honestly.</li>
              <li>Return after spacing.</li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
