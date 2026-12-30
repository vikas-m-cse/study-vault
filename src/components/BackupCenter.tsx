import { useModalFocus } from "../services/useModalFocus";
import { useEffect, useRef, useState } from "react";
import { Archive, CheckCircle2, Download, ShieldCheck, Upload, X } from "lucide-react";
import { downloadStudyVaultArchive, downloadStudyVaultBackup, estimateStudyVaultBackup, MAX_BACKUP_BYTES, restoreStudyVaultBackup } from "../services/backup";
import "./backup-center.css";

type Props = { onClose: () => void };

export default function BackupCenter({ onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "archive" | "restore" | null>(null);
  const dialogRef=useRef<HTMLElement>(null);
  useModalFocus(dialogRef,onClose,{canDismiss:!busy});
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [size,setSize]=useState<Awaited<ReturnType<typeof estimateStudyVaultBackup>>|null>(null);
  const [sizeError,setSizeError]=useState("");
  useEffect(()=>{let active=true;estimateStudyVaultBackup().then(value=>{if(active)setSize(value);}).catch(()=>{if(active)setSizeError("Backup size could not be estimated. Export checks the size again before encoding.");});return()=>{active=false;};},[]);
  const oversized=size!==null&&size.bytes>MAX_BACKUP_BYTES;
  const exportBackup = async (archive=false) => {
    setBusy(archive?"archive":"export");
    setMessage(null);
    try {
      if(archive)await downloadStudyVaultArchive();else await downloadStudyVaultBackup();
      setMessage({ kind: "success", text: "Backup download started. Verify the saved file and keep it somewhere safe." });
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Could not create a backup." });
    } finally {
      setBusy(null);
    }
  };

  const chooseRestore = () => fileRef.current?.click();

  const restore = async (file?: File) => {
    if (!file) return;
    const confirmed = window.confirm("Restore this backup? It will replace the StudyVault data currently stored for this signed-in account on this device. Export a backup of the current data first if you may need it.");
    if (!confirmed) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy("restore");
    setMessage(null);
    let restored=false;
    try {
      await restoreStudyVaultBackup(file);
      restored=true;
      setMessage({ kind: "success", text: "Backup restored. StudyVault will reload to show the restored data." });
      window.setTimeout(() => window.location.reload(), 900);
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Could not restore this backup." });
    } finally {
      if(!restored)setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="sv-backup-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="sv-backup-dialog" role="dialog" aria-modal="true" aria-labelledby="sv-backup-title">
        <header className="sv-backup-header">
          <div className="sv-backup-icon"><ShieldCheck size={21} /></div>
          <div><span>YOUR DATA, YOUR CONTROL</span><h2 id="sv-backup-title">Backup & restore</h2></div>
          <button type="button" className="sv-backup-close" onClick={onClose} disabled={!!busy} aria-label="Close backup window"><X size={18} /></button>
        </header>
        <p className="sv-backup-intro">Your StudyVault library is stored in this account’s private local workspace. Export a backup before switching browsers or devices, clearing site data, or making major changes.</p>
        {size&&<p className="sv-backup-intro" role="status">Estimated full backup: {(size.bytes/1024/1024).toFixed(1)} MiB · {size.attachments} local attachments. {oversized?"Exceeds the JSON limit. Use the portable archive below instead; do not delete study material.":""}</p>}
        {sizeError&&<p role="status">{sizeError}</p>}
        <div className="sv-backup-actions">
          <button type="button" className="sv-backup-action" onClick={()=>void exportBackup()} disabled={!!busy||oversized}>
            <span><Download size={18} /></span><strong>{busy === "export" ? "Creating backup…" : "Export full backup"}</strong><small>Notes, folders, subjects, resources, attachments and StudyVault settings (up to 512 MiB).</small>
          </button>
          <button type="button" className="sv-backup-action" onClick={()=>void exportBackup(true)} disabled={!!busy}>
            <span><Archive size={18}/></span><strong>{busy==="archive"?"Checking files & creating archive…":"Export portable archive"}</strong><small>Full backup, raw attachments with integrity checks (up to 2 GiB). Restore with this or a newer archive-compatible StudyVault version. Older versions require JSON.</small>
          </button>
          <button type="button" className="sv-backup-action" onClick={chooseRestore} disabled={!!busy}>
            <span><Upload size={18} /></span><strong>{busy === "restore" ? "Restoring backup…" : "Restore from file"}</strong><small>Replaces only this account’s local StudyVault data. Finish saving edits and stop any active focus session first.</small>
          </button>
        </div>
        <input ref={fileRef} className="sv-backup-file-input" type="file" accept=".json,.svbackup,application/json,application/octet-stream" onChange={(event) => void restore(event.target.files?.[0])} />
        <div className="sv-backup-safety"><Archive size={15} /><span>Backup files may contain your personal study notes and attachments. Store them privately.</span></div>
        {message && <p className={`sv-backup-message ${message.kind}`} role="status">{message.kind === "success" ? <CheckCircle2 size={16} /> : <ShieldCheck size={16} />}{message.text}</p>}
      </section>
    </div>
  );
}
