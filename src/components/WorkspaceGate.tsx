import { recoverInterruptedBackupRestore } from "../services/backup";
import { useEffect, useState, type ReactNode } from "react";
import { inspectLegacyWorkspace, importLegacyWorkspace, skipLegacyWorkspace, type LegacyWorkspaceSummary } from "../services/legacyWorkspaceRecovery";
import "./auth-screen.css";

type Props = { accountLabel: string; onSignOut: () => Promise<void>; children: ReactNode };

/** The application does not mount any workspace components until recovery is resolved. */
export default function WorkspaceGate({ accountLabel, onSignOut, children }: Props) {
    const [state, setState] = useState<"checking" | "decision" | "ready" | "error">("checking");
    const [summary, setSummary] = useState<LegacyWorkspaceSummary | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        recoverInterruptedBackupRestore().then(()=>inspectLegacyWorkspace()).then(result => {
            if (!active) return;
            setSummary(result);
            setState(result ? "decision" : "ready");
        }).catch(reason => {
            if (!active) return;
            setError(reason instanceof Error ? reason.message : "Could not inspect local StudyVault data.");
            setState("error");
        });
        return () => { active = false; };
    }, [attempt]);

    const retry = () => {
        setError("");
        setState("checking");
        setAttempt(current => current + 1);
    };

    const recover = async () => {
        setBusy(true);
        setError("");
        try {
            await importLegacyWorkspace();
            setState("ready");
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Recovery failed. Your original workspace remains on this device.");
            // A started copy cannot be skipped into a partially recovered workspace.
            const result = await inspectLegacyWorkspace().catch(() => null);
            if (result) setSummary(result);
        } finally {
            setBusy(false);
        }
    };

    const useSeparate = async () => {
        setBusy(true);
        setError("");
        try {
            await skipLegacyWorkspace();
            setState("ready");
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not safely start a separate workspace.");
        } finally {
            setBusy(false);
        }
    };

    const signOut = async () => {
        setBusy(true);
        try { await onSignOut(); }
        catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not sign out.");
            setBusy(false);
        }
    };

    if (state === "ready") return <>{children}</>;

    return (
        <main className="auth-page">
            <section className="auth-card" aria-labelledby="workspace-recovery-title">
                <div className="auth-brand"><div className="auth-brand-mark">S</div><span>StudyVault</span></div>
                <div className="auth-heading">
                    <h1 id="workspace-recovery-title">{state === "checking" ? "Opening your workspace" : summary?.resuming ? "Finish local recovery" : "Recover your previous workspace"}</h1>
                    <p>Signed in as <strong>{accountLabel}</strong>.</p>
                </div>
                {state === "checking" ? <p role="status">Checking your account's private local storage…</p> : (
                    <>
                        {summary && <div className="auth-notice">
                            <strong>{summary.records} saved records · {summary.settings} study settings</strong>
                            <span>An older version stored material without account isolation. Only copy it if all that material belongs to you. The original is retained; nothing is uploaded by this recovery. If you continue separately, this account will not offer that legacy import again.</span>
                        </div>}
                        {error && <p className="auth-error" role="alert">{error}</p>}
                        <div className="auth-form">
                            {state === "decision" && summary && (
                                <button className="auth-submit" type="button" disabled={busy} onClick={recover}>
                                    {busy ? "Working…" : summary.resuming ? "Resume recovery" : "I own this data — copy it to my account"}
                                </button>
                            )}
                            {state === "error" && <button className="auth-submit" type="button" disabled={busy} onClick={retry}>Retry storage check</button>}
                            {state === "decision" && summary && !summary.resuming && <button className="auth-google-button" type="button" disabled={busy} onClick={useSeparate}>Continue with a separate workspace</button>}
                            <button className="auth-text-button" type="button" disabled={busy} onClick={signOut}>Sign out and use another account</button>
                        </div>
                    </>
                )}
            </section>
        </main>
    );
}
