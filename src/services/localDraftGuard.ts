// Prevent the new sync-review reload from interrupting an unfinished note autosave.
const pending = new Map<string, string>();
export function markLocalDraft(id: string): string {
    const token = crypto.randomUUID();
    pending.set(id, token);
    return token;
}
export function finishLocalDraft(id: string, token: string): void {
    if (pending.get(id) === token) pending.delete(id);
}
export function hasUnfinishedLocalDrafts(): boolean { return pending.size > 0; }
