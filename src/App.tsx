import { CLOUD_ATTACHMENT_LIMIT_BYTES, CLOUD_ATTACHMENT_LIMIT_LABEL } from "./services/cloudAttachmentLimits";
import PasswordRecoveryScreen from "./components/PasswordRecoveryScreen";
import { recoveryRequested,verifiedRecoveryAccount,markVerifiedRecovery,clearRecovery } from "./services/passwordRecovery";
import { downloadAttachment,openWebResource } from "./services/resourceSafety";

import { useState, useEffect, useCallback, useRef, useSyncExternalStore, lazy, Suspense } from "react";
import type { Session } from "@supabase/supabase-js";
import AuthScreen from "./components/AuthScreen";
import WorkspaceGate from "./components/WorkspaceGate";
import WorkspaceLockGate from "./components/WorkspaceLockGate";
const IncomingSyncCenter=lazy(()=>import("./components/IncomingSyncCenter"));
import { markLocalDraft, finishLocalDraft } from "./services/localDraftGuard";
import { hasWorkspaceLease } from "./services/workspaceLease";
import { isSyncReviewRequested, openSyncReview } from "./services/syncReviewMode";
import { bindWorkspaceAccount, getWorkspaceAccountId, SUBJECTS_INITIALIZED_KEY, workspaceStorage } from "./services/workspaceScope";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import { Sidebar, MobileNavigation } from "./components/Sidebar";
import { useCompactLayout } from "./services/useCompactLayout";
import { hasOpenModal } from "./services/useModalFocus";
import { loadWorkspacePreferences,saveWorkspacePreferences,type WorkspacePreferences } from "./services/workspacePreferences";
import { WorkspaceBoundary,WorkspaceLoading } from "./components/WorkspaceBoundary";
import WorkspaceSettings from "./components/WorkspaceSettings";
import { Topbar } from "./components/Topbar";
const GlobalSearch=lazy(()=>import("./components/GlobalSearch").then(module=>({default:module.GlobalSearch})));
import Dashboard from "./Dashboard";
const Resources=lazy(()=>import("./Resources"));
const Notes=lazy(()=>import("./Notes"));
const AddResourceModal=lazy(()=>import("./components/AddResourceModal").then(module=>({default:module.AddResourceModal})));
import type { Resource } from "./types/resource";
import type { SearchResult } from "./services/search";
import type { Subject } from "./Subjects";
const Subjects=lazy(()=>import("./Subjects"));
const Review=lazy(()=>import("./Review"));
const Progress=lazy(()=>import("./Progress"));
const DailyTimetable=lazy(()=>import("./DailyTimetable"));
const AdaptivePlanner=lazy(()=>import("./AdaptivePlanner"));
const ExamPrep=lazy(()=>import("./ExamPrep"));
const Knowledge=lazy(()=>import("./Knowledge"));
import type { PdfFocus, PdfSourceRef } from "./types/document";
import { isPdfResource } from "./services/documentCore";
const Documents=lazy(()=>import("./Documents"));
const StudyAssistant=lazy(()=>import("./StudyAssistant"));
const FocusCockpit=lazy(()=>import("./FocusCockpit"));
const BackupCenter=lazy(()=>import("./components/BackupCenter"));
import OfflineCenter from "./components/OfflineCenter";
import { offlineStatus,subscribeOffline } from "./services/offline";
const CloudConflictCenter=lazy(()=>import("./components/CloudConflictCenter"));
const StudyVaultToolbar=lazy(()=>import("./components/StudyVaultToolbar"));
import {
    isStorageAvailable,
    loadResources,
    loadSubjects,
    saveResource,
    saveSubjects,
    deleteResource as dbDeleteResource,
} from "./services/storage";
import "./App.css";
import "./premium-motion.css";
import { migrateLocalWorkspaceToCloud, mergeLocalWorkspaceMissingToCloud, type MigrationSummary } from "./services/localWorkspaceMigration";
import {
    restoreCloudWorkspaceToLocal,
    mergeCloudWorkspaceToLocal,
} from "./services/cloudRestore";
import { checkCloudReadiness, type CloudReadiness } from "./services/cloudSync";
import { syncSubjectChanges, syncResource, syncResourceDeletion, flushPendingCloudSync, getPendingCloudChanges, isAttachmentUploadBlocked, SYNC_QUEUE_EVENT } from "./services/cloudAutoSync";

// ---------------------------------------------------------------------------
// Default subjects shown on first launch (before any user data is saved)
// ---------------------------------------------------------------------------

const DEFAULT_SUBJECTS: Subject[] = [
    {
        id: 1,
        name: "Operating Systems",
        description: "Processes, memory management and operating system concepts.",
        color: "blue",
    },
    {
        id: 2,
        name: "Object Oriented Programming",
        description: "Java, classes, objects, inheritance and polymorphism.",
        color: "violet",
    },
    {
        id: 3,
        name: "Data Structures",
        description: "Algorithms, linked lists, stacks, queues and trees.",
        color: "green",
    },
    {
        id: 4,
        name: "Mathematics",
        description: "Linear algebra, calculus and mathematical foundations.",
        color: "orange",
    },
];

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

