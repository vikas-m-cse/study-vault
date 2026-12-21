# Premium workspace experience

This cumulative phase follows the offline/OCR and cross-device work (#29). It changes presentation and navigation, not the revision protocol, schema or cloud write semantics.

## Design decisions
- A restrained, light, teal-and-slate workspace shell with functional labels, grouped navigation, real account identity, and a compact header. The narrow-screen drawer replaces the fixed desktop sidebar; it closes after navigation.
- Dashboard reports the actual scheduled/new recall queue and recent saved resources. Priority and first-recall actions cap sessions at five concepts, using the existing learning analytics rules. Unavailable evidence is not shown as zero. Recent-revision answers are no longer revealed before recall.
- Device controls and data-management actions live in Settings, including sync review, cache preparation, local backup, and recovery. Optional quick access is disabled by default, and the focus timer's floating view remains available for active sessions.
- Major pages and dialogs are code split using React lazy/Suspense. The existing service worker may pre-cache public chunks for offline operation; this is a reduction of eager static JavaScript execution, not a promise that all offline-preparation bytes disappear. Build manifest budget checks the entry and static imports against the preceding build (661.32 kB / 211.68 kB gzip).
- Keyboard interactions are designed against WCAG 2.2 reflow, focus visibility and unobscured focus, and WAI-ARIA dialog guidance. Dialogs trap focus, restore focus and inert background siblings. Search uses a combobox with active descendant and does not activate stale results when its input changes. Reduced motion is respected at OS and workspace level. This does not constitute a complete accessibility certification.

## References
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Dialog pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- React lazy: https://react.dev/reference/react/lazy
- Playwright browser tests: https://playwright.dev/docs/best-practices

## Release boundaries
Changes remain on the cumulative draft branch until the final production-readiness phase. No live data, Supabase migrations, secrets, or production deployments are modified. Any remaining browser/device-specific accessibility issues need a full final acceptance pass.
