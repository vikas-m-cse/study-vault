import { Component,type ReactNode } from "react";
import { AlertCircle,RefreshCw } from "lucide-react";
export function WorkspaceLoading({page}:{page:string}){return <div className="ws-load-card" role="status"><div className="ws-loading-dot" aria-hidden="true"/><p>Opening {page.toLowerCase()}…</p><div className="ws-load-lines" aria-hidden="true"><i/><i/><i/></div></div>;}
export class WorkspaceBoundary extends Component<{children:ReactNode;page:string},{failed:boolean}>{
    state={failed:false};
    static getDerivedStateFromError(){return {failed:true};}
    render(){return this.state.failed?<section className="ws-load-card" role="alert"><AlertCircle size={25}/><h2>Couldn't open {this.props.page}</h2><p>Your workspace is still available. Try again, or reload if a new application release is waiting.</p><div className="ws-settings-actions"><button type="button" className="ws-primary" onClick={()=>this.setState({failed:false})}><RefreshCw size={16}/> Try again</button><button type="button" className="ws-secondary" onClick={()=>window.location.reload()}>Reload application</button></div></section>:this.props.children;}
}
