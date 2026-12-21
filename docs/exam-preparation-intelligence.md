# Exam preparation intelligence

## Learning research
- Adesope, Trevisan & Sundararajan (2017), [Rethinking the Use of Tests: A Meta-Analysis of Practice Testing](https://doi.org/10.3102/0034654316689306): practice testing can support learning compared with restudying.
- Butler & Roediger (2008), [Feedback enhances the positive effects and reduces the negative effects of multiple-choice testing](https://doi.org/10.3758/MC.36.3.604): corrective feedback matters, especially for misleading distractors.
- Pan & Rickard (2018), [Transfer of test-enhanced learning: Meta-analytic review and synthesis](https://doi.org/10.1037/bul0000151): retrieval can transfer to new tasks but depends on conditions.
- Agarwal, Nunes & Blunt (2021), [Retrieval practice consistently benefits student learning](https://doi.org/10.1007/s10648-021-09595-9): classroom evidence supports retrieval practice across settings.

The design distinguishes a practice experience (attempt, reveal feedback, reflect, retry) from a mock (timed independent performance, then feedback).

## Workflow
- Build syllabus topics grouped by course and chapter, link notes and resources, mark coverage. Coverage is a self-reported checklist, not mastery.
- Enter original or licensed questions, source references and previous-year paper year/label. Single-correct MCQs support configurable positive marks and deduction; written questions use a user-provided reference/rubric. Validate JSON batches before committing.
- Practice prioritizes previously missed versions before new questions. Mock sessions shuffle matching questions, hide feedback within the session until submission and must be timed. Untimed practice is also available.
- Answers, flags, position and question-version snapshots are saved together. Timers use an absolute local-device deadline; expiration prevents further edits and submits saved answers when Exam Prep is open (or upon reopening). History records timeout vs manual submission.
- Objective scores preserve the original points and answer key. Written responses are self-rated correct/partial/incorrect; they never inflate MCQ points. Results show blanks and ungraded written answers separately.
- Mistakes are based on the latest submitted outcome of each question version. A correct retry clears that version. Old or deleted questions remain retryable as historical snapshots, separate from current-version syllabus analytics.
- Planner reads current-question signals: latest answered MCQ accuracy, bounded retry count and a recommended topic. This adjusts existing goal priorities, not time budgets or predictions of exam grades. A missing/corrupt exam state does not block the other planner evidence.

## Data and limits
Saved as a versioned, account-scoped portable local workspace key. Writes validate the entire state and reject stale revision or malformed data. No cross-device sync for this local-only feature; use existing backup/export for portability. Local storage quota can constrain very large banks/histories; failed saves leave the previous state intact and show an error. No official PYQ content is supplied, verified or scraped. No automated grading, OCR, exam-grade forecasting or proctoring; the device clock can be changed and answers remain locally inspectable. Do not treat practice accuracy or syllabus coverage as a guaranteed exam result.
