import { workspaceStorage } from "./workspaceScope";
export const UI_PREFERENCES_KEY="studyvault-workspace-ui-v1";
export type WorkspacePreferences={reduceMotion:boolean;quickTools:boolean};
export const DEFAULT_WORKSPACE_PREFERENCES:WorkspacePreferences={reduceMotion:false,quickTools:false};
export function loadWorkspacePreferences():WorkspacePreferences{
    try{const raw=workspaceStorage.getItem(UI_PREFERENCES_KEY);if(raw){const value:unknown=JSON.parse(raw);if(value&&typeof value==="object"&&"reduceMotion" in value&&"quickTools" in value&&typeof value.reduceMotion==="boolean"&&typeof value.quickTools==="boolean")return {reduceMotion:value.reduceMotion,quickTools:value.quickTools};}}catch{/* fallback does not change existing data */}
    return {...DEFAULT_WORKSPACE_PREFERENCES};
}
export function saveWorkspacePreferences(value:WorkspacePreferences):void{
    workspaceStorage.setItem(UI_PREFERENCES_KEY,JSON.stringify(value));
}
