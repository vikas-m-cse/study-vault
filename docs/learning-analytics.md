# Learning analytics and personalization

The Progress dashboard combines four independent, account-scoped, read-only evidence streams: review schedules and self-ratings, question-bank attempts, manually logged planner minutes, and focus timer history. It never predicts grades or claims to measure mastery directly.

## Design and interpretation

- **Review coverage:** current active note/concept identities, including recovered exact aliases. Overdue is before today's local date; due now is today's timestamp already reached. New, upcoming and unscheduled items are distinguished. Targeted sessions contain only the displayed IDs (up to five).
- **Delayed recall:** same concept, consecutive scheduled-review events at least 24 hours or 7 days apart. The preceding event may predate the selected period. Self-reported correct/partial/incorrect counts are visible; the descriptive score weights them 1 / 0.5 / 0. This is not an externally marked retention probability. Study-tool activity and old concept revisions are not pooled into this metric.
- **Adaptive planning:** overdue work first; within urgency, prioritize observed delayed misses and recent difficulties. Recent rating evidence uses the last five distinct local days within 30 days, so many repeats on the same day do not dominate. A missing record is not a zero score.
- **Confidence:** entered voluntarily after attempting recall or selecting an MCQ response, before feedback. It is locked once feedback is revealed and cleared if the response changes. Legacy scheduling confidence was inferred from post-feedback ratings and is excluded from calibration. Review self-ratings and objectively marked MCQs have separate comparisons. The aggregate comparison needs at least five pairs and each confidence band needs three; these conservative display thresholds are heuristics, not statistical significance. High-confidence mismatches suggest reviewing the explanation, not a diagnosis.
- **Exam evidence:** latest submitted response to each current question revision, filtered to the chosen period for accuracy. Objective MCQs and self-assessed written answers remain separate; coverage and retry counts use retained current-revision history. Old revisions remain historical. An untested item is not a wrong answer.
- **Study time:** manually logged goal minutes and focus timer sessions are shown separately because they may overlap. Focus history is not subject-attributed. Target adherence uses saved targets for completed days only; credit is capped per goal/day.
- **Privacy and robustness:** no external service or additional tracking. Existing scoped records are read in place, independent streams can fail without overwriting records. CSV export is local. No extra database migration or API key required.

## Research grounding

- Roediger & Karpicke (2006), [Test-enhanced learning: Taking memory tests improves long-term retention](https://doi.org/10.1111/j.1467-9280.2006.01693.x). Motivates separating retrieval at meaningful intervals from immediate repeats.
- Cepeda et al. (2006), [Distributed practice in verbal recall tasks: A review and quantitative synthesis](https://doi.org/10.1037/0033-2909.132.3.354). Supports spacing rather than counting only total repetitions.
- The analytics are descriptive feedback to support self-regulated decisions, not a proven causal improvement in student outcomes. Confidence comparisons use explicit, pre-feedback judgments rather than inferring beliefs from correctness.

## Limitations

Only retained local history is available (existing storage retention limits apply). The dashboard cannot observe study outside StudyVault, does not validate self-assessed recall/written answers, and does not infer subject attribution for timer sessions. Missing or insufficient evidence is shown as unavailable. Dates use local calendar days; delayed-review intervals use elapsed time. The priority rules are transparent heuristics, not a trained predictive model.