function App() {
    const [session, setSession] = useState<Session | null>(null);
    const [authLoading, setAuthLoading] = useState(Boolean(supabase));
    const [scopeError, setScopeError] = useState<string | null>(null);
    const [recoveryRoute,setRecoveryRoute]=useState(recoveryRequested);
    const [recoveryAccount,setRecoveryAccount]=useState(verifiedRecoveryAccount);
    const recoveryActive=useRef(recoveryRoute);

    useEffect(() => {
        if (!supabase) return;
        let active = true;
        let observedAuthEvent = false;

        function applySession(nextSession: Session | null) {
            if (!active) return;
            const bound = getWorkspaceAccountId();
            if (bound && nextSession?.user.id !== bound) {
                // Do not rebind in this runtime: old asynchronous writes may still exist.
                setSession(null);
                setAuthLoading(true);
                window.location.reload();
                return;
            }
            try {
                if (nextSession&&!recoveryActive.current) bindWorkspaceAccount(nextSession.user.id);
                setSession(nextSession);
                setAuthLoading(false);
            } catch (error) {
                setScopeError(error instanceof Error ? error.message : "Could not safely open this account.");
                setSession(null);
                setAuthLoading(false);
            }
        }

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
            if(event==="PASSWORD_RECOVERY"&&nextSession){recoveryActive.current=true;markVerifiedRecovery(nextSession.user.id);setRecoveryRoute(true);setRecoveryAccount(nextSession.user.id);}
            observedAuthEvent = true;
            applySession(nextSession);
        });
        supabase.auth.getSession().then(({ data, error }) => {
            if (!active || observedAuthEvent) return;
            if (error) {
                console.error("[StudyVault] Could not restore auth session:", error);
                applySession(null);
                return;
            }
            applySession(data.session);
        }).catch(error => {
            if (!active || observedAuthEvent) return;
            console.error("[StudyVault] Could not restore auth session:", error);
            applySession(null);
        });
        return () => { active = false; subscription.unsubscribe(); };
    }, []);

    if (scopeError) return <div className="app-layout"><div className="app-loading"><p role="alert">{scopeError}</p><button type="button" onClick={() => window.location.reload()}>Reload StudyVault</button></div></div>;
    if (authLoading) return <div className="app-layout"><div className="app-loading"><p>Checking your StudyVault session…</p></div></div>;
    if(recoveryRoute){
        const verified=Boolean(session&&recoveryAccount===session.user.id&&supabase);
        return <PasswordRecoveryScreen email={session?.user.email} verified={verified}
            onUpdate={async password=>{
                if(!verified||!supabase||!session)throw new Error("Recovery session unavailable.");
                const {data,error}=await supabase.auth.getUser();
                if(error||data.user?.id!==session.user.id)throw new Error("Recovery account changed.");
                const updated=await supabase.auth.updateUser({password});if(updated.error)throw updated.error;
            }}
            onExit={async()=>{
                // Remove the intent before sign-out triggers a reload. If sign-out fails,
                // restore the verified intent and keep the recovery gate closed.
                clearRecovery();
                try{if(supabase&&session){const result=await supabase.auth.signOut({scope:verified?"global":"local"});if(result.error)throw result.error;}}
                catch(error){if(recoveryAccount)markVerifiedRecovery(recoveryAccount);throw error;}
                window.location.replace(window.location.origin+"/");
            }}/>;
    }
    if (!isSupabaseConfigured || !session) return <AuthScreen />;

    return (
        <WorkspaceLockGate accountId={session.user.id} onSignOut={async () => {
            if (!supabase) return;
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
            window.location.reload();
        }}>
        <WorkspaceGate accountLabel={session.user.email ?? "Your account"} onSignOut={async () => {
            if (!supabase) return;
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
        }}>
            <WorkspaceEntry session={session} />
        </WorkspaceGate>
        </WorkspaceLockGate>
    );
}

function WorkspaceEntry({ session }: { session: Session }) {
    return isSyncReviewRequested(session.user.id) ? <WorkspaceBoundary page="cloud sync"><Suspense fallback={<WorkspaceLoading page="cloud sync"/>}><IncomingSyncCenter /></Suspense></WorkspaceBoundary> : <WorkspaceApp session={session} />;
}

