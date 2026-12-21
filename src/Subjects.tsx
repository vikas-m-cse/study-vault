import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, ArrowLeft, ArrowRight, BookOpen, FileText, FolderOpen, Image, LayoutGrid, Link, List, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import type { Resource } from "./types/resource";
import type { Note } from "./types/note";
import { createNote, getAllNotes } from "./services/noteStorage";
import { plainTextToTipTapDocument } from "./services/noteSerialization";
import { syncNote } from "./services/cloudAutoSync";
import { useModalFocus } from "./services/useModalFocus";
import "./subject-workspace.css";

export type Subject = { id: number; name: string; description: string; color: string };
type Props = {
    subjects: Subject[];
    setSubjects: React.Dispatch<React.SetStateAction<Subject[]>>;
    resources: Resource[];
    focusSubjectId?: number | null;
    onOpenResource?: (resourceId: string) => void;
    onOpenNote?: (noteId: string) => void;
    onAddResource?: (subjectId: number) => void;
    onEnsureSubject?: (subjectId: number) => Promise<void>;
};
type MaterialFilter = "all" | "notes" | "resources";
type Material = { id: string; title: string; description: string; kind: Resource["type"] | "Study note"; date: string; isNote: boolean };
const colors = ["blue", "violet", "green", "orange"];
const subjectTone = (color: string) => colors.includes(color) ? color : "blue";
const glyph = (kind: Material["kind"]) => kind === "Image" ? Image : kind === "Link" ? Link : kind === "Study note" || kind === "Note" || kind === "PDF" ? FileText : FolderOpen;
function formatDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
function plural(count: number, noun: string) { return count + " " + noun + (count === 1 ? "" : "s"); }

