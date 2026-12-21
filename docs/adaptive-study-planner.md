# Adaptive Study Planner

The planner links existing notes, review schedules, practice history, subjects, exam goals, the recurring timetable, and study logs. It is deliberately deterministic and explainable, not a black-box AI grade predictor.

## Research basis

- [Dunlosky et al. (2013), Improving Students' Learning With Effective Learning Techniques](https://pubmed.ncbi.nlm.nih.gov/26173288/): practice testing and distributed practice have broad utility. Give previously scheduled retrieval a place in the daily plan, before newly introduced material.
- [Roediger and Karpicke (2006), Test-enhanced learning](https://pubmed.ncbi.nlm.nih.gov/16507066/): retrieval practice improves later retention relative to repeated restudy in the reported experiments. Start a real recall session from the planner and let the existing Review rating flow collect the result.
- [Cepeda et al. (2008), Spacing effects in learning](https://pubmed.ncbi.nlm.nih.gov/19076480/): appropriate gaps depend on retention intervals. Use the existing timestamped Review schedule rather than imposing the planner's own repetition intervals.
- [Theobald (2021), self-regulated learning interventions](https://doi.org/10.1016/j.cedpsych.2021.101976): planning, monitoring, and adaptation are important self-regulated learning skills. Connect explicit targets and evidence to a revision of the next plan.

These sources motivate the learning loop. They do **not** establish that the exact allocation rules, five-minute review cost, default eight new concepts, or 40% review reservation maximize outcomes. Those are transparent initial product heuristics.

## How to use

1. Open Study Planner from Dashboard, sidebar, or floating toolbar. Configure recurring time by weekday, 15/25/50-minute block size, 7/14-day preview, and optional saved-timetable cap. Adjust the allowance for any individual day without changing your weekly routine.
2. Add exam goals with a subject, deadline, estimated focused preparation minutes, difficulty, and a self-rated preparation level. Study goal estimates and recall work are separate.
3. Review the rolling day-level plan. Scheduled retrieval is protected, then deadline-constrained preparation is allocated, then remaining due reviews and a capped amount of new recall. Priority uses available capacity, deadlines, difficulty, self-rating and recorded practice evidence. No exam preparation is scheduled on or after its exam date.
4. Start a retrieval block: Review receives the exact concept IDs. Honest ratings update the existing schedule and learning events. The next plan is recalculated from them. No review is automatically marked successful.
5. Use the subject and Focus Cockpit links to study, then log your own actual minutes. Completed log minutes reduce both available budget and estimated goal workload. The app does not infer exam progress from timer time or claim those self-reports are mastery.
6. Save today's exam-work target to track intended vs later logged minutes. Defer a goal off today or adjust today's budget. Unlogged work stays in the remaining estimate and is redistributed where possible; explicit prior targets show unlogged time rather than accusing students of missed work.

## Reliability and limitations

- Account-bound localStorage key `studyvault-adaptive-planner-v1` is portable in the existing backup format. Invalid data fails closed rather than silently replacing a previous plan. Planner settings, goals, review and learning events are not yet automatically cloud-synced.
- Calendar arithmetic is local-day based; no wall-clock appointment scheduling, time-zone migration or actual optimization solver. A future review may be previewed on its due calendar day; future intervals are not invented for unfinished reviews. Planned concept IDs retain the existing positional IDs, so materially editing a note can alter that mapping.
- Review allowance is estimated at five minutes per current note concept attempt; goal study time is self-reported. No grade prediction, no measured time attributed to reviews, no guarantee of workload completion or learning benefit. Default daily budgets and priorities are editable planning choices.
- The timetable cap uses the union of recurring saved study windows minus overlapping non-study commitments. A missing saved timetable uses recurring configured availability; an explicit empty timetable has zero time. No event start times are proposed.
- Capacity warnings account for shared earlier-deadline workload, today-recorded study and review allocations in the preview. They are estimates, not a proven feasible schedule. A rolling window can leave legitimate distant exam work outside the preview; the UI distinguishes that from a capacity warning.
- Future work: validated learning-scheduler migration, stable concept IDs, syllabus/chapter tasks, adaptive measured durations, direct Focus Cockpit goal-linked timer completion, real-calendar integration, and field-tested efficacy.

The inherited cloud protocol remains a draft with unapplied SQL. Do not deploy the cumulative branch until its staging rollout gate is satisfied.
