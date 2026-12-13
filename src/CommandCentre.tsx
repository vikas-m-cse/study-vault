import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowRight, BookOpen, BrainCircuit, CalendarClock, CheckCircle2,
  Clock3, Flame, Plus, Sparkles, Target, TrendingUp, Zap,
} from "lucide-react";
import type { Resource } from "./types/resource";
import type { Subject } from "./Subjects";
import "./nexus-command-centre.css";
import { getMastery, learningPriority, masteryPercent } from "./services/learningCore";
import { buildAdaptivePlan } from "./services/adaptivePlanner";
import { getAllNotes } from "./services/noteStorage";

type Props = {
  resources: Resource[];
  subjects: Subject[];
  onAddResource: () => void;
  onOpenReview: (noteId?: string) => void;
  onOpenTimetable: () => void;
  onOpenFocus: () => void;
};

type PlannerBlock = {
  id: string;
  title: string;
  start: string;
  end: string;
  category: "class" | "study" | "break" | "meal" | "personal";
  days: "everyday" | "weekdays" | "weekend";
  subjectId?: number;
};
type MasteryMap = ReturnType<typeof getMastery>;

const PLAN_KEY = "studyvault-daily-timetable-v1";
const COMPLETION_KEY = "studyvault-timetable-completions-v1";
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const minutes = (time: string) => {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
};
const formatTime = (time: string) => {
  const [hours, mins] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, mins, 0, 0);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};
const appliesToday = (block: PlannerBlock, day: number) =>
  block.days === "everyday" ||
  (block.days === "weekdays" && day >= 1 && day <= 5) ||
  (block.days === "weekend" && (day === 0 || day === 6));

function readPlan(): PlannerBlock[] {
  try {
    const raw = localStorage.getItem(PLAN_KEY);
    return raw ? JSON.parse(raw) as PlannerBlock[] : [];
  } catch { return []; }
}
function readCompletions(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(COMPLETION_KEY);
    return raw ? JSON.parse(raw) as Record<string, string[]> : {};
  } catch { return {}; }
}

