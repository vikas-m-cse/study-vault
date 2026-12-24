# StudyVault product research and engineering roadmap

**Product principle:** StudyVault is a private, student-owned learning workspace. The goal is not to maximize study time, stored notes, or generated flashcards; it is to make durable learning easier to achieve and verify.

## Evidence and product implications

| Research | What StudyVault should do |
|---|---|
| [Dunlosky et al. (2013), Effective Learning Techniques](https://doi.org/10.1177/1529100612453266) | Default to retrieval and distributed practice; use explanations and interleaving where the task suits them. Treat highlighting and summaries as preparation, not proof of learning. |
| [Agarwal, Nunes & Blunt (2021), classroom retrieval review](https://eric.ed.gov/?id=EJ1319572) | Make a genuine attempt before the answer, allow honest failure, provide corrective source feedback, and return to missed knowledge. The review covered 50 experiments; 57% of effect sizes were medium or large. |
| [Kang et al. (2025), applied distributed practice](https://pmc.ncbi.nlm.nih.gov/articles/PMC12189222/) | Prioritize scheduled, manageable review sessions over arbitrary daily repetition. Reported pooled effect d=0.54 (95% CI 0.31–0.77) versus massed practice. This is evidence for spacing, not for any exact interval algorithm. |
| [Theobald (2021), self-regulated learning training](https://doi.org/10.1016/j.cedpsych.2021.101976) | Close the planning → action → feedback → reflection loop. Support achievable plans, feedback, and adaptation, rather than a time-spent leaderboard. |
| [Kleppmann et al. (2019), local-first software](https://www.inkandswitch.com/essay/local-first/) | Make the device usable offline, support export and recovery, and keep account ownership explicit. |
| [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [storage access control](https://supabase.com/docs/guides/storage/security/access-control) | Enforce account authorization at the database and private-storage boundary, test it using distinct accounts, and never trust frontend filtering alone. |

Research findings are population-level evidence, not guarantees that StudyVault improves any individual's grades. Review scores are heuristic signals until evaluated with delayed learning measurements.

## What excellent learning products teach us

These are feature benchmarks, not an instruction to copy another product's interface.

| Product | Best capability to benchmark | StudyVault direction |
|---|---|---|
| [Anki](https://faqs.ankiweb.net/what-spaced-repetition-algorithm) | Adaptive spaced scheduling and retained review history (FSRS) | Stable concept identities, explicit ratings and review events, predictable workload; evaluate FSRS integration and migration against the existing history. |
| [RemNote](https://help.remnote.com/en/articles/6690975-learning-from-pdfs-and-files-with-the-remnote-reader) | Notes, documents, annotations, and source-linked review material | Capture a selection in a resource once, then link it to a concept, note and review card; editable practice content. |
| [Obsidian](https://obsidian.md/help/plugins/graph) | Knowledge connections and navigable backlinks | Add explicit and suggested concept links, understandable local neighbourhoods, and navigable connections without forcing a complex graph. |
| [NotebookLM](https://blog.google/innovation-and-ai/models-and-research/google-labs/notebooklm-student-features/) | Source-grounded explanations and practice | Every generated fact or practice answer should point to its supporting material. Permit edits, disclose uncertainty and never present ungrounded generation as evidence. |

## Roadmap, ordered by dependency and impact

**Adaptive Planner milestone:** [implemented planning engine, research rationale, and limits](adaptive-study-planner.md). Exam goals, workload forecasts, day-level availability, study logging, and Review integration are now in the cumulative candidate.

| Priority | Experience | Acceptance criteria |
|---|---|---|
| P0 | **Learning loop** | Review and Progress count identical concepts; scheduled concepts remain visible; finite sessions end; failed recall can be recorded; actual next intervals are shown; historical data still loads. This first milestone is implemented in the accompanying change. |
| P0 | **Trust, offline and sync** | Account-scoped IndexedDB/local storage and explicit legacy recovery are implemented in the account-safe workspace release candidate ([details](account-safe-workspace.md)); remaining: RLS and storage-policy tests with two users; no stale writes silently replacing newer edits; visible queued/synced/conflict states; resumable attachments and full learning-history sync; offline launch and recovery tests. |
| P1 | **Knowledge model and notes** | Stable concept identifiers survive notes being reordered/edited; sources and linked concepts have versioned identities; linked references and backlinks work; editor supports mathematics, tables, code, diagrams, accessible keyboard interaction and autosave recovery. |
| P1 | **Resource library** | Accessible document viewer, PDF highlights and annotations with page-level references, document text indexing, deduplication, import/export and knowledge links. Search returns actionable hits quickly, with subject/folder/tag filters. |
| P1 | **Review and study tools** | Editable flashcards and question sets saved independently of notes, user-reviewed generation, question-type variety, real evidence and confidence collected separately, validated scheduler migration, exam-aware review workload, source references, and safe retry after an incorrect attempt. |
| P1 | **Dashboard and Progress** | Actionable next study task, due/new/overdue split, topic and syllabus coverage, accurate practice history, evidence quality and delayed retention metrics. No unvalidated mastery/readiness claims. |
| P2 | **Exam preparation** | Exam dates, syllabus/chapter outcomes, question bank, timed practice and mock tests, mistakes notebook, targeted remediation and realistic workload. Readiness estimates distinguish practice performance from predicted grades. |
| P2 | **Timetable and Focus Cockpit** | Recurring and one-off commitments, conflict detection, rescheduling, subject/resource links, exam priorities and review integration; resilient timers on backgrounding; accessible floating controls and useful reflections. |
| P2 | **Source-grounded AI** | Server-side provider integration with explicit consent, cost controls and streaming; retrieval constrained to chosen sources; citations, uncertainty, editable outputs, and evaluation of hallucinations. Local study features stay usable without AI. |
| P2 | **Premium experience** | Original visual system, mobile-first responsive layouts, fast keyboard navigation, accessible focus and contrast, reduced-motion support, onboarding and clear empty/error/offline states. Validate real viewport layouts. |
| P3 | **Release and learning validation** | Build/lint/unit/integration/end-to-end tests, data-migration and recovery rehearsals, performance budgets, privacy review, monitored errors, and opt-in evaluation of delayed recall with representative students. |

### Known risks to address before a broad production release

- The account-safe workspace candidate partitions new local data by account. Legacy shared storage is retained for explicit recovery. Rehearse real account switching and migration before release; no browser-local namespace can protect against device-level access or malicious same-origin code.
- Sync currently uploads selected collection types and supports manual merge/restore. It must not be described as full bidirectional conflict-safe synchronization until this is tested and implemented. Learning state and focus history need account-scoped persistence.
- Positional concept IDs are intentionally retained for compatibility in the first milestone, but editing the ordering of sections can reassign history to different content. A stable concept model and migration are needed.
- The current review scheduler and mastery figures are heuristic. Validate scheduling, feedback, calibration, and actual retention before making learning performance claims.
- Rule-based text transformations must not be marketed as a reliable AI tutor or automatic grade predictor.

## Engineering quality gates

1. Preserve data and avoid introducing hidden account sharing.
2. Write regression tests for each behavior, plus end-to-end tests for the main student workflow.
3. Before a release, run build, lint and the full test suite; verify a browser preview using test data.
4. Measure real outcomes, not vanity metrics: success completing a study task, recovery after interruption, zero silent data loss, review workload, usability and delayed retrieval performance.
5. Keep the experience original; add features only when they advance the learning loop.


### Exam preparation intelligence (implemented in cumulative draft)

Versioned syllabus/question bank, retrieval practice, timed mock exams, immutable results, mistake retries and evidence-driven planner topic recommendations. See [exam preparation design](exam-preparation-intelligence.md) for research and scope limits.


### Intelligent knowledge foundation (implemented in cumulative draft)

Content-versioned review identity, explicit legacy recovery, directed note connections/backlinks, accessible focused knowledge map and local weighted passage retrieval. See [design and migration](intelligent-knowledge-system.md). Embeddings and source-grounded generative assistance remain separate milestones.


### Document intelligence (implemented in cumulative draft)

Local PDF.js reader, page-level annotations, revision-verified PDF search, quote-anchored references and passage-to-note/question learning workflows. See [design and limits](document-intelligence.md). OCR, complex-PDF browser acceptance, cross-device annotation sync and semantic retrieval remain separate work.


### Source-grounded study assistant (cumulative draft)

Private scoped lexical evidence retrieval, explicit approval of exact source snippets, guarded OpenAI Responses adapter, validated quotation provenance, conservative durable quotas, and reviewed draft note saving. External generation remains disabled until staged configuration and approval. See [design and rollout checklist](source-grounded-assistant.md). Evidence entailment evaluation, semantic retrieval, streaming, real-provider acceptance and representative student validation remain open.
