import { getWorkspaceAccountId } from "./workspaceScope";
import { hasWorkspaceLease } from "./workspaceLease";
import { hasUnfinishedLocalDrafts } from "./localDraftGuard";

const KEY = "studyvault-sync-review-tab";
export function isSyncReviewRequested(accountId: string): boolean {
    try { return sessionStorage.getItem(KEY) === accountId && hasWorkspaceLease(); }
    catch { return false; }
}
export function openSyncReview(): void {
    const accountId = getWorkspaceAccountId();
    if (!accountId || !hasWorkspaceLease()) throw new Error("Cloud review requires a browser with exclusive workspace locking.");
    if (hasUnfinishedLocalDrafts()) throw new Error("A local edit has not finished saving yet. Check your notes and subjects, then try again.");
    sessionStorage.setItem(KEY, accountId);
    window.location.reload();
}
export function exitSyncReview(): void {
    sessionStorage.removeItem(KEY);
    window.location.reload();
}
