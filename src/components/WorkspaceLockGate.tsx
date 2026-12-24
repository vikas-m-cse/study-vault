import { useEffect, useState, type ReactNode } from "react";
import { holdWorkspaceLease } from "../services/workspaceLease";
import "./auth-screen.css";

export default function WorkspaceLockGate({ accountId, onSignOut, children }: { accountId: string; onSignOut: () => Promise<void>; children: ReactNode }) {
    const [state, setState] = useState<"checking" | "held" | "blocked" | "unsupported" | "error">("checking");
    const [signOutError, setSignOutError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => holdWorkspaceLease(accountId, setState), [accountId, attempt]);
    if (state === "held" || state === "unsupported") return <>{children}</>;
    return <main className="auth-page"><section className="auth-card">
        <div className="auth-brand"><div className="auth-brand-mark">S</div><span>StudyVault</span></div>
        <h1>{state === "checking" ? "Opening your workspace" : "Workspace open in another tab"}</h1>
        <p role="status">{state === "checking" ? "Checking the local workspace lock…" : "Close other StudyVault tabs for this account, then retry. This protects your notes and pending sync changes."}</p>
        {state !== "checking" && <button type="button" className="auth-submit" onClick={() => { setState("checking"); setAttempt(value => value + 1); }}>Retry</button>}
        {state !== "checking" && <button type="button" className="auth-text-button" onClick={() => void onSignOut().catch(() => setSignOutError("Could not sign out."))}>Sign out</button>}
        {signOutError && <p role="alert">{signOutError}</p>}
    </section></main>;
}
