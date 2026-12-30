# Phase 0: trust and reliability release candidate

**Scope:** no production database migration, account changes, or paid services. A preview must be isolated and tested before promoting it.

## Changes

- Correct signed-out, recovery, and workspace gate heading contrast. Highlight safe recovery guidance and the immutable workspace/account distinction.
- Display a package version and shortened Vercel/GitHub/Git commit SHA at sign-in and Settings. It is a build identifier, not a guarantee of deployed content. Keep the package version current before a release. The first candidate is 0.1.0-rc.1; the current main release has not been renamed.
- The configured cloud file policy defaults to 50 MiB (conservative free-tier policy), configurable from 1–100 MiB with `VITE_CLOUD_ATTACHMENT_LIMIT_MIB` only after verifying actual project and bucket limits. The 100 MiB local attachment cap is unchanged. Oversized edits stay in the existing durable account-scoped queue and are visibly paused; smaller files/deletion/new edits can supersede blocked intent, and a raised verified limit permits the next retry. The queue is not silently discarded. Previously synced versions on other devices can be older.
- JSON exports use exact size preflight and bounded base64 reads, retain format v1, and reject oversized exports before reading attachment bytes. An alternative portable archive uses raw binary blobs with a versioned manifest and SHA-256 checks, up to 2 GiB, without bringing a new dependency into the app. Archive restore validates the manifest, lengths and each attachment before invoking the existing journaled replacement. The raw archive is a StudyVault-specific .svbackup file, not ZIP; older builds still support the JSON format, not the new archive. Both are private local backups, not encrypted by StudyVault. Keep separate secure copies. Neither format is a cross-device sync guarantee.

## Release gates

1. Run type-check/build, tests, lint, offline-worker, OCR and browser smoke. Repeat with Chromium, Firefox and WebKit in CI.
2. Confirm a preview uses an isolated test backend or explicitly approved test accounts; never enter real notes into a preview using unverified services. Verify the build SHA displayed on both sign-in and Settings against the reviewed commit.
3. Test two disposable accounts and two devices, with a small PDF, a file above the configured policy, offline edits, interrupted uploads, conflict resolution and wrong-account access. Prove no accidental replacement, no inaccessible file silently represented as backed up, and that queued edits survive reload. The local mock does not establish production RLS or current limits.
4. Export both backup formats; restore a copy into an isolated workspace with no pending edits. Confirm notes, folders, subjects, file bytes, study-state settings, and attachments; test a corrupt backup. Test a real large library on the intended browser. Note that the 2 GiB format bound is not a browser memory or quota guarantee. Do not clear or delete the existing workspace to create a backup.
5. Review screenshots, free-tier quota, active deployment targets, and an independent backup of production. A merge or production deploy needs explicit approval. Continue Phase 1 only after the trust/recovery gates pass.

Out of scope: paid AI, production schema changes, new storage vendors, rewriting review scheduling, cross-device retention of currently local-only history, resumable transfers or automatic merge behavior. These require separate tested changes.
