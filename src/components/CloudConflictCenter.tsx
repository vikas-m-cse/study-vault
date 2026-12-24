import { useModalFocus } from "../services/useModalFocus";
import { useRef,useState } from "react";
import { getCloudConflicts, keepLocalConflict, type PendingSync } from "../services/cloudAutoSync";

function downloadVersion(item: PendingSync) {
    const blob = new Blob([JSON.stringify(item.conflict?.remote ?? null, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "studyvault-cloud-version.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CloudConflictCenter({ onClose }: { onClose: () => void }) {
    const [conflicts, setConflicts] = useState(()=>{try{return getCloudConflicts();}catch{return [];}});
    const [busy, setBusy] = useState(false);
    const dialogRef=useRef<HTMLElement>(null);
    useModalFocus(dialogRef,onClose,{canDismiss:!busy});
    const [message, setMessage] = useState("");
    const refresh = () => {try{setConflicts(getCloudConflicts());}catch(e){setConflicts([]);setMessage(e instanceof Error?e.message:"Could not verify sync queue.");}};
    async function keepLocal(item: PendingSync) {
        if (!window.confirm("Replace the reviewed cloud version with the current local version? Export the cloud metadata first if you want to retain a copy. A newer cloud edit will be detected again.")) return;
        setBusy(true);
        setMessage("");
        try {
            await keepLocalConflict(item);
            setMessage("Your decision was queued. If the cloud changed again, review the new conflict.");
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "Could not queue this decision.");
        } finally {
            refresh();
            setBusy(false);
        }
    }

    return (
        <div className="sv-backup-overlay" onClick={()=>{if(!busy)onClose();}}>
            <section ref={dialogRef} tabIndex={-1} className="sv-backup-dialog" role="dialog" aria-modal="true" aria-labelledby="sync-conflict-title" onClick={event => event.stopPropagation()}>
                <h2 id="sync-conflict-title">Sync conflicts</h2>
                <p>Local changes are protected. Review a cloud version before choosing to replace it. Leaving a conflict unresolved does not overwrite either copy. To use the cloud version instead, close this panel and open the Cloud sync inbox from Dashboard.</p>
                <button type="button" disabled={busy} onClick={onClose}>Close</button>{" "}
                <button type="button" onClick={refresh} disabled={busy}>Refresh</button>
                {message && <p role="status">{message}</p>}
                {conflicts.length === 0 && <p>No unresolved conflicts on this device.</p>}
                <ul>
                    {conflicts.map(item => (
                        <li key={item.operationId} style={{ padding: "1rem 0" }}>
                            <strong>{item.collection} · {item.recordId}</strong>
                            <p>Local: {item.deleted ? "Deleted" : "Edited"} · Cloud: {item.conflict?.remote ? item.conflict.remote.deleted_at ? "Deleted" : "Edited" : "Missing"}
                                {item.conflict?.remote && ` · Revision ${item.conflict.remote.revision} · ${new Date(item.conflict.remote.updated_at).toLocaleString()}`}
                            </p>
                            <button type="button" onClick={() => downloadVersion(item)}>Export cloud metadata</button>{" "}
                            <button type="button" disabled={busy} onClick={() => void keepLocal(item)}>Keep local version</button>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
