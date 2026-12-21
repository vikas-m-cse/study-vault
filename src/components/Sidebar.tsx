import {LayoutDashboard,BookOpen,FolderOpen,FileText,Star,BrainCircuit,TrendingUp,CalendarDays,CalendarCheck,ClipboardList,Network,FileSearch,Sparkles,Timer,Settings,Library,X} from "lucide-react";
import { useRef } from "react";
import { useModalFocus } from "../services/useModalFocus";

const groups=[
    {label:"Library",items:[{label:"Dashboard",icon:LayoutDashboard},{label:"Notes",icon:FileText},{label:"My Resources",icon:FolderOpen},{label:"Documents",icon:FileSearch},{label:"Subjects",icon:BookOpen},{label:"Favourites",icon:Star},{label:"Knowledge",icon:Network}]},
    {label:"Study",items:[{label:"Review",icon:BrainCircuit},{label:"Study Planner",icon:CalendarCheck},{label:"Exam Prep",icon:ClipboardList},{label:"Study Assistant",icon:Sparkles},{label:"Timetable",icon:CalendarDays},{label:"Focus Cockpit",icon:Timer},{label:"Progress",icon:TrendingUp}]},
];
type Props={activePage:string;onNavigate:(page:string)=>void;accountLabel?:string};
function NavContents({activePage,onNavigate,accountLabel,mobile,onClose}:Props&{mobile?:boolean;onClose?:()=>void}){
    const initial=(accountLabel?.trim()[0]??"S").toUpperCase();
    return <>
        <div className="ws-brand"><span className="ws-brand-mark"><Library size={22} aria-hidden="true"/></span><div><strong>StudyVault</strong><span>Personal workspace</span></div>{mobile&&<button type="button" className="ws-icon-button ws-nav-close" aria-label="Close navigation" onClick={onClose}><X size={20}/></button>}</div>
        <nav className="ws-nav" aria-label="Workspace navigation">
            {groups.map(group=><div className="ws-nav-group" key={group.label}><p className="ws-nav-label">{group.label}</p>{group.items.map(item=>{const Icon=item.icon;return <button type="button" key={item.label} className={"ws-nav-item"+(activePage===item.label?" is-current":"")} aria-current={activePage===item.label?"page":undefined} onClick={()=>onNavigate(item.label)}><Icon size={18} strokeWidth={1.8} aria-hidden="true"/><span>{item.label}</span></button>;})}</div>)}
        </nav>
        <div className="ws-nav-bottom"><button className={"ws-nav-item"+(activePage==="Settings"?" is-current":"")} type="button" aria-current={activePage==="Settings"?"page":undefined} onClick={()=>onNavigate("Settings")}><Settings size={18} aria-hidden="true"/><span>Settings</span></button><div className="ws-account"><span className="ws-avatar" aria-hidden="true">{initial}</span><div><strong>My account</strong><small title={accountLabel}>{accountLabel??"Signed in"}</small></div></div></div>
    </>;
}
export function Sidebar(props:Props){return <aside className="ws-sidebar"><NavContents {...props}/></aside>;}
export function MobileNavigation({onClose,onNavigate,...props}:Props&{onClose:()=>void}){
    const ref=useRef<HTMLElement>(null);
    useModalFocus(ref,onClose,{initial:".ws-nav-close"});
    return <div className="ws-drawer-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
        <aside className="ws-sidebar ws-drawer" id="mobile-navigation" role="dialog" aria-modal="true" aria-label="Workspace navigation" tabIndex={-1} ref={ref}><NavContents {...props} mobile onClose={onClose} onNavigate={page=>{onClose();onNavigate(page);}}/></aside>
    </div>;
}
