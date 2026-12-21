# StudyVault

StudyVault is a local-first student knowledge workspace for collecting, organizing, searching, writing, and **actively reviewing** academic material.

## What makes this version different

StudyVault is being designed from learning-science evidence rather than from a generic notes-app feature checklist.

### Evidence-informed principles

- **Active recall first** — the Review workspace asks the student to reconstruct knowledge before revealing the note.
- **Spaced review** — review intervals expand after successful recalls instead of encouraging constant rereading.
- **Self-explanation** — students are prompted to explain ideas in their own words.
- **Structured organization** — subjects, folders, tags, notes, and resources make retrieval easier.
- **Useful dashboards** — progress should lead to a learning action, not become a vanity metric.
- **Local-first privacy** — core notes and resources remain in browser storage.

## Current stack

- React 19
- TypeScript
- Vite
- TipTap
- IndexedDB and localStorage
- Supabase Auth, database and storage
- Lucide React and Motion
- Vitest + Testing Library

## Current workspace

- Dashboard
- Subjects
- My Resources
- Notes
- Favourites
- **Review — active recall + spaced review**
- Progress and learning feedback
- Timetable
- Focus Cockpit and quick-access toolbar
- Local backup/restore and account-backed cloud persistence

## Product research and roadmap

See [the research-led product and engineering roadmap](docs/product-research-roadmap.md) for evidence, product benchmarks, priorities, known risks and acceptance criteria.

## Research direction

The product research is based on a broad evidence set spanning retrieval practice, spacing, self-regulated learning, learning analytics, digital information organization, concept mapping, note-taking, time management, and student-facing learning systems.

Important findings include:

- Retrieval practice consistently improves learning in applied classroom research; a 2021 review synthesized 50 experiments and found medium/large benefits in 57% of experiments.
- A 2025 meta-analysis of 44 studies found a small overall advantage for retrieval over several elaborative learning conditions, with feedback substantially increasing the benefit.
- A 2025 applied meta-analysis found distributed practice produced a moderate advantage over massed practice (d = 0.54).
- A 2021 meta-analysis of 49 university SRL-training studies found positive effects on academic performance (g = 0.37), metacognitive strategies (g = 0.40), resource-management strategies (g = 0.39), and motivation (g = 0.35).
- A 2026 meta-analysis of 31 studies involving 13,506 college students found a positive relationship between time management and learning outcomes (r = 0.25), while also highlighting high heterogeneity.
- Research on student-facing learning analytics warns that dashboards work best when they support learning decisions rather than merely displaying analytics.
- Digital-library research repeatedly shows that usefulness, task fit, navigation, and search quality strongly influence whether students actually use academic information systems.
- Note-taking research warns that fast transcription can encourage shallower processing; StudyVault therefore emphasizes recall and explanation instead of simply storing more text.

These findings are design inputs, not guarantees of individual grade improvement. StudyVault will be evaluated with real student usage and outcome data before making causal claims.

## Development

Install dependencies:

```bash
npm install
```

Configure Supabase using a copy of `.env.example` named `.env.local`. The current app requires an authenticated Supabase session to open its local workspace. Each account now has a separate browser database and study-settings namespace. Existing users can explicitly recover their previous local workspace without deleting the original. See [account-safe workspace and recovery](docs/account-safe-workspace.md) before upgrading; the draft offline shell supports previously cached sessions, and cross-device changes use explicit revision review.

Run locally:

```bash
npm run dev
```

Validate:

```bash
npm run lint
npm run test
npm run build
```

## Repository

The canonical repository is maintained on GitHub under the `main` branch.


## Learning transformation studio

StudyVault now includes a source-grounded **Study Tools** workspace inside Notes. From an editable note, students can transform the material into:

- Flashcards
- Retrieval / why / how / compare / application / teach-back questions
- Mnemonic hooks
- One-page quick revision
- A structured teach-back exercise

The transformation layer is intentionally source-grounded and local-first. It is designed as the first surface over the larger Learning Core: concepts → practice → feedback → mastery → adaptive review. Generated material is a study aid, not a claim that an automatic transformation is always correct.

- [Revision-aware synchronization proposal](docs/revision-aware-sync.md) — rollout gates, conflict handling, and remaining work.

- [Reviewed incoming synchronization](docs/reviewed-incoming-sync.md) — local recovery copies and exclusive review mode.

- [Adaptive Study Planner](docs/adaptive-study-planner.md) — exam-aware scheduling, review integration, user-controlled capacity and evidence limits.


### Exam preparation intelligence

Build syllabus topics and reusable question banks, practise with corrective feedback, take timed mock exams, review versioned results and retry mistakes. Current-question evidence informs the adaptive study planner without mixing objective marks and self-rated written responses. See [design and research](docs/exam-preparation-intelligence.md).


### Intelligent knowledge system

Versioned source identities prevent moved/edited note sections from inheriting unrelated review scores. Inspect and explicitly recover eligible legacy history; connect notes and backlinks, navigate focused maps and search actual note passages. See [architecture and migration](docs/intelligent-knowledge-system.md).


### Document intelligence

Read PDFs inside StudyVault, bookmark pages, capture highlighted source passages, search verified page text, and turn them into source-linked notes or written recall questions. Exact file fingerprints prevent citations and highlights from attaching to a changed document. See [document intelligence design, limits and privacy](docs/document-intelligence.md).


### Source-grounded Study Assistant

Pick local notes and indexed PDFs, find bounded passages, inspect exact source evidence, and optionally request a source-checked explanation, revision outline or written practice draft. External generation is disabled by default and requires a staged server bridge, configured secrets/budget and explicit consent per request. See [design, limitations and rollout checklist](docs/source-grounded-assistant.md).


### Offline, cross-device access and OCR

Prepare the application and document runtimes for offline use, monitor durable outgoing changes, compare learning-state checkpoints across devices, and search locally recognized English scans. [Architecture, privacy, rollout and limits](docs/offline-cross-device-ocr.md).


### Production release gate

See [production readiness and release checklist](docs/production-readiness.md). Security and recovery changes are staged for review; live migrations and deployment require a coordinated release. Use only browser-safe Supabase credentials; provider secrets stay server-side.
