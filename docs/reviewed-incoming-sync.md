# Reviewed incoming synchronization

This cumulative candidate extends PR #21. It deliberately does not run background replacements against mounted editors.

- A dedicated Cloud sync inbox (Dashboard) reloads into a pre-editor screen. A same-account Web Lock is held for the app/review lifetime; modern supporting browsers prevent simultaneous new-version workspace tabs. When locks are unavailable, ordinary study functionality remains available, but destructive incoming adoption is unavailable.
- Paginated owner-bound cloud reads expose new, newer, tombstoned, conflicting and unverified records. Student selects one reviewed version at a time. The exact current remote row, local snapshot and local queue intent are checked again before accepting. Ordinary pending uploads are protected; a paused conflict retires only after durable local acceptance.
- A scoped IndexedDB v3 recovery store archives the previous record and actual attachment bytes transactionally with IndexedDB replacements. Timetable settings have a durable recovery copy before localStorage updates. Review mode exports the metadata and attachment separately. Recovery history is not in portable workspace backups and does not automatically restore; export important versions before clearing site storage.
- No cascade deletes for subjects or folders with dependent local records. Timetable/subject starter defaults are not reintroduced after explicit empty state.
- Unfinished note/subject saves guard the new review reload. Other existing application reload paths and all transactional outbox gaps are not yet addressed.

## Rollout and boundaries

The previous revision RPC SQL is still an unapplied proposal, because the connected Supabase project is inactive. Do not merge or deploy before staging the protocol. Close tabs running earlier application versions; they do not participate in the new lock. Web Locks coordinate only cooperating contexts on one browser origin, not independent devices. Server CAS remains the cross-device protection. Incoming adoption never writes to the cloud; a later remote revision is handled by another review or a CAS conflict.

This is user-reviewed inbound sync, not live/background reconciliation or automatic field-level merging. Attachments and timetable data are not one cross-storage transaction; if settings or baseline persistence fails, recovery copy remains and the user can refresh. Cloud rows missing physically are not adopted because tombstones are the supported delete representation. Archive growth, re-import of individual recovery copies, comprehensive schema validation, full multi-browser testing and atomic local outbox remain follow-up work.

References:
- MDN Web Locks API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API
- Supabase ordered pagination: https://supabase.com/docs/reference/javascript/range