function SubjectForm({ subject, onClose, onSave }: { subject?: Subject; onClose: () => void; onSave: (name: string, description: string) => void }) {
    const [name, setName] = useState(subject?.name ?? "");
    const [description, setDescription] = useState(subject?.description ?? "");
    const ref = useRef<HTMLFormElement>(null);
    useModalFocus(ref, onClose, { initial: "#sv-subject-name" });
    return <div className="sv-subject-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <form ref={ref} role="dialog" aria-modal="true" tabIndex={-1} aria-label={subject ? "Edit subject" : "Add subject"} className="sv-subject-modal" onSubmit={e => { e.preventDefault(); if (name.trim()) onSave(name.trim(), description.trim()); }}>
            <header><div><h2>{subject ? "Edit subject" : "Add a subject"}</h2><p>Keep your course material together.</p></div><button type="button" className="sv-subject-icon-button" aria-label="Close form" onClick={onClose}><X size={20}/></button></header>
            <label htmlFor="sv-subject-name">Subject name</label><input id="sv-subject-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Operating Systems" maxLength={100} required />
            <label htmlFor="sv-subject-description">Description <span>(optional)</span></label><textarea id="sv-subject-description" value={description} onChange={e => setDescription(e.target.value)} placeholder="What are you learning in this subject?" maxLength={600} rows={4}/>
            <footer><button type="button" className="sv-subject-button" onClick={onClose}>Cancel</button><button type="submit" className="sv-subject-button sv-subject-primary" disabled={!name.trim()}>{subject ? "Save changes" : "Create subject"}</button></footer>
        </form>
    </div>;
}
export default function Subjects({ subjects, setSubjects, resources, focusSubjectId = null, onOpenResource, onOpenNote, onAddResource, onEnsureSubject }: Props) {
    const [search, setSearch] = useState("");
    const [form, setForm] = useState<"add" | Subject | null>(null);
    const [view, setView] = useState<"grid" | "list">("grid");
    const [sort, setSort] = useState<"recent" | "name">("recent");
    const [openedId, setOpenedId] = useState<number | null>(focusSubjectId);
    const [notes, setNotes] = useState<Note[]>([]);
    const [notesLoading, setNotesLoading] = useState(true);
    const [notesIssue, setNotesIssue] = useState("");
    const [materialFilter, setMaterialFilter] = useState<MaterialFilter>("all");
    const [materialSearch, setMaterialSearch] = useState("");
    const [creating, setCreating] = useState(false);
    const [createIssue, setCreateIssue] = useState("");
    useEffect(() => {
        let active = true;
        getAllNotes().then(all => { if (active) setNotes(all.filter(note => note.status === "active")); }).catch(() => { if (active) setNotesIssue("Notes could not be loaded from this device."); }).finally(() => { if (active) setNotesLoading(false); });
        return () => { active = false; };
    }, []);
    const counts = useMemo(() => {
        const map = new Map(subjects.map(subject => [subject.id, { notes: 0, resources: 0 }]));
        for (const note of notes) { const count = note.subjectId === undefined ? undefined : map.get(note.subjectId); if (count) count.notes += 1; }
        for (const resource of resources) { const count = map.get(resource.subjectId); if (count) count.resources += 1; }
        return map;
    }, [subjects, notes, resources]);
    const visibleSubjects = useMemo(() => {
        const query = search.trim().toLowerCase();
        return subjects.filter(subject => (subject.name + " " + subject.description).toLowerCase().includes(query)).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : b.id - a.id);
    }, [subjects, search, sort]);
    const opened = subjects.find(subject => subject.id === openedId);
    const subjectNotes = notes.filter(note => note.subjectId === openedId);
    const subjectResources = resources.filter(resource => resource.subjectId === openedId);
    const allMaterial: Material[] = [
        ...subjectNotes.map(note => ({ id: note.id, title: note.title, description: note.plainText.trim().replace(/\s+/g, " ").slice(0, 140) || "Personal note", kind: "Study note" as const, date: note.updatedAt, isNote: true })),
        ...subjectResources.map(resource => ({ id: resource.id, title: resource.title, description: resource.description.trim() || (resource.file?.name ?? ""), kind: resource.type, date: resource.createdAt, isNote: false })),
    ];
    const query = materialSearch.trim().toLowerCase();
    const visibleMaterial = allMaterial.filter(item => (materialFilter === "all" || (materialFilter === "notes") === item.isNote) && (item.title + " " + item.description + " " + item.kind).toLowerCase().includes(query)).sort((a,b) => b.date.localeCompare(a.date));
    function openSubject(id: number, filter: MaterialFilter = "all") { setOpenedId(id); setMaterialFilter(filter); setMaterialSearch(""); setCreateIssue(""); }
    function closeSubject() { setOpenedId(null); setMaterialSearch(""); setMaterialFilter("all"); setCreateIssue(""); }
    function saveSubject(name: string, description: string) {
        const edited = form;
        if (edited && edited !== "add") setSubjects(current => current.map(subject => subject.id === edited.id ? { ...subject, name, description } : subject));
        else setSubjects(current => [...current, { id: Date.now(), name, description, color: colors[current.length % colors.length] }]);
        setForm(null);
    }
    function deleteSubject(subject: Subject) {
        if (window.confirm('Delete "' + subject.name + '"? The subject will be removed from your library.')) { setSubjects(current => current.filter(item => item.id !== subject.id)); if (openedId === subject.id) closeSubject(); }
    }
    async function newNote(subjectId: number) {
        if (creating || !onOpenNote) return;
        setCreating(true); setCreateIssue("");
        try {
            const now = new Date().toISOString();
            const note: Note = { id: crypto.randomUUID(), title: "Untitled note", content: plainTextToTipTapDocument(""), plainText: "", subjectId, tags: [], pinned: false, favourite: false, status: "active", createdAt: now, updatedAt: now, linkedNoteIds: [] };
            await onEnsureSubject?.(subjectId);
            await createNote(note);
            void syncNote(note).catch(error => console.error("[StudyVault] Note saved locally; cloud sync pending:", error));
            setNotes(current => [note, ...current]);
            onOpenNote(note.id);
        } catch (error) { console.error("[StudyVault] Subject note creation failed:",error); setCreateIssue("The note could not be created on this device. Please retry."); }
        finally { setCreating(false); }
    }
    const formDialog = form && <SubjectForm key={form === "add" ? "add" : form.id} subject={form === "add" ? undefined : form} onClose={() => setForm(null)} onSave={saveSubject}/>;
    if (opened) {
        const tone = subjectTone(opened.color);
        const tabs = [{id:"all",label:"All material",count:allMaterial.length},{id:"notes",label:"Notes",count:subjectNotes.length},{id:"resources",label:"Resources",count:subjectResources.length}] as const;
        return <div className="sv-subjects sv-subject-detail">
            <button type="button" className="sv-subject-back" onClick={closeSubject}><ArrowLeft size={16}/> All subjects</button>
            <header className={"sv-subject-detail-hero sv-subject-tone-"+tone}>
                <div className="sv-subject-detail-identity"><span className="sv-subject-emblem"><BookOpen size={27} strokeWidth={1.8}/></span><div><h1>{opened.name}</h1><p>{opened.description || "Keep your course notes and resources in one place."}</p></div></div>
                <div className="sv-subject-detail-actions">
                    <button type="button" className="sv-subject-icon-button" aria-label={"Edit "+opened.name} title="Edit subject" onClick={() => setForm(opened)}><Pencil size={17}/></button>
                    {onOpenNote && <button type="button" className="sv-subject-button" onClick={() => void newNote(opened.id)} disabled={creating}><FileText size={17}/>{creating?"Creating…":"New note"}</button>}
                    {onAddResource && <button type="button" className="sv-subject-button sv-subject-primary" onClick={() => onAddResource(opened.id)}><Plus size={18}/> Add resource</button>}
                </div>
            </header>
            {createIssue && <p className="sv-subject-alert" role="alert">{createIssue}</p>}
            {notesIssue && <p className="sv-subject-alert" role="alert">{notesIssue}</p>}
            <section className="sv-subject-library" aria-labelledby="sv-material-title">
                <div className="sv-subject-library-title"><h2 id="sv-material-title">Learning material</h2><span>{notesLoading?"Loading notes…":plural(allMaterial.length,"item")}</span></div>
                <div className="sv-material-toolbar">
                    <div className="sv-material-filters" role="group" aria-label="Material type">{tabs.map(tab => <button type="button" key={tab.id} aria-pressed={materialFilter === tab.id} className={materialFilter === tab.id ? "is-active" : ""} onClick={() => setMaterialFilter(tab.id)}>{tab.label}<span>{notesLoading && tab.id !== "resources" ? "…" : tab.count}</span></button>)}</div>
                    <label className="sv-subject-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Search subject material" placeholder="Search material…" value={materialSearch} onChange={e => setMaterialSearch(e.target.value)}/></label>
                </div>
                {visibleMaterial.length > 0 ? <div className="sv-material-table">
                    <div className="sv-material-labels" aria-hidden="true"><span>Name</span><span>Type</span><span>Updated / added</span><span/></div>
                    <ul className="sv-material-list">{visibleMaterial.map(item => { const Icon = glyph(item.kind); return <li key={(item.isNote?"note:":"resource:")+item.id}><button type="button" className="sv-material-row" aria-label={(item.isNote?"Open note ":"Open resource ")+item.title} disabled={item.isNote?!onOpenNote:!onOpenResource} onClick={() => item.isNote ? onOpenNote?.(item.id) : onOpenResource?.(item.id)}>
                        <span className="sv-material-name"><span className={"sv-material-icon "+(item.kind==="PDF"?"is-pdf":item.isNote?"is-note":item.kind==="Link"?"is-link":"")}><Icon size={20} strokeWidth={1.8}/></span><span><strong>{item.title}</strong>{item.description && <small>{item.description}</small>}<small className="sv-material-mobile-meta">{item.kind} · {formatDate(item.date)}</small></span></span><span className="sv-material-kind">{item.kind}</span><span className="sv-material-date">{formatDate(item.date)}</span><ArrowRight className="sv-material-arrow" size={17}/>
                    </button></li>;})}</ul></div>
                    : <div className="sv-subject-empty"><span className="sv-subject-empty-icon">{query?<Search size={25}/>:materialFilter==="notes"?<FileText size={25}/>:<FolderOpen size={25}/>}</span><h3>{notesLoading&&materialFilter!=="resources"?"Loading material…":query?"No matching material":materialFilter==="notes"?"No notes yet":materialFilter==="resources"?"No resources yet":"Start your subject library"}</h3><p>{query?"Try a different search term.":materialFilter==="notes"?"Create a note to capture what you’re learning.":materialFilter==="resources"?"Add a PDF, file, or link to this subject.":"Bring your notes and course materials together."}</p>
                    {query?<button type="button" className="sv-subject-button" onClick={()=>setMaterialSearch("")}>Clear search</button>:!notesLoading&&(materialFilter==="notes"&&onOpenNote?<button type="button" className="sv-subject-button sv-subject-primary" onClick={()=>void newNote(opened.id)} disabled={creating}><Plus size={16}/> New note</button>:onAddResource&&<button type="button" className="sv-subject-button sv-subject-primary" onClick={()=>onAddResource(opened.id)}><Plus size={16}/> Add resource</button>)}</div>}
            </section>
            {formDialog}
        </div>;
    }
    return <div className="sv-subjects sv-subject-overview">
        <header className="sv-subject-heading"><div><h1>Subjects</h1><p>Your courses, notes and resources, organized in one place.</p></div><button type="button" className="sv-subject-button sv-subject-primary" onClick={()=>setForm("add")}><Plus size={19}/> Add subject</button></header>
        {notesIssue && <p className="sv-subject-alert" role="alert">{notesIssue}</p>}
        <div className="sv-subject-toolbar"><label className="sv-subject-search"><Search size={18} aria-hidden="true"/><input type="search" aria-label="Search subjects" placeholder="Search subjects…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
            <div className="sv-subject-tools"><span className="sv-subject-count">{plural(visibleSubjects.length,"subject")}</span><button type="button" className="sv-subject-button sv-subject-sort" aria-label={"Sort subjects: "+(sort==="recent"?"recent":"name")} onClick={()=>setSort(current=>current==="recent"?"name":"recent")}><ArrowUpDown size={17}/>{sort==="recent"?"Recent":"A–Z"}</button><div className="sv-subject-view" role="group" aria-label="Subject view"><button type="button" aria-label="Card view" aria-pressed={view==="grid"} onClick={()=>setView("grid")}><LayoutGrid size={18}/></button><button type="button" aria-label="List view" aria-pressed={view==="list"} onClick={()=>setView("list")}><List size={19}/></button></div></div>
        </div>
        {visibleSubjects.length?<div className={"sv-subject-grid "+(view==="list"?"is-list":"")}>{visibleSubjects.map(subject=>{
            const count=counts.get(subject.id)??{notes:0,resources:0};
            return <article className={"sv-subject-card sv-subject-tone-"+subjectTone(subject.color)} key={subject.id} data-subject-id={subject.id}>
                <div className="sv-subject-card-top"><span className="sv-subject-emblem"><BookOpen size={23} strokeWidth={1.8}/></span><div className="sv-subject-card-tools"><button type="button" className="sv-subject-icon-button" aria-label={"Edit "+subject.name} title="Edit subject" onClick={()=>setForm(subject)}><Pencil size={16}/></button><button type="button" className="sv-subject-icon-button sv-subject-delete" aria-label={"Delete "+subject.name} title="Delete subject" onClick={()=>deleteSubject(subject)}><Trash2 size={16}/></button></div></div>
                <button type="button" className="sv-subject-card-link" aria-label={"Open "+subject.name} onClick={()=>openSubject(subject.id)}><span><span className="sv-subject-name">{subject.name}</span><span className="sv-subject-description">{subject.description||"No description"}</span></span><ArrowRight size={20}/></button>
                <div className="sv-subject-card-footer"><button type="button" onClick={()=>openSubject(subject.id,"notes")} aria-label={subject.name+" notes"}><FileText size={16}/>{notesLoading?"…":notesIssue?"—":plural(count.notes,"note")}</button><button type="button" onClick={()=>openSubject(subject.id,"resources")} aria-label={subject.name+" resources"}><FolderOpen size={16}/>{plural(count.resources,"resource")}</button></div>
            </article>;
        })}</div>:<div className="sv-subject-empty sv-subject-empty-overview"><span className="sv-subject-empty-icon"><BookOpen size={28}/></span><h3>{search?"No matching subjects":"Add your first subject"}</h3><p>{search?"Try a different search term.":"Create a space for a course or topic."}</p><button type="button" className="sv-subject-button sv-subject-primary" onClick={()=>search?setSearch(""):setForm("add")}>{search?"Clear search":"Add subject"}</button></div>}
        {formDialog}
    </div>;
}
