# Offline, cross-device study state and local OCR

## Research and architecture

- [MDN Cache API](https://developer.mozilla.org/en-US/docs/Web/API/Cache) and [Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) support an offline application shell without retaining private HTTP responses. A service worker is not a persistent authenticated background process.
- [Tesseract.js](https://github.com/naptha/tesseract.js/tree/v6.0.1) is a local WebAssembly OCR engine for raster images, not a PDF parser. PDF.js rasterizes blank native text pages; the local worker recognizes the resulting image. [English model distribution](https://github.com/naptha/tessdata) supplies the pinned model.
- The existing conditional revision RPC and RLS remain the cross-device safety boundary. A newer device's revision is not automatically overwritten.

## Offline app

The production build generates a service worker and SHA-256 manifest of public application files, including lazy-loaded application bundles. Install verifies the release completely; a new worker waits until old clients close. The worker handles only exact same-origin static allowlisted URLs (and root/index navigations). It never caches private Supabase REST/Storage/auth, assistant API, user uploads, or cross-origin URLs. Avoid force-activating an update while editors are open.

After the first successful online visit and worker activation, the app shell can launch offline. The existing Supabase session and account/lease checks still apply; expired or missing sessions may require reconnecting. Local material must already be saved. The Device & sync panel shows the queued status (not proof that all cloud data agree), manual retry, conflict/review entry, explicit offline preparation of PDF/OCR assets, and optional browser persistent-storage request. Storage can still be cleared, and backups matter. Background synchronization with a closed browser is not promised.

## Cross-device checkpoints

The existing notes, resources, subjects, folders and timetable use reviewed incoming revisions and the account-bound durable outgoing queue. Queue corruption now fails closed; offline changes queue without starting a network request. A successor edit queued during a successful mutation is rebased only to that same acknowledged revision.

The new exclusive review screen offers explicit, validated, whole-domain checkpoints for exam bank/history, adaptive planner, completed focus history and PDF annotations. Publish uses the exact reviewed server revision; download rechecks both versions, archives old local data to IndexedDB and replaces one account-scoped logical key. Active exams and active focus sessions must finish first. The server proposal extends the collection constraint and enforces domain identity/payload bounds; RLS and CAS are tested in disposable PostgreSQL. There is no automatic merge of these domains, no background publishing, and no cross-device editing of an active timed session. Review schedules, mastery/recap/alias history, device preferences and derived PDF indexes remain local; portable full backups remain the option for these. Restore associated subjects/notes/resources before adopting checkpoints. Prior local copies can be exported from Recovery copies.

## OCR

Native text extraction remains the first step. Scanned pages with an empty native text layer can be explicitly OCR-processed (25 per batch, bounded dimensions, sequential worker, cancellation and timeouts). The locally hosted versioned worker, WASM and English model are pinned and copied from locked npm dependencies. With prepared static assets, OCR does not require internet. No document data is sent to the model host or external services. OCR may be slow on low-memory devices; complex formulas, handwriting, multilingual and mixed-image/native pages are not reliably recognized. Scans are kept with exact resource hash and page number, labeled as approximate search results, and never treated as verified PDF anchors or AI evidence. Rebuilding an index discards previous OCR results with confirmation. Failed or canceled batches preserve the previous index.

## Verification and rollout

The test suite covers OCR index integrity, confidence metadata, exact source exclusion, queue corruption/reconnect behavior, CAS, local recovery, and simulated worker cache policy. CI also runs a real local OCR engine smoke test with a deterministic BMP fixture. Browser-level offline/PWA installation and mobile OCR timing, real-device two-session synchronization and staged Supabase schema deployment are required before production. The revision SQL remains an unapplied proposal. No existing server or data is changed in this draft.
