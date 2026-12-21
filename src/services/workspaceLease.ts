import { assertWorkspaceAccount } from "./workspaceScope";

let heldAccount: string | null = null;

export function hasWorkspaceLease(): boolean {
    return heldAccount !== null;
}

export function assertWorkspaceLease(accountId: string): void {
    assertWorkspaceAccount(accountId);
    if (heldAccount !== accountId) throw new Error("Cloud adoption requires an exclusive StudyVault tab.");
}

/** Keep the account's editor or synchronization screen exclusive until it unmounts. */
export function holdWorkspaceLease(accountId: string, onState: (state: "held" | "blocked" | "unsupported" | "error") => void): () => void {
    if (!navigator.locks) {
        onState("unsupported");
        return () => undefined;
    }
    let active = true;
    let release: () => void = () => undefined;
    const hold = new Promise<void>(resolve => { release = resolve; });
    void navigator.locks.request(`studyvault-workspace-v3:${accountId}`, { mode: "exclusive", ifAvailable: true }, async lock => {
        if (!active) return;
        if (!lock) { onState("blocked"); return; }
        heldAccount = accountId;
        onState("held");
        try { await hold; }
        finally { if (heldAccount === accountId) heldAccount = null; }
    }).catch(() => { if (active) onState("error"); });
    return () => { active = false; release(); };
}
