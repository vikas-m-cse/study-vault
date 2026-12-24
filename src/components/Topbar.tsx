import { Search,Plus,ShieldCheck,Menu,Cloud,CloudOff } from "lucide-react";
import type { CloudReadiness } from "../services/cloudSync";
type TopbarProps={activePage:string;compact:boolean;navigationOpen:boolean;onOpenNavigation:()=>void;onAddResource:()=>void;onOpenBackup:()=>void;onOpenSearch:()=>void;onOpenSettings:()=>void;online:boolean;pending:number|null;conflicts:number;cloudReadiness:CloudReadiness};
export function Topbar({activePage,compact,navigationOpen,onOpenNavigation,onAddResource,onOpenBackup,onOpenSearch,onOpenSettings,online,pending,conflicts,cloudReadiness}:TopbarProps){
    const syncText=!online?"Offline":cloudReadiness==="checking"?"Checking cloud":cloudReadiness==="schema-update"?"Cloud setup needed":cloudReadiness==="unavailable"?"Cloud unavailable":pending===null?"Sync unavailable":conflicts?conflicts+" conflict"+(conflicts===1?"":"s"):pending?pending+" pending":"No pending changes";
    return <header className={"ws-topbar"+(activePage==="Subjects"?" ws-topbar-subjects":"")}>
        <div className="ws-location">{compact&&<button type="button" className="ws-icon-button ws-menu-button" aria-label="Open navigation" aria-expanded={navigationOpen} aria-controls={navigationOpen?"mobile-navigation":undefined} onClick={onOpenNavigation}><Menu size={21}/></button>}<span className="ws-location-label">{activePage}</span></div>
        <div className="ws-top-actions">
            <button type="button" className="ws-search-button" aria-label="Open search" onClick={onOpenSearch}><Search size={18} aria-hidden="true"/><span>Find anything</span><kbd>Ctrl / ⌘ K</kbd></button>
            <button type="button" className={"ws-sync-chip"+(conflicts||pending===null||(online&&cloudReadiness!=="ready")?" is-attention":"")} onClick={onOpenSettings} aria-label={"Device and sync: "+syncText} title={syncText}>{online?<Cloud size={17}/>:<CloudOff size={17}/>}<span>{syncText}</span></button>
            <button type="button" className="ws-icon-button ws-backup-button" aria-label="Backup and restore" onClick={onOpenBackup} title="Backup and restore"><ShieldCheck size={20}/></button>
            {activePage!=="Subjects"&&<button type="button" className="ws-primary ws-add-resource" onClick={onAddResource}><Plus size={19} aria-hidden="true"/><span>Add resource</span></button>}
        </div>
    </header>;
}