function WorkspaceApp({ session }: { session: Session }) {
    const [migrationBusy, setMigrationBusy] = useState(false);
    const [migrationMessage, setMigrationMessage] = useState<string | null>(null);
    const [pendingCloudChanges,setPendingCloudChanges]=useState<number|null>(null);
    const [conflictCount,setConflictCount]=useState(0);
    const [blockedAttachmentCount,setBlockedAttachmentCount]=useState(0);
    const [queueIssue,setQueueIssue]=useState("");
    const [syncing,setSyncing]=useState(false);
    const [cloudReadiness,setCloudReadiness]=useState<CloudReadiness>("checking");
    const retryBusy=useRef(false);
    const [isConflictCenterOpen, setIsConflictCenterOpen] = useState(false);
    const [shouldPersistSubjects, setShouldPersistSubjects] = useState(false);
    const previousSubjectsRef = useRef<Subject[]>([]);
    const subjectDraftToken = useRef<string | null>(null);

    const refreshQueue=useCallback(()=>{
        try{const pending=getPendingCloudChanges();setPendingCloudChanges(pending.length);setConflictCount(pending.filter(p=>p.conflict).length);setBlockedAttachmentCount(pending.filter(isAttachmentUploadBlocked).length);setQueueIssue("");}
        catch(e){setPendingCloudChanges(null);setConflictCount(0);setBlockedAttachmentCount(0);setQueueIssue(e instanceof Error?e.message:"Could not verify pending cloud changes.");}
    },[]);
    const retryPending=useCallback(()=>{
        if(!supabase||retryBusy.current||!navigator.onLine){refreshQueue();return;}
        retryBusy.current=true;setSyncing(true);
        void checkCloudReadiness().then(async readiness=>{
            setCloudReadiness(readiness);
            if(readiness==="ready"&&navigator.onLine)await flushPendingCloudSync();
        }).catch(error=>console.warn("[StudyVault] Automatic cloud retry could not run:",error)).finally(()=>{retryBusy.current=false;setSyncing(false);refreshQueue();});
    },[refreshQueue]);
    // Retry when the authenticated app is open; background sync is not required or assumed.
    useEffect(()=>{
        queueMicrotask(()=>{refreshQueue();retryPending();});
        const visible=()=>{if(document.visibilityState==="visible")retryPending();};
        window.addEventListener(SYNC_QUEUE_EVENT,refreshQueue);
        window.addEventListener("online",retryPending);
        window.addEventListener("offline",refreshQueue);
        document.addEventListener("visibilitychange",visible);
        const timer=window.setInterval(retryPending,30_000);
        return ()=>{window.removeEventListener(SYNC_QUEUE_EVENT,refreshQueue);window.removeEventListener("online",retryPending);window.removeEventListener("offline",refreshQueue);document.removeEventListener("visibilitychange",visible);window.clearInterval(timer);};
    },[refreshQueue,retryPending,session.user.id]);

    const handleCloudMigration = useCallback(async () => {
        const confirmed = window.confirm(
            "Upload this browser’s existing StudyVault subjects, notes, folders, resources and timetable to the signed-in account? Local data will not be deleted. Existing cloud data will cause the migration to stop unless it matches a previous interrupted migration. Resource file attachments will also be uploaded."
        );
        if (!confirmed) return;

        setMigrationBusy(true);
        setMigrationMessage(null);
        try {
            const summary: MigrationSummary = await migrateLocalWorkspaceToCloud();
            const total = Object.values(summary.uploaded).reduce((sum, count) => sum + count, 0);
            setMigrationMessage(
                `Uploaded ${total} records, including ${summary.attachmentsUploaded} file attachments.`
            );
        } catch (error) {
            setMigrationMessage(error instanceof Error ? error.message : "Cloud migration failed. Local data remains unchanged.");
        } finally {
            setMigrationBusy(false);
        }
    }, []);


    const handleMergeLocalToCloud = useCallback(async () => {
        const confirmed = window.confirm(
            "Back up records that exist on this device but are missing from your cloud account? Existing cloud records will never be overwritten. Local data will not be deleted. Missing resource attachments will be uploaded."
        );
        if (!confirmed) return;

        setMigrationBusy(true);
        setMigrationMessage(null);
        try {
            const summary = await mergeLocalWorkspaceMissingToCloud();
            const total = Object.values(summary.uploaded).reduce((sum, count) => sum + count, 0);
            setMigrationMessage(
                `Local-to-cloud backup complete: ${total} new records uploaded; ${summary.skippedExistingCloud} existing cloud records preserved; ${summary.attachmentsUploaded} attachments uploaded.`
            );
        } catch (error) {
            setMigrationMessage(
                error instanceof Error
                    ? error.message
                    : "Local-to-cloud backup failed. Your local data remains unchanged."
            );
        } finally {
            setMigrationBusy(false);
        }
    }, []);

    const handleCloudRestore = useCallback(async () => {
        const confirmed = window.confirm(
            "Download this account’s cloud workspace to this device? Restore only works when this device has no existing StudyVault data. Existing local data will never be overwritten."
        );
        if (!confirmed) return;

        setMigrationBusy(true);
        setMigrationMessage(null);
        try {
            const summary = await restoreCloudWorkspaceToLocal();
            const total = Object.values(summary.restored).reduce((sum, count) => sum + count, 0);
            setMigrationMessage(`Restored ${total} records and ${summary.attachmentsDownloaded} file attachments. Reloading StudyVault…`);
            window.location.reload();
        } catch (error) {
            setMigrationMessage(error instanceof Error ? error.message : "Cloud restore failed. Existing local data was not changed.");
            setMigrationBusy(false);
        }
    }, []);

    const handleMergeCloudWorkspace = useCallback(async () => {
        const confirmed = window.confirm(
            "Merge missing subjects, resources, notes, folders and timetable data from your signed-in cloud account into this device? Existing local records will never be overwritten or deleted. Resource attachments will be downloaded where available."
        );
        if (!confirmed) return;

        setMigrationBusy(true);
        setMigrationMessage(null);
        try {
            const summary = await mergeCloudWorkspaceToLocal();
            const total = Object.values(summary.added).reduce((sum, count) => sum + count, 0);
            setMigrationMessage(
                `Cloud merge complete: ${total} records added (subjects ${summary.added.subjects}, resources ${summary.added.resources}, notes ${summary.added.notes}, folders ${summary.added.folders}, timetable ${summary.added.timetable + summary.added.timetable_completions}); ${summary.attachmentsDownloaded} attachments downloaded. Reloading StudyVault…`
            );
            window.location.reload();
        } catch (error) {
            setMigrationMessage(
                error instanceof Error
                    ? error.message
                    : "Cloud workspace merge failed. Existing local data remains unchanged."
            );
            setMigrationBusy(false);
        }
    }, []);

    const handleSignOut = useCallback(async () => {
        if (!supabase) return;
        const { error } = await supabase.auth.signOut();
        if (error) {console.error("[StudyVault] Sign out failed:", error);setMigrationMessage("Could not sign out. Reconnect and try again.");}
        else window.location.reload();
    }, []);

    const [activePage, setActivePage] = useState("Dashboard");
    const compact=useCompactLayout();
    const [mobileNav,setMobileNav]=useState(false);
    const [online,setOnline]=useState(navigator.onLine);
    const [preferences,setPreferences]=useState(loadWorkspacePreferences);
    const offlineState=useSyncExternalStore(subscribeOffline,()=>offlineStatus().state,()=>"unsupported" as const);
    const previousPage=useRef(activePage);
    useEffect(()=>{
        const update=()=>setOnline(navigator.onLine);
        window.addEventListener("online",update);window.addEventListener("offline",update);
        return ()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};
    },[]);
    useEffect(()=>{
        document.title="StudyVault — "+activePage;
        if(previousPage.current!==activePage){
            previousPage.current=activePage;
            const timer=window.setTimeout(()=>{const main=document.getElementById("workspace-main");main?.focus({preventScroll:true});document.documentElement.scrollTop=0;document.body.scrollTop=0;},0);
            return ()=>window.clearTimeout(timer);
        }
    },[activePage]);
    useEffect(()=>{document.documentElement.toggleAttribute("data-ws-reduce-motion",preferences.reduceMotion);return ()=>document.documentElement.removeAttribute("data-ws-reduce-motion");},[preferences.reduceMotion]);
    function changePreferences(next:WorkspacePreferences){
        try{saveWorkspacePreferences(next);setPreferences(next);}
        catch{setMigrationMessage("The appearance preference could not be saved. Previous settings remain unchanged.");}
    }
    const [documentFocus,setDocumentFocus]=useState<PdfFocus|null>(null);
    const [knowledgeFocus,setKnowledgeFocus]=useState<string|null>(null);
    const [examFocus,setExamFocus]=useState<{subjectId:number;topicId:string}|null>(null);
    const [reviewNoteId, setReviewNoteId] = useState<string | null>(null);
    const [reviewReturnPage,setReviewReturnPage]=useState<"Study Planner"|"Progress"|"Dashboard">("Study Planner");
    const [plannedReviewIds, setPlannedReviewIds] = useState<string[] | null>(null);

    const [subjectTargetId, setSubjectTargetId] = useState<number | null>(null);
    const navigate = useCallback((page: string) => {
        setMobileNav(false);
        if (page === activePage) return;

        if (page !== "Documents") setDocumentFocus(null);
        if (page !== "Subjects") setSubjectTargetId(null);
        if (page !== "Knowledge") setKnowledgeFocus(null);
        if (page !== "Exam Prep") setExamFocus(null);
        if (page !== "Review") { setPlannedReviewIds(null); setReviewNoteId(null); }
        setActivePage(page);
    }, [activePage]);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isBackupOpen, setIsBackupOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [notesTarget, setNotesTarget] = useState<{ noteId?: string; folderId?: string } | null>(null);
    const [resourceTargetId, setResourceTargetId] = useState<string | null>(null);
    const storageAvailable = isStorageAvailable();

    // null = still loading from IndexedDB
    const [subjects, setSubjects] = useState<Subject[] | null>(
        () => storageAvailable ? null : DEFAULT_SUBJECTS
    );
    const [resources, setResources] = useState<Resource[] | null>(
        () => storageAvailable ? null : []
    );

    const openPdf=useCallback((id:string,source?:PdfSourceRef)=>{setResourceTargetId(null);setDocumentFocus({resourceId:id,page:source?.page,source});navigate("Documents");},[navigate]);
    const openMaterial=useCallback((id:string)=>{const resource=resources?.find(r=>r.id===id);if(resource&&isPdfResource(resource))openPdf(id);else{setResourceTargetId(id);navigate("My Resources");}},[resources,openPdf,navigate]);
    const openDocumentSource=useCallback((source:PdfSourceRef)=>openPdf(source.resourceId,source),[openPdf]);
    const [isAddResourceOpen, setIsAddResourceOpen] = useState(false);
    const [addResourceSubjectId,setAddResourceSubjectId]=useState<number|undefined>(undefined);
    const [editingResource, setEditingResource] = useState<Resource | null>(null);
    const [storageError, setStorageError] = useState<string | null>(
        () => storageAvailable
            ? null
            : "Your browser does not support IndexedDB. Data will not be saved between sessions."
    );

    // -----------------------------------------------------------------------
    // Load persisted data on mount
    // -----------------------------------------------------------------------

    useEffect(() => {
        if (!storageAvailable) return;

        let cancelled = false;

        async function loadData() {
            try {
                const [savedSubjects, savedResources] = await Promise.all([
                    loadSubjects(),
                    loadResources(),
                ]);

                if (cancelled) return;

                // Keep starter subjects in memory only until the user edits them.
                // A fresh device must remain empty so cloud restore can populate it.
                previousSubjectsRef.current = savedSubjects;
                setShouldPersistSubjects(false); // Opening an existing workspace is not a new edit.
                setSubjects(savedSubjects.length > 0 || workspaceStorage.getItem(SUBJECTS_INITIALIZED_KEY) === "true" ? savedSubjects : DEFAULT_SUBJECTS);
                setResources(savedResources);
            } catch (err) {
                if (cancelled) return;
                console.error("[StudyVault] Failed to load from IndexedDB:", err);
                setStorageError(
                    "Could not load saved data. Your work this session will not be persisted."
                );
                setSubjects(DEFAULT_SUBJECTS);
                setResources([]);
            }
        }

        loadData();
        return () => { cancelled = true; };
    }, [storageAvailable]);

    // -----------------------------------------------------------------------
    // Persist subjects whenever they change (skip initial null)
    // -----------------------------------------------------------------------

    useEffect(() => {
        if (subjects === null || !shouldPersistSubjects) return;
        if (!isStorageAvailable()) return;

        const token = subjectDraftToken.current;
        saveSubjects(subjects).then(async () => {
            workspaceStorage.setItem(SUBJECTS_INITIALIZED_KEY, "true");
            const previous = previousSubjectsRef.current;
            previousSubjectsRef.current = subjects;
            try {
                const syncing = syncSubjectChanges(subjects, previous);
                if (token) finishLocalDraft("subjects", token);
                await syncing;
            } catch (err) {
                console.error("[StudyVault] Cloud subject sync failed; local data is safe:", err);
                setMigrationMessage("Saved on this device. Cloud subject sync will need a retry.");
            }
        }).catch((err) => {
            console.error("[StudyVault] Failed to save subjects:", err);
        });
    }, [subjects, shouldPersistSubjects]);

    useEffect(() => {
        const handleShortcut = (event: KeyboardEvent) => {
            if(event.defaultPrevented||event.repeat||hasOpenModal())return;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setIsSearchOpen(true);
                return;
            }

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
                event.preventDefault();
                setEditingResource(null);
                setIsAddResourceOpen(true);
            }
        };
        window.addEventListener("keydown", handleShortcut);
        return () => window.removeEventListener("keydown", handleShortcut);
    }, []);

    // -----------------------------------------------------------------------
    // Handlers
    // -----------------------------------------------------------------------

    const handleAddResource = useCallback(() => {
        setAddResourceSubjectId(undefined);
        setEditingResource(null);
        setIsAddResourceOpen(true);
    }, []);

    const handleEditResource = useCallback((resource: Resource) => {
        setAddResourceSubjectId(undefined);
        setEditingResource(resource);
        setIsAddResourceOpen(true);
    }, []);

    const handleSaveResource = useCallback(async (savedResource: Resource) => {
        if (!isStorageAvailable()) {
            throw new Error("IndexedDB is unavailable. This resource was not saved.");
        }

        try {
            await saveResource(savedResource);
        } catch (err) {
            console.error("[StudyVault] Failed to persist resource:", err);
            throw new Error("StudyVault could not save this resource locally.", { cause: err });
        }

        try {
            await syncResource(savedResource);
            if(savedResource.file&&savedResource.file.size>CLOUD_ATTACHMENT_LIMIT_BYTES)setMigrationMessage(`Resource saved on this device only: it exceeds the configured ${CLOUD_ATTACHMENT_LIMIT_LABEL} cloud limit. Keep an independent copy.`);
        } catch (err) {
            console.error("[StudyVault] Cloud resource sync failed; local data is safe:", err);
            setMigrationMessage("Resource saved on this device, but cloud sync failed. Retry when online.");
        }

        setResources((previous) => {
            if (previous === null) return [savedResource];

            const exists = previous.some((r) => r.id === savedResource.id);
            return exists
                ? previous.map((r) => (r.id === savedResource.id ? savedResource : r))
                : [savedResource, ...previous];
        });
        setIsAddResourceOpen(false);
        setEditingResource(null);
    }, []);

    const handleOpenTimetableResource = useCallback((id: string) => {
        const resource = resources?.find((item) => item.id === id);
        if (!resource) return;
        if (isPdfResource(resource)) { openPdf(id); return; }

        // External navigation and downloads occur only in the user's gesture.
        try{
            if(resource.type!=="Note"&&resource.file){downloadAttachment(resource.file,resource.file.name);return;}
            if(resource.type!=="Note"&&resource.url){openWebResource(resource.url);return;}
        }catch(error){setMigrationMessage(error instanceof Error?error.message:"Could not open this resource.");return;}
        setResourceTargetId(id);
        navigate("My Resources");
    }, [resources, navigate, openPdf]);

    const handleDeleteResource = useCallback(async (id: string) => {
        if (!isStorageAvailable()) {
            throw new Error("IndexedDB is unavailable. This resource was not deleted.");
        }

        try {
            await dbDeleteResource(id);
        } catch (err) {
            console.error("[StudyVault] Failed to delete resource from IndexedDB:", err);
            throw new Error("StudyVault could not delete this resource locally.", { cause: err });
        }

        try {
            await syncResourceDeletion(id);
        } catch (err) {
            console.error("[StudyVault] Cloud resource deletion sync failed:", err);
            setMigrationMessage("Resource deleted on this device, but cloud deletion sync failed.");
        }

        setResources((previous) =>
            previous ? previous.filter((r) => r.id !== id) : previous
        );
    }, []);

    const handleCloseModal = useCallback(() => {
        setIsAddResourceOpen(false);
        setEditingResource(null);
    }, []);

    const handleSetSubjects: React.Dispatch<React.SetStateAction<Subject[]>> = useCallback(
        (action) => {
            subjectDraftToken.current = markLocalDraft("subjects");
            setShouldPersistSubjects(true);
            setSubjects((prev) => {
                const current = prev ?? DEFAULT_SUBJECTS;
                return typeof action === "function" ? action(current) : action;
            });
        },
        []
    );

    // Starter subjects stay virtual until a user explicitly adds material to one.
    // Adopt them at that point so noteStorage's subject relationship is valid.
    async function ensureSubjectStored(id:number) {
        const stored=await loadSubjects();
        if(stored.some(subject=>subject.id===id))return;
        if(!subjects?.some(subject=>subject.id===id)||stored.length||workspaceStorage.getItem(SUBJECTS_INITIALIZED_KEY)==="true")throw new Error("The selected subject has not been saved yet.");
        const token=markLocalDraft("subjects");
        try {
            await saveSubjects(subjects);
            workspaceStorage.setItem(SUBJECTS_INITIALIZED_KEY,"true");
            previousSubjectsRef.current=subjects;
            const syncing=syncSubjectChanges(subjects,stored);
            void syncing.catch(error=>console.error("[StudyVault] Starter subjects stored locally; cloud sync pending:",error));
        } finally { finishLocalDraft("subjects",token); }
    }

    const handleSearchSelect = useCallback((result: SearchResult) => {
        setSearchQuery("");
        setIsSearchOpen(false);

        if (result.type === "Note") {
            setNotesTarget(result.legacy ? { noteId: result.id } : { noteId: result.id });
            navigate("Notes");
        } else if (result.type === "Resource") {
            openMaterial(result.id);
        } else if (result.type === "Subject") {
            setSubjectTargetId(Number(result.id));
            navigate("Subjects");
        } else {
            setNotesTarget({ folderId: result.id });
            navigate("Notes");
        }
    }, [navigate,openMaterial]);

    // -----------------------------------------------------------------------
    // Loading guard — show nothing until IndexedDB data is ready
    // -----------------------------------------------------------------------

    if (subjects === null || resources === null) {
        return (
            <div className="app-layout">
                <div className="app-loading">
                    <p>Loading StudyVault…</p>
                </div>
            </div>
        );
    }

    // -----------------------------------------------------------------------
    // Render
    // -----------------------------------------------------------------------

    return (
        <div className={"ws-layout"+(preferences.reduceMotion?" ws-reduce-motion":"")}>
            <a className="ws-skip-link" href="#workspace-main">Skip to study content</a>
            {!compact&&<Sidebar activePage={activePage} onNavigate={navigate} accountLabel={session.user.email}/>}
            {compact&&mobileNav&&<MobileNavigation activePage={activePage} onNavigate={navigate} accountLabel={session.user.email} onClose={()=>setMobileNav(false)}/>}
            <div className="ws-content">
                <Topbar activePage={activePage} compact={compact} navigationOpen={mobileNav} onOpenNavigation={()=>setMobileNav(true)}
                    onAddResource={handleAddResource} onOpenBackup={()=>setIsBackupOpen(true)} onOpenSearch={()=>setIsSearchOpen(true)}
                    onOpenSettings={()=>navigate("Settings")} online={online} pending={pendingCloudChanges} conflicts={conflictCount} cloudReadiness={cloudReadiness}/>
                {offlineState==="update-ready"&&<div className="ws-notice" role="status">An application update is ready. Save your work and close all StudyVault tabs before reopening.<button className="ws-link-button" type="button" onClick={()=>navigate("Settings")}>Device settings</button></div>}
                {migrationMessage&&<div className="ws-notice" role="status">{migrationMessage}<button type="button" className="ws-link-button" onClick={()=>setMigrationMessage(null)}>Dismiss</button></div>}
                {storageError&&<div className="ws-notice is-error" role="alert">{storageError}</div>}
                {queueIssue&&activePage!=="Settings"&&<div className="ws-notice is-error" role="alert">{queueIssue}<button type="button" className="ws-link-button" onClick={()=>navigate("Settings")}>Device settings</button></div>}
                <main className="ws-page" id="workspace-main" tabIndex={-1}>
                  <WorkspaceBoundary page={activePage} key={activePage}><Suspense fallback={<WorkspaceLoading page={activePage}/>}>
                    {activePage === "Dashboard" ? (
                        <Dashboard
                            resources={resources}
                            subjects={subjects}
                            onAddResource={handleAddResource}
                            onOpenReview={(ids)=>{setReviewReturnPage("Dashboard");setReviewNoteId(null);setPlannedReviewIds(ids??null);navigate("Review");}}
                            onOpenPlanner={()=>navigate("Study Planner")}
                            onOpenFocus={()=>navigate("Focus Cockpit")}
                            onOpenExam={(subjectId,topicId)=>{setExamFocus(subjectId!==undefined&&topicId?{subjectId,topicId}:null);navigate("Exam Prep");}}
                            onOpenProgress={()=>navigate("Progress")}
                            onOpenResources={(id)=>{setResourceTargetId(id??null);navigate("My Resources");}}
                            onOpenSubject={id=>{setSubjectTargetId(id);navigate("Subjects");}}
                            onOpenNotes={()=>navigate("Notes")}
                            onOpenPdf={openPdf}
                        />
                    ) : activePage === "Study Planner" ? (
                        <AdaptivePlanner subjects={subjects}
                            onOpenReview={(ids) => { setReviewReturnPage("Study Planner");setReviewNoteId(null); setPlannedReviewIds(ids); navigate("Review"); }}
                            onOpenSubject={(id) => { setSubjectTargetId(id); navigate("Subjects"); }}
                            onOpenTimetable={() => navigate("Timetable")}
                            onOpenFocus={() => navigate("Focus Cockpit")}
                            onOpenExamTopic={(subjectId,topicId)=>{setExamFocus({subjectId,topicId});navigate("Exam Prep");}} />
                    ) : activePage === "Exam Prep" ? (
                        <ExamPrep subjects={subjects} resources={resources} focusSubjectId={examFocus?.subjectId??null} focusTopicId={examFocus?.topicId??null} onOpenNote={(id)=>{setNotesTarget({noteId:id});navigate("Notes");}} onOpenResource={openMaterial} onOpenDocumentSource={openDocumentSource} onOpenPlanner={()=>navigate("Study Planner")}/>
                    ) : activePage === "Documents" ? (
                        <Documents key={JSON.stringify(documentFocus)} resources={resources} subjects={subjects} focus={documentFocus} onOpenNote={id=>{setNotesTarget({noteId:id});navigate("Notes");}} onOpenExam={()=>navigate("Exam Prep")} onOpenResources={()=>navigate("My Resources")}/>
                    ) : activePage === "Study Assistant" ? (
                        <StudyAssistant resources={resources} subjects={subjects} onOpenNote={id=>{setNotesTarget({noteId:id});navigate("Notes");}} onOpenDocument={openDocumentSource} onOpenDocuments={()=>navigate("Documents")}/>
                    ) : activePage === "Knowledge" ? (
                        <Knowledge subjects={subjects} focusNoteId={knowledgeFocus} onOpenNote={id=>{setNotesTarget({noteId:id});navigate("Notes");}} onOpenReview={id=>{setPlannedReviewIds(null);setReviewNoteId(id);navigate("Review");}}/>
                    ) : activePage === "Subjects" ? (
                        <Subjects
                            key={subjectTargetId??"subjects"}
                            subjects={subjects}
                            setSubjects={handleSetSubjects}
                            resources={resources}
                            focusSubjectId={subjectTargetId}
                            onEnsureSubject={ensureSubjectStored}
                            onAddResource={(id)=>{setAddResourceSubjectId(id);setEditingResource(null);setIsAddResourceOpen(true);}}
                            onOpenResource={openMaterial}
                            onOpenNote={(id) => { setNotesTarget({ noteId: id }); navigate("Notes"); }}
                        />
                    ) : activePage === "My Resources" ? (
                        <Resources
                            resources={resources}
                            subjects={subjects}
                            onAddResource={handleAddResource}
                            onEditResource={handleEditResource}
                            onDeleteResource={handleDeleteResource}
                            focusResourceId={resourceTargetId}
                            onOpenPdf={openPdf}
                        />
                    ) : activePage === "Notes" ? (
                        <Notes
                            key="notes"
                            resources={resources}
                            subjects={subjects}
                            openNoteId={notesTarget?.noteId}
                            openFolderId={notesTarget?.folderId}
                            onOpenDocumentSource={openDocumentSource}
                            onOpenKnowledge={(noteId)=>{setKnowledgeFocus(noteId);navigate("Knowledge");}}
                            onOpenReview={(noteId) => {
                                setPlannedReviewIds(null);
                                setReviewNoteId(noteId);
                                navigate("Review");
                            }}
                        />
                    ) : activePage === "Favourites" ? (
                        <Notes
                            key="favourites"
                            resources={resources}
                            subjects={subjects}
                            initialFilter="favourites"
                            onOpenDocumentSource={openDocumentSource}
                        />
                     ) : activePage === "Progress" ? (
                        <Progress subjects={subjects} onOpenReview={(ids)=>{setReviewReturnPage("Progress");setReviewNoteId(null);setPlannedReviewIds(ids??null);navigate("Review");}} onOpenExamTopic={(subjectId,topicId)=>{setExamFocus({subjectId,topicId});navigate("Exam Prep");}} onOpenPlanner={()=>navigate("Study Planner")} onOpenFocus={()=>navigate("Focus Cockpit")} onOpenNotes={()=>navigate("Notes")} />
                    ) : activePage === "Focus Cockpit" ? null : activePage === "Timetable" ? (
                        <DailyTimetable resources={resources} subjects={subjects} onOpenResource={handleOpenTimetableResource} />
                    ) : activePage === "Review" ? (
                        <Review
                            resources={resources}
                            subjects={subjects}
                            focusNoteId={reviewNoteId}
                            plannedConceptIds={plannedReviewIds}
                            onBackToPlanner={() => navigate(reviewReturnPage)}
                            plannedReturnLabel={reviewReturnPage==="Progress"?"learning analytics":reviewReturnPage==="Dashboard"?"dashboard":"study planner"}
                        />
                    ) : activePage==="Settings" ? (
                        <WorkspaceSettings account={session.user.email??"Signed in"} preferences={preferences} onPreferences={changePreferences} busy={migrationBusy||syncing} online={online} cloudReady={cloudReadiness==="ready"}
                            onBackup={()=>setIsBackupOpen(true)} onMigrate={handleCloudMigration} onUploadMissing={handleMergeLocalToCloud} onReceiveMissing={handleMergeCloudWorkspace} onRestore={handleCloudRestore} onSignOut={handleSignOut}>
                            <OfflineCenter cloudReadiness={cloudReadiness} pending={pendingCloudChanges} conflicts={conflictCount} blockedAttachments={blockedAttachmentCount} syncing={syncing} queueIssue={queueIssue} onRetry={retryPending} canReview={cloudReadiness==="ready"&&hasWorkspaceLease()&&!migrationBusy&&!syncing} onReview={()=>{
                                if(!window.confirm("Save open edits before reviewing cloud changes and study-state checkpoints. StudyVault will reload into the synchronization screen."))return;
                                try{openSyncReview();}catch(error){setMigrationMessage(error instanceof Error?error.message:"Could not open cloud review.");}
                            }}/>
                            {conflictCount>0&&<div className="ws-notice is-error" role="status">{conflictCount} cloud conflict(s) need your decision.<button className="ws-secondary" type="button" onClick={()=>setIsConflictCenterOpen(true)}>Review sync conflicts</button></div>}
                        </WorkspaceSettings>
                    ):null}
                  </Suspense></WorkspaceBoundary>
                  <WorkspaceBoundary page="Focus Cockpit"><Suspense fallback={activePage==="Focus Cockpit"?<WorkspaceLoading page="Focus Cockpit"/>:null}><FocusCockpit subjects={subjects} onOpenReview={()=>navigate("Review")} isActive={activePage==="Focus Cockpit"}/></Suspense></WorkspaceBoundary>
                </main>
            </div>

            <WorkspaceBoundary page="dialog"><Suspense fallback={<div className="ws-modal-loading" role="status">Opening dialog…</div>}>
            {isAddResourceOpen && (
                <AddResourceModal
                    subjects={subjects}
                    onClose={handleCloseModal}
                    onSave={handleSaveResource}
                    initialResource={editingResource ?? undefined}
                    defaultSubjectId={addResourceSubjectId}
                />
            )}

            {isBackupOpen && <BackupCenter onClose={() => setIsBackupOpen(false)} />}
            {isConflictCenterOpen && <CloudConflictCenter onClose={() => setIsConflictCenterOpen(false)} />}

            {preferences.quickTools&&!compact&&<StudyVaultToolbar
                activePage={activePage}
                onNavigate={navigate}
                onAddResource={handleAddResource}
                onOpenSearch={() => setIsSearchOpen(true)}
            />}

            {isSearchOpen&&<GlobalSearch
                isOpen={isSearchOpen}
                query={searchQuery}
                resources={resources}
                subjects={subjects}
                onQueryChange={setSearchQuery}
                onClose={() => {
                    setIsSearchOpen(false);
                    setSearchQuery("");
                }}
                onSelect={handleSearchSelect}
            />}
            </Suspense></WorkspaceBoundary>
        </div>
    );
}

export default App;
