# Production readiness and release gate

This cumulative release includes the research-led learning workflow, adaptive planner, exam practice, knowledge navigation, document intelligence, local-first assistant, offline and synchronization work, plus the final security and reliability hardening. CI checks build, lint, regressions, generated offline cache and OCR, revision/RLS/storage policies against disposable PostgreSQL, an Edge Function type check, locked dependencies, and browsers using a synthetic account. These are not tests of a live Supabase tenant or a guarantee of absolute security.

## Security decisions
- Uploaded non-PDF attachments are downloads, not same-origin navigations. The local PDF reader remains available. Resource links require absolute HTTP(S) URLs without embedded credentials. Existing unsafe links are not automatically opened.
- Account-scoped private storage, revision-precondition RPCs, bounded mutation payloads, and SHA-256 verification for new content-addressed attachments. Historic hashless attachment handles are supported but cannot provide the same integrity guarantee.
- Recovery requires the SDK's verified recovery event, a matching user, and a new password. New signups and password changes require 12 characters; existing users can still sign in. An arbitrary recovery URL cannot reveal the workspace.
- Browser public configuration rejects service-role JWTs and secret keys in the Supabase key field. Keep AI secrets, service-role credentials and signing secrets exclusively on the server. Use the platform's secret scanning independently.
- Hosted response headers restrict script, worker, frame, connection and form destinations. Custom Supabase domains or new providers require explicitly reviewed CSP changes. The local preview tests the same policy without HTTPS upgrading on loopback.
- Backup restore validates records before replacement, checks for drafts and unsynchronized changes, and journals settings alongside the transaction so an interrupted replacement can be recovered. Single-file backups are capped at 512 MiB. They are **plaintext**, not encrypted exports. Safely store them; do not share private notes by accident.

## Legacy cloud compatibility and free rehearsal

The workspace checks whether the signed-in account can read the revision fields without downloading study content or attempting a write. A missing revision column produces **Cloud setup needed**, while transient or permission failures produce **Cloud unavailable**. Manual cloud upload and restore are disabled until the read probe passes; local work and backup exports remain usable. The probe alone cannot establish mutation-RPC health, account-wide backup completeness, or safety of a live migration. The existing revision-aware mutation protocol remains mandatory; no legacy write fallback has been added.

CI now seeds both legacy accounts before the revision migration on disposable PostgreSQL, snapshots all original record data and attachment metadata, and checks preservation, account isolation, tombstones, and first reviewed edits. These fixtures contain no real student records. A synthetic browser scenario exercises the legacy schema warning and recovery after a compatible read. No paid staging service is required for this rehearsal, but it is not a substitute for real Supabase staging or authorization to migrate production.

## Required staging sequence (not applied by CI)
1. Review all cumulative changes and database migrations. Create an isolated staging Supabase project and preview deployment with no production student data. Confirm schema baseline and back up live database/storage before any future migration. Record existing deployed commit, rollback owner and restore procedure.
2. Apply the pending revision protocol and assistant quota SQL in staging after existing timestamped migrations; convert reviewed pending migrations to correctly ordered timestamped migrations in the approved deployment process. Verify role grants, RLS, storage limits (100 MB), security advisor, private bucket and account isolation with two accounts. Direct record writes by old clients will be rejected: coordinate a maintenance/cutover window, tell users to preserve local drafts, and do not revert to unversioned writes on failure.
3. Set VITE_SUPABASE_URL and public publishable/anon key for the preview. Set Supabase application URL and exact approved password recovery / OAuth redirect destinations including the application's root with ?recovery=1; configure production SMTP, email templates, abuse limits and Google OAuth according to the provider. No wildcard production redirects. Verify password-reset link, invalid/expired link, sign-out and fresh login. Verify email confirmation and password policy in the Supabase dashboard, not only in UI.
4. Test two accounts with two devices: concurrent edits, tombstones, stale operations, retries, reconnect, incoming review, attachment retrieval, backup round-trip and interrupted restore. Verify account A cannot read or mutate account B's records/files. Test migration with a copied legacy workspace; do not erase original local data.
5. Verify real HTTPS preview headers, PDF worker/extraction, English OCR, Google Drive Picker (if enabled), accessibility with keyboard/screen reader and actual low-memory mobile devices. The automated WebKit engine is not a substitute for iOS Safari hardware. Test real browsers and quotas at representative library sizes; do not infer performance from CI timing alone.
6. Keep external assistant disabled until authenticated Edge bridge, provider secrets, explicit per-request consent, quotas, spend cap, timeout, provider privacy terms and logs have been verified. Do not log prompts, credentials or document passages. Review data retention, account deletion and privacy disclosures.
7. Run clean CI against the exact release SHA, check fresh advisory results, confirm database and storage backup/restore independently, and verify enrollment and monitoring. Stage a small student pilot and collect real usability, accessibility and learning outcome evidence before wider rollout or superiority claims.
8. Only after owner approval, coordinate schema + app release, observe auth failures, revision conflicts, queue age, storage/compute costs, API errors and assistant spend without collecting student content. Stop rollout for data loss, isolation violations or elevated failures. Retain local backups; rollback application only to a schema-compatible client and plan forward database recovery.

## Remaining limits
Local-first is not end-to-end encryption: authenticated cloud sync stores data in Supabase, local browser account isolation is application-level, and sharing a browser/OS profile is not a security boundary. Offline access depends on cached assets, a usable prior session and browser quota. File extension checks and even a content hash do not detect malware; opening downloaded files is the user's decision. Browser CI uses mocked remote services, not live identity, Drive, AI, billing or production migrations. Automated tests reduce regressions, not all risk.

## Reference guidance
- [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)
- [Supabase password reset](https://supabase.com/docs/guides/auth/passwords)
- [Supabase storage access control](https://supabase.com/docs/guides/storage/security/access-control)
- [OWASP Content Security Policy](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
- [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [Vercel response headers](https://vercel.com/docs/project-configuration#headers)
- [Playwright browsers](https://playwright.dev/docs/browsers)
