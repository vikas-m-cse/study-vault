# Revision-aware cloud synchronization (draft)

**Follow-up:** [Reviewed incoming synchronization](reviewed-incoming-sync.md) implements the incoming sync inbox and explicit cloud-version adoption described below as future work.

This candidate adds a compare-and-set mutation protocol, not complete automatic multi-device reconciliation. It builds on the account-scoped local workspace and retry queue in PR #20.

- Cloud rows have server-managed monotonically increasing revisions. Creation uses expected revision zero; updates and tombstones require the exact observed revision. Replaying the most recent identical operation returns the already-applied result.
- Browser baselines are learned only after successful writes or actual cloud restoration. Unknown baselines fail closed on existing records. Portable backup import clears baselines and does not transfer operational state.
- Conflicting queued operations pause. The conflict center provides cloud metadata export and an explicit keep-local decision against the reviewed revision. Newer cloud edits cause a fresh conflict. There is no destructive automatic merge.
- Attachments use content-addressed, non-overwriting paths. The metadata write remains conditional. Old blobs and uploads left by rejected writes are retained; garbage collection is deferred.

## Rollout gate

The connected StudyVault Supabase project is inactive. No production database was modified. The SQL in `supabase/pending-migrations/workspace_revision_protocol.sql` is an **unapplied proposal**, not a timestamped migration. The local Supabase CLI was unavailable. In a working staging environment, use `supabase migration new workspace_revision_protocol`, copy the reviewed SQL into that migration, and validate against the actual Supabase schema, PostgREST, authentication and Storage policies. Test two independent devices with real sessions and backups before deployment.

Coordinate server and client rollout: the new client deliberately refuses unversioned writes, and the proposed server trigger rejects legacy writes. Never deploy either in isolation without expecting queued local-only changes. Existing remote records are initialized at revision 1; preexisting local copies with no verified baseline may show conflicts, even if identical. Do not automatically mark those copies as current.

## Remaining work

- Atomic IndexedDB outbox integrated with every local mutation, cross-tab locking and immutable queued payload snapshots (the current account-scoped queue rereads local data on retry).
- Incoming change reconciliation, cloud-version adoption and field-level/manual merges; conflicts currently offer export and keep-local only. The export contains record metadata, not attachment bytes.
- Full device race/browser tests, staged Supabase deployment, attachment retention/cleanup and conflict-centre UX improvements.

CI uses disposable PostgreSQL with minimal auth/storage schemas and the repository's RLS migration. Passing it does not establish that live Supabase policies or realtime behaviour have been verified.
