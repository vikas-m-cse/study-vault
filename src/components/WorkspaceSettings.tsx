import { Archive,CloudDownload,CloudUpload,HardDrive,LogOut,Monitor,ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { buildLabel } from "../services/release";
import type { WorkspacePreferences } from "../services/workspacePreferences";
type Props={account:string;preferences:WorkspacePreferences;onPreferences:(next:WorkspacePreferences)=>void;children:ReactNode;busy:boolean;onBackup:()=>void;onMigrate:()=>void;onUploadMissing:()=>void;onReceiveMissing:()=>void;onRestore:()=>void;onSignOut:()=>void;online:boolean;cloudReady:boolean};
export default function WorkspaceSettings({account,preferences,onPreferences,children,busy,onBackup,onMigrate,onUploadMissing,onReceiveMissing,onRestore,onSignOut,online,cloudReady}:Props){
    return <div className="ws-settings">
        <header className="ws-page-heading"><h1>Settings</h1><p>Manage your workspace, this device, and your account.</p><small>{buildLabel}</small></header>
        <div className="ws-settings-grid">
            <section className="ws-panel"><div className="ws-section-title"><Monitor size={20}/><h2>Appearance & accessibility</h2></div>
                <label className="ws-setting-row"><div><strong>Reduce motion</strong><small>Disable decorative motion and transitions. Your system preference is also respected.</small></div><input type="checkbox" checked={preferences.reduceMotion} onChange={e=>onPreferences({...preferences,reduceMotion:e.target.checked})}/></label>
                <label className="ws-setting-row"><div><strong>Floating quick tools</strong><small>Enable the movable shortcut dock on larger screens.</small></div><input type="checkbox" checked={preferences.quickTools} onChange={e=>onPreferences({...preferences,quickTools:e.target.checked})}/></label>
            </section>
            <section className="ws-panel"><div className="ws-section-title"><ShieldCheck size={20}/><h2>Account</h2></div><p>Signed in as <strong className="ws-email">{account}</strong></p><button type="button" className="ws-secondary" onClick={onSignOut} disabled={busy}><LogOut size={17}/> Sign out</button></section>
            <section className="ws-panel ws-settings-wide"><div className="ws-section-title"><HardDrive size={20}/><h2>Device & synchronization</h2></div>{children}</section>
            <section className="ws-panel"><div className="ws-section-title"><Archive size={20}/><h2>Local backup</h2></div><p>Export a portable backup of your study material or restore a previously saved backup file.</p><button type="button" className="ws-secondary" onClick={onBackup}><Archive size={16}/> Backup and restore</button></section>
            <section className="ws-panel"><div className="ws-section-title"><CloudUpload size={20}/><h2>Cloud upload</h2></div><p>Upload local material to your account without silently replacing existing cloud records.</p><div className="ws-settings-actions"><button type="button" className="ws-secondary" onClick={onUploadMissing} disabled={busy||!online||!cloudReady}>Back up missing records</button><button type="button" className="ws-secondary" onClick={onMigrate} disabled={busy||!online||!cloudReady}>Migrate local workspace</button></div></section>
            <section className="ws-panel ws-settings-wide"><div className="ws-section-title"><CloudDownload size={20}/><h2>Recover from cloud</h2></div><p>Merge missing records without overwriting local work, or restore onto a new empty device.</p><div className="ws-settings-actions"><button type="button" className="ws-secondary" onClick={onReceiveMissing} disabled={busy||!online||!cloudReady}>Merge missing cloud records</button><button type="button" className="ws-secondary" onClick={onRestore} disabled={busy||!online||!cloudReady}>Restore empty device</button></div></section>
        </div>
    </div>;
}
