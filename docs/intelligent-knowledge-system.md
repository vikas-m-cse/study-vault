# Intelligent knowledge system
## Research and design rationale
The [Yjs relative-position documentation](https://docs.yjs.dev/api/relative-positions) explains why index positions become invalid when content changes. StudyVault is not introducing Yjs or concurrent collaborative editing here; it applies the underlying identity principle to review evidence. [Nesbit & Adesope (2006)](https://doi.org/10.3102/00346543076003413) found knowledge/concept maps can support retention across learning contexts. A graph is an organizational aid, not proof of understanding.

## Content version identity
Review, Progress and Adaptive Planner share an exact extracted-source identity: note ID + SHA-256 over the heading and answer text (UTF-16BE code-unit encoding). Position, note title, tags and subject assignment are not part of the revision. Reordering unchanged sections retains evidence; changed content or changed source heading receives a fresh revision rather than falsely inheriting mastery. An identical chunk under the same heading is a single retrieval concept. Concept extraction still chunks headed sections/long text; changes to chunk boundaries can produce new revisions. Exact matching is intentionally conservative; it does not guess paraphrase equivalence.

Study Tools' generated missions and flashcards now use fingerprints of their displayed references/question-answer pairs, in a separate namespace from the scheduled Review system. Their heuristic practice evidence is not presented as Review mastery.

## Legacy history recovery
No source data is rewritten on migration. Existing positional history (schedule, mastery, events, saved recap answers) remains stored. The Knowledge > History recovery screen only offers an attachment when a saved recap answer exactly matches a unique current concept from the same note, with heading/title used to disambiguate identical answers. The student must explicitly confirm that the earlier attempts belong to that content. Prior positional history may already be mixed; it cannot be recovered automatically with certainty. No recap, changed answer, ambiguous match or already-practised target: keep it as unassigned historical evidence.

Confirmation writes one account-scoped portable alias record. Read projections map that history to the confirmed revision; canonical evidence wins after subsequent practice. Positional original records remain intact and aliases cannot double-count the same review attempt. Existing rolling event/recap caps still apply. The backup/export system includes the alias key. Corrupt mapping data is ignored by normal projections and surfaced on the recovery screen; no malformed alias file is automatically replaced.

## Notes and map
Note details > Connections lets the student create/remove directional links between active persisted notes via existing note autosave and cloud-revision pathways. Backlinks are derived from saved incoming links (one copy of each edge); unavailable/archived targets are visible, not silently deleted. The Knowledge map is a keyboard-navigable focused neighborhood, not an inferred global semantic graph. Follow either direction to re-center. Related-by-tag suggestions are explicitly separate from stored relationships. 

Search uses local keyword token matching with title/heading/tag weighting, inverse document frequency, multi-term coverage and exact source excerpts. It does not infer semantic meaning or send data to a third-party provider. Subject scope, map selection and source navigation are included.

## Limits and release
Only editable note text is indexed in this milestone. PDF page extraction/highlights, image OCR, embeddings, document-wide semantic retrieval, AI answers and citations, and large-graph optimization are future work. Historical source changes start new evidence rather than transferring the old score; map/identity recovery are local to the account workspace. Existing cloud configuration is unchanged. Before deployment, rehearse real-world migration, backups and keyboard/mobile visual QA.
