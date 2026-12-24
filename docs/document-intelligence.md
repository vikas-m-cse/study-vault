# Document intelligence

This milestone connects original PDFs to the learning loop rather than treating uploads as external links.

## Design evidence

- [PDF.js project and release history](https://github.com/mozilla/pdf.js/releases), [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/): open-source rendering and text extraction in the browser, with a worker and locally served runtime assets. The pinned package and lockfile make builds reproducible.
- [W3C Web Annotation Data Model](https://www.w3.org/TR/annotation-model/#text-quote-selector): text quote and position selectors informed the exact quotation, prefix/suffix and offset model. StudyVault additionally verifies the original file's SHA-256 digest before opening a cited revision.

## Student workflow

1. Open a PDF from Documents, My Resources, Dashboard, Timetable, subject resources or global resource search.
2. Navigate pages, zoom, select the text layer or extracted transcript; capture a passage, assign a highlight color and optional comment, or bookmark the current page.
3. Use the Search tab to build a local page text index, with progress/cancel and clear/rebuild controls. Search phrases within that document, or across verified local indexes in Documents.
4. Create a note containing the selected quotation or write a recall prompt whose reference answer is the saved passage. Questions use existing syllabus topics and written self-assessment.
5. Open the structured source from Notes, the question bank or submitted exam results. The reader verifies the exact PDF revision and attempts to locate the quotation.

## Data and privacy

- The resource file is never mutated. Annotation records have the resource ID, SHA-256, page, exact quote/context, normalized highlight geometry, color and comment. Bookmarks are page-level. Replacing a PDF cannot silently apply older highlights.
- Annotation storage uses an account-scoped portable workspace key with revision checks. It is included in workspace export/restore; it is not yet independently synchronized across devices. Notes use the existing note sync path. Exam state follows the existing local backup policy. The PDF text index is a derived IndexedDB cache, separate from backed-up workspace stores, and can be rebuilt.
- Local document bytes are hashed before opening a reference. Library search uses only indexes whose current local file bytes verify. Retrieve a saved cloud attachment explicitly; arbitrary external URLs are never automatically fetched by the reader. Passwords are not written to storage.
- PDF.js renders the document using a worker. Interactive PDF actions, XFA and annotation-mode rendering are disabled; any original PDF hyperlinks and form widgets are not an editing surface in this reader.
- Limits: 100 MB per PDF, up to the first 1,000 pages indexed, 150,000 extracted characters per page, 8 million characters per index and 4,000 per quotation. Image-only pages can be viewed/bookmarked but require OCR for searchable passages (not implemented). Complex fonts/layouts may require transcript selection. Search is literal case/whitespace-insensitive phrase matching, not vector or AI retrieval; extracted reading order reflects the PDF. A partially indexed document is labeled.
- Source revision mismatch and missing files display the saved quotation and a visible warning, never silently substitute a different source. Local original bytes are required for cross-library verification.
- No AI provider, OCR service, semantic embeddings, or production infrastructure change is included.

## Verification

Automated tests cover quote anchoring and literal search, scoped annotations and backup-key policy, stale byte rejection and index lifecycle, note and question source metadata, a real two-page synthetic PDF parsed with PDF.js and interaction with the library and passage actions. Rendering and selection on complex real-world PDFs still require representative browser acceptance testing before release.
