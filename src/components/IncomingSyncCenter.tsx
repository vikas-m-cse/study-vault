import { useEffect, useState } from "react";
import { acceptCloudVersion, listRecoveryCopies, reviewCloudChanges, type IncomingChange, type RecoveryCopy } from "../services/incomingCloudSync";
import { exitSyncReview } from "../services/syncReviewMode";
import "./incoming-sync.css";
import StudyCheckpoints from "./StudyCheckpoints";

function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function title(change: IncomingChange): string {
    const data = (change.remote.deleted_at ? change.local.value : change.remote.data) as { title?: string; name?: string } | null;
    return data?.title || data?.name || change.remote.record_id;
}
const labels = { new: "New cloud record", updated: "Newer cloud revision", deleted: "Deleted in cloud", conflict: "Conflicting edits", unverified: "Unverified local copy" };
export default function IncomingSyncCenter() {
    const [changes, setChanges] = useState<IncomingChange[]>([]);
    const [copies, setCopies] = useState<RecoveryCopy[]>([]);
    const [busy, setBusy] = useState(true);
    const [applying, setApplying] = useState(false);
    const [checkpointBusy,setCheckpointBusy]=useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState(false);
    async function refresh() {
        setBusy(true); setMessage(""); setError(false);
        try {
            const [incoming, recovery] = await Promise.allSettled([reviewCloudChanges(), listRecoveryCopies()]);
            if (recovery.status === "fulfilled") setCopies(recovery.value);
            if (incoming.status === "rejected") throw incoming.reason;
            setChanges(incoming.value);
        } catch (reason) {
            setChanges([]); setError(true);
            setMessage(reason instanceof Error ? reason.message : "Could not check the cloud.");
        } finally { setBusy(false); }
    }
    useEffect(() => {
        let active = true;
        void Promise.allSettled([reviewCloudChanges(), listRecoveryCopies()]).then(([incoming, recovery]) => {
            if (!active) return;
            if (recovery.status === "fulfilled") setCopies(recovery.value);
            if (incoming.status === "fulfilled") setChanges(incoming.value);
            else {
                setError(true);
                setMessage(incoming.reason instanceof Error ? incoming.reason.message : "Could not check the cloud.");
            }
            setBusy(false);
        });
        return () => { active = false; };
    }, []);
    async function accept(change: IncomingChange) {
        const action = change.remote.deleted_at ? "Remove this local record and retain its recovery copy?" : "Use this exact cloud version on this device? The previous local data and attachment will be retained in Recovery copies.";
        if (!window.confirm(action)) return;
        setApplying(true); setBusy(true); setMessage(""); setError(false);
        try {
            await acceptCloudVersion(change);
            await refresh();
            setMessage("Cloud version received. Any replaced local data is retained in Recovery copies.");
        } catch (reason) {
            setError(true);
            setMessage(reason instanceof Error ? reason.message : "Could not receive the cloud version.");
            // Prevent an outdated review being used again until an explicit refresh.
            setChanges([]);
            setCopies(await listRecoveryCopies().catch(() => copies));
        } finally { setBusy(false); setApplying(false); }
    }
    return <main className="sv-sync-screen">
        <header className="sv-sync-header">
            <div><span className="sv-sync-brand">StudyVault</span><h1>Cloud sync inbox</h1><p>Review changes from other devices before replacing local material.</p></div>
            <button className="sv-sync-secondary" type="button" disabled={applying||checkpointBusy} onClick={exitSyncReview}>Return to workspace</button>
        </header>
        <div className="sv-sync-toolbar"><h2>Incoming changes <span>{changes.length}</span></h2><button className="sv-sync-secondary" type="button" disabled={busy||checkpointBusy} onClick={() => void refresh()}>Refresh</button></div>
        {busy && <p role="status">Checking workspace versions…</p>}
        {message && <p className={error ? "sv-sync-error" : "sv-sync-message"} role={error ? "alert" : "status"}>{message}</p>}
        {!busy && !error && changes.length === 0 && <p className="sv-sync-empty">You're up to date with the available cloud revisions.</p>}
        <div className="sv-sync-list">{changes.map(change => <article key={`${change.remote.collection}:${change.remote.record_id}`} className="sv-sync-item">
            <div className="sv-sync-item-header"><div><small>{change.remote.collection.replaceAll("_", " ")} · {labels[change.kind]}</small><h3>{title(change)}</h3></div><span>Revision {change.remote.revision}</span></div>
            <details><summary>Compare local and cloud data</summary><div className="sv-sync-compare">
                <section><h4>On this device</h4><pre>{JSON.stringify(change.local.value, null, 2) ?? "No local record"}</pre>{change.local.attachment && <p>Attachment: {change.local.attachment.name} ({change.local.attachment.size.toLocaleString()} bytes)</p>}</section>
                <section><h4>Cloud · {new Date(change.remote.updated_at).toLocaleString()}</h4><pre>{change.remote.deleted_at ? "Deleted" : JSON.stringify(change.remote.data, null, 2)}</pre></section>
            </div></details>
            {change.blocked ? <p role="status">A local upload is still pending. Return to the workspace to retry it before replacing this record.</p> :
                <button type="button" className="sv-sync-primary" disabled={busy} onClick={() => void accept(change)}>{change.remote.deleted_at ? "Accept cloud deletion" : change.local.value === null ? "Receive record" : "Use cloud version"}</button>}
        </article>)}</div>
        <StudyCheckpoints onBusy={setCheckpointBusy} disabled={busy||applying} onRecovery={async()=>{setCopies(await listRecoveryCopies());}}/>
        <div className="sv-sync-toolbar"><h2>Recovery copies <span>{copies.length}</span></h2></div>
        <p>Previous local records are retained on this device. Export important copies and attachments before clearing browser storage.</p>
        {copies.length === 0 && <p className="sv-sync-empty">No replaced local versions yet.</p>}
        <div className="sv-sync-list">{copies.map(copy => <article key={copy.id} className="sv-sync-item">
            <div className="sv-sync-item-header"><div><small>{copy.collection.replaceAll("_"," ")} · {new Date(copy.savedAt).toLocaleString()}</small><h3>{copy.recordId}</h3></div></div>
            <div className="sv-sync-actions"><button type="button" className="sv-sync-secondary" onClick={() => download(new Blob([JSON.stringify({ ...copy, file: copy.file ? { name: copy.file.name, mimeType: copy.file.mimeType } : null }, null, 2)], { type: "application/json" }), `studyvault-recovery-${copy.id}.json`)}>Export local data</button>
            {copy.file && <button type="button" className="sv-sync-secondary" onClick={() => download(copy.file!.blob, copy.file!.name)}>Download attachment</button>}</div>
        </article>)}</div>
    </main>;
}