export default function CommandCentre({
  resources, subjects, onAddResource, onOpenReview, onOpenTimetable, onOpenFocus,
}: Props) {
  const [now, setNow] = useState(() => new Date());
  const [blocks, setBlocks] = useState<PlannerBlock[]>(readPlan);
  const [completions, setCompletions] = useState(readCompletions);
  const [mastery, setMastery] = useState<MasteryMap>(getMastery);
  const [noteDetails, setNoteDetails] = useState<Record<string, { title: string; subjectId?: number }>>({});

  useEffect(() => {
    let active = true;
    getAllNotes().then((notes) => {
      if (active) setNoteDetails(Object.fromEntries(notes.map((note) => [note.id, { title: note.title, subjectId: note.subjectId }])));
    }).catch(() => { /* Adaptive suggestions remain usable without note titles. */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const refresh = () => {
      setNow(new Date());
      setBlocks(readPlan());
      setCompletions(readCompletions());
      setMastery(getMastery());
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("storage", refresh);
    window.addEventListener("studyvault:learning-updated", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("studyvault:learning-updated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const today = dateKey(now);
  const dayBlocks = useMemo(
    () => blocks.filter((block) => appliesToday(block, now.getDay())).sort((a, b) => minutes(a.start) - minutes(b.start)),
    [blocks, now],
  );
  const doneIds = completions[today] ?? [];
  const completedCount = dayBlocks.filter((block) => doneIds.includes(block.id)).length;
  const completion = dayBlocks.length ? Math.round((completedCount / dayBlocks.length) * 100) : 0;
  const clockMinutes = now.getHours() * 60 + now.getMinutes();
  const currentBlock = dayBlocks.find((block) => !doneIds.includes(block.id) && minutes(block.start) <= clockMinutes && minutes(block.end) > clockMinutes);
  const nextBlock = dayBlocks.find((block) => !doneIds.includes(block.id) && minutes(block.start) > clockMinutes);
  const timeline = dayBlocks.filter((block) => !doneIds.includes(block.id) && minutes(block.end) > clockMinutes).slice(0, 3);

  const concepts = Object.values(mastery);
  const adaptiveSuggestions = useMemo(() => buildAdaptivePlan(mastery, now.getTime()), [mastery, now]);
  const dueConcepts = concepts.filter((concept) => !concept.nextReviewAt || concept.nextReviewAt <= now.getTime()).length;
  const averageMastery = concepts.length
    ? Math.round(concepts.reduce((sum, concept) => sum + masteryPercent(concept), 0) / concepts.length)
    : 0;
  const priorityConcept = Object.entries(mastery).sort((a, b) => learningPriority(b[1], now.getTime()) - learningPriority(a[1], now.getTime()))[0];
  const weakSignal = priorityConcept && learningPriority(priorityConcept[1], now.getTime()) >= 45;
  const missionTitle = currentBlock?.title
    ?? (dueConcepts > 0 ? "Clear your learning review queue" : nextBlock?.title ?? "Choose your next learning mission");
  const missionReason = currentBlock
    ? `You're in this block until ${formatTime(currentBlock.end)}. Stay with one outcome.`
    : dueConcepts > 0
      ? `${dueConcepts} concepts are new or ready for review. Retrieval practice is your highest-value next move.`
      : nextBlock
        ? `${nextBlock.title} begins at ${formatTime(nextBlock.start)}. Prepare the materials before it starts.`
        : "Add a learning goal or create a flexible block for the rest of your day.";
  const priorityLabel = weakSignal ? "Strengthen a weak concept" : dueConcepts > 0 ? "Review due concepts" : "Build your next learning session";
  const priorityReason = weakSignal
    ? "Your learning history points to a concept that needs attention."
    : dueConcepts > 0
      ? "Short retrieval sessions help keep knowledge available."
      : "Turn one subject into a small, finishable outcome.";

  return (
    <div className="nexus-page">
      <section className="nexus-hero">
        <div className="nexus-hero-glow" aria-hidden="true" />
        <div className="nexus-hero-copy">
          <div className="nexus-kicker"><span className="nexus-live-dot" /> STUDYVAULT / LEARNING OS <span>COMMAND CENTRE</span></div>
          <h1>Your day, <em>in motion.</em></h1>
          <p>A living workspace that connects what you plan, what you learn and what deserves your attention next.</p>
          <div className="nexus-hero-actions">
            <button className="nexus-primary" onClick={onOpenFocus}><Zap size={16} /> Enter focus mode <ArrowRight size={15} /></button>
            <button className="nexus-quiet-button" onClick={onOpenTimetable}>Adjust timeline <CalendarClock size={15} /></button>
          </div>
        </div>
        <div className="nexus-clock-panel">
          <span>LOCAL TIME · YOUR DAY</span>
          <strong>{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
          <small>{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</small>
          <div className="nexus-clock-status"><Activity size={13} /> Adaptive engine ready</div>
        </div>
      </section>

      <section className="nexus-metrics" aria-label="Learning overview">
        <article className="nexus-metric-card">
          <span className="nexus-metric-icon"><Target size={18} /></span>
          <div><small>DAY COMPLETION</small><strong>{completion}%</strong><span>{completedCount} of {dayBlocks.length} planned blocks</span></div>
          <div className="nexus-mini-progress"><i style={{ width: `${completion}%` }} /></div>
        </article>
        <article className="nexus-metric-card">
          <span className="nexus-metric-icon violet"><BrainCircuit size={18} /></span>
          <div><small>LEARNING MASTERY</small><strong>{averageMastery}%</strong><span>{concepts.length} tracked concepts</span></div>
          <div className="nexus-mini-progress violet"><i style={{ width: `${averageMastery}%` }} /></div>
        </article>
        <article className="nexus-metric-card">
          <span className="nexus-metric-icon amber"><Flame size={18} /></span>
          <div><small>REVIEW QUEUE</small><strong>{dueConcepts}</strong><span>New or due concepts</span></div>
          <button className="nexus-metric-link" onClick={() => onOpenReview()}>Open queue <ArrowRight size={13} /></button>
        </article>
        <article className="nexus-metric-card">
          <span className="nexus-metric-icon blue"><BookOpen size={18} /></span>
          <div><small>KNOWLEDGE VAULT</small><strong>{resources.length}</strong><span>{subjects.length} learning spaces</span></div>
          <button className="nexus-metric-link" onClick={onAddResource}>Add material <Plus size={13} /></button>
        </article>
      </section>

      <section className="nexus-main-grid">
        <article className="nexus-panel nexus-mission-panel">
          <div className="nexus-panel-heading"><div><span className="nexus-overline">01 / PRIORITY SIGNAL</span><h2>Today's mission</h2></div><span className="nexus-pulse-tag"><Sparkles size={13} /> LIVE</span></div>
          <div className="nexus-mission-card">
            <span className="nexus-mission-label">{currentBlock ? "IN PROGRESS" : "RECOMMENDED NEXT"}</span>
            <h3>{missionTitle}</h3>
            <p>{missionReason}</p>
            <div className="nexus-mission-footer">
              <span><Clock3 size={14} /> {currentBlock ? `Ends ${formatTime(currentBlock.end)}` : nextBlock ? `Next at ${formatTime(nextBlock.start)}` : "Flexible time"}</span>
              <button onClick={() => dueConcepts > 0 ? onOpenReview() : onOpenFocus()}>{dueConcepts > 0 ? "Start review" : "Start focus"} <ArrowRight size={14} /></button>
            </div>
          </div>
          <div className="nexus-recommendation">
            <span className="nexus-recommendation-icon"><Zap size={17} /></span>
            <div><small>ADAPTIVE RECOMMENDATION</small><strong>{priorityLabel}</strong><p>{priorityReason}</p></div>
            <button aria-label="Open recommended learning activity" onClick={() => onOpenReview()}><ArrowRight size={17} /></button>
          </div>
        </article>

        <article className="nexus-panel nexus-timeline-panel">
          <div className="nexus-panel-heading"><div><span className="nexus-overline">02 / YOUR FLOW</span><h2>What's next</h2></div><button className="nexus-text-action" onClick={onOpenTimetable}>Open timeline <ArrowRight size={14} /></button></div>
          {timeline.length ? (
            <div className="nexus-timeline">
              {timeline.map((block, index) => (
                <div className={`nexus-timeline-item ${index === 0 ? "next" : ""}`} key={block.id}>
                  <div className="nexus-timeline-time"><strong>{formatTime(block.start)}</strong><span>{formatTime(block.end)}</span></div>
                  <span className="nexus-timeline-rail"><i /></span>
                  <div className="nexus-timeline-copy"><strong>{block.title}</strong><small>{block.category === "study" ? "Focused learning" : block.category.replace(/^./, (letter) => letter.toUpperCase())}{block.subjectId ? ` · ${subjects.find((subject) => subject.id === block.subjectId)?.name ?? "Subject"}` : ""}</small></div>
                  {index === 0 && <span className="nexus-next-tag">NEXT</span>}
                </div>
              ))}
            </div>
          ) : (
            <div className="nexus-empty-timeline"><CalendarClock size={23} /><strong>Your timeline is open.</strong><p>There are no upcoming blocks. Keep the day flexible or add a focus block.</p><button onClick={onOpenTimetable}>Shape my day <ArrowRight size={14} /></button></div>
          )}
          <div className="nexus-timeline-foot"><span><CheckCircle2 size={14} /> {completedCount} completed</span><span>{dayBlocks.length - completedCount} remaining</span></div>
        </article>
      </section>

      <section className="nexus-panel nexus-adaptive-panel">
        <div className="nexus-panel-heading">
          <div><span className="nexus-overline">03 / ADAPTIVE STUDY PLAN</span><h2>Your next best study sessions</h2></div>
          <span className="nexus-subject-count">Suggestions · You decide</span>
        </div>
        {adaptiveSuggestions.length ? (
          <div className="nexus-adaptive-list">
            {adaptiveSuggestions.map((suggestion) => {
              const note = noteDetails[suggestion.noteId];
              const subjectName = note?.subjectId === undefined ? undefined : subjects.find((subject) => subject.id === note.subjectId)?.name;
              return (
                <article className="nexus-adaptive-item" key={suggestion.conceptId}>
                  <div className="nexus-adaptive-main">
                    <span className="nexus-adaptive-status">{suggestion.status}</span>
                    <strong>{note?.title ?? "Learning concept"}</strong>
                    <span className="nexus-adaptive-action">{suggestion.action.label}{subjectName ? ` · ${subjectName}` : ""}</span>
                    <p>{suggestion.action.reason}</p>
                    <small>{suggestion.durationMinutes} min suggested · Priority {suggestion.priority}/100</small>
                  </div>
                  <button className="nexus-adaptive-start" onClick={() => onOpenReview(suggestion.noteId)}>Start session <ArrowRight size={14} /></button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="nexus-empty-learning">
            <BrainCircuit size={20} />
            <p>Review a note once to start building your adaptive study plan. StudyVault will use your recall, confidence and review history to suggest what to practise next.</p>
            <button className="nexus-panel-cta" onClick={() => onOpenReview()}>Open Review <ArrowRight size={14} /></button>
          </div>
        )}
        <p className="nexus-adaptive-footnote">These are explainable suggestions based on your learning history. Your timetable is never changed automatically.</p>
      </section>

      <section className="nexus-bottom-grid">
        <article className="nexus-panel nexus-next-panel">
          <div className="nexus-panel-heading"><div><span className="nexus-overline">03 / LEARNING SIGNAL</span><h2>Where to grow next</h2></div><TrendingUp size={18} /></div>
          {priorityConcept ? (
            <div className="nexus-weak-concept">
              <span className="nexus-concept-icon"><BrainCircuit size={19} /></span>
              <div><strong>{priorityConcept[0]}</strong><small>{weakSignal ? "Highest current learning priority" : "Your next opportunity to deepen mastery"}</small></div>
              <span className="nexus-priority-score">{learningPriority(priorityConcept[1], now.getTime())}<small>PRIORITY</small></span>
            </div>
          ) : (
            <div className="nexus-empty-learning"><BookOpen size={20} /><p>Start reviewing notes to build your learning intelligence profile.</p></div>
          )}
          <button className="nexus-panel-cta" onClick={() => onOpenReview()}>Continue learning <ArrowRight size={15} /></button>
        </article>
        <article className="nexus-panel nexus-subject-panel">
          <div className="nexus-panel-heading"><div><span className="nexus-overline">04 / YOUR LEARNING SPACES</span><h2>Active subjects</h2></div><span className="nexus-subject-count">{subjects.length} spaces</span></div>
          {subjects.length ? <div className="nexus-subject-list">{subjects.slice(0, 4).map((subject) => (
            <div className="nexus-subject-row" key={subject.id}><span className={`nexus-subject-dot ${subject.color}`} /><strong>{subject.name}</strong><span>{resources.filter((resource) => resource.subjectId === subject.id).length} items</span></div>
          ))}</div> : <p className="nexus-muted">Create a subject to organize your learning.</p>}
          <div className="nexus-subject-foot"><span><Sparkles size={13} /> Built around your learning history</span></div>
        </article>
      </section>
    </div>
  );
}
