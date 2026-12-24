# Account-safe local workspace and recovery

## Behavior in this release candidate

- An authenticated account is bound to a workspace namespace **before** the main application mounts. The account cannot change in the same page lifetime; sign-out or a different authentication session reloads the page. In-flight local saves retain the original namespace.
- Each account has its own IndexedDB database and account-prefixed study settings. Notes, subjects, folders, file attachments, timetable, review/revision history, learning metrics, focus timer and toolbar preferences are isolated from other accounts in the same ordinary browser profile.
- Record and attachment cloud calls verify that the Supabase user matches the local workspace; reads explicitly filter by the verified user ID as defense in depth. RLS and private Storage policies remain the server-side authorization boundary.
- The retry queue lives in the account namespace. Mutation intent is recorded before the network request, newer local operations supersede old ones, and same-tab sync requests/retries are serialized. A failed write stays pending. The account can be re-opened later to retry.
- Backups export and restore only the open account's records and portable learning settings. Operational queues and migration decisions are deliberately excluded. Foreign account attachment handles are not copied. Replacement is refused when pending cloud writes exist.
- Cloud restore checks emptiness again inside its write transaction after downloading attachments, inserts rather than replaces records, and avoids overwriting timetable keys added during the download.
- Opening Timetable no longer persists or uploads starter defaults; an actual edit is required.

## Existing users: safe upgrade

The old database and unprefixed StudyVault keys remain intact. A new signed-in account with an empty private workspace will see a recovery screen if legacy material is present. Confirm that **all** old material belongs to the displayed account before copying. We cannot infer its owner, especially on a browser previously shared by several people.

1. Sign in to the account that owns the previous device data.
2. Close other old-version StudyVault tabs before recovery. Use a current secure browser supporting the Web Locks API.
3. If the material is yours, choose the explicit copy option. Recovery copies local data, never deletes the source or uploads it. A device-level claim prevents another account from importing the same legacy workspace. An interrupted recovery can be resumed by the same account.
4. If the material is not yours, continue with a separate workspace or sign out. A separate workspace does not modify the original. This decision is per account; do not choose it if you intend to recover that legacy workspace into the same account. Import is intentionally restricted to an empty account workspace.
5. Review restored data and use the existing cloud backup/merge tools if needed. A previous version's unscoped retry queue is preserved in the original storage but not replayed automatically: old operations have ambiguous ownership.

Keep exports private. A browser profile's storage is not encryption or a security boundary against someone with device access, malicious extensions, or same-origin script execution. The new namespace prevents ordinary application-level account mixing; it cannot make the original shared data retrospectively private. Clearing browser site data discards local copies.

## Validation and remaining release gates

The change adds tests for two accounts sharing one browser, no cross-account attachment/learning state, opt-in legacy copy, non-empty-target refusal, interrupted recovery, separate-workspace selection, scoped backup restore, cloud account mismatch and queued-operation supersession.

Before production rollout:

- Rehearse an upgrade on a browser with real notes, resources and review history using a private test account and a pre-upgrade exported backup. Verify login, logout, account change and recovery across actual browser tabs.
- Test live Supabase policies for database rows and private files using two controlled accounts. No production database policies have been changed by this code.
- Move the retry queue to a transactionally durable outbox and introduce server-enforced revision checks/conflict resolution. The current change prevents several stale same-tab retries but does **not** guarantee conflict-free cross-device writes, cross-tab queue concurrency, or atomic local database-plus-network persistence.
- Add account-scoped cloud sync for learning events, review schedules and focus history. They remain local and exportable in this milestone.
- Plan a verified recovery method for legacy material spanning multiple historical accounts; automatic attribution or merging is not safe.
