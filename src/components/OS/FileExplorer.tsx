import {useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent} from "react";
import {createPortal} from "react-dom";
import {createNode, downloadUrl, fileUrl, openWithSystem, patchNode, runBatch, type BatchRequest} from "../../api/vault.ts";
import NoteEditor from "../../apps/note/NoteEditor.tsx";
import {playSound} from "../../audio.ts";
import {iconUrl} from "../../data/iconSet.ts";
import {restoreSection} from "../../data/sectionEdits.ts";
import {useHub} from "../../HubContext.ts";
import {CARDS_SECTION, SETTINGS_SECTION, type VaultNode} from "../../model/model.ts";
import ContextMenu, {type MenuEntry} from "./ContextMenu.tsx";
import Dialog, {ConfirmDialog} from "./Dialog.tsx";
import FileIcon, {FolderIcon} from "./FileIcon.tsx";
import {downloadNode, saveBlob, uploadEntries, uploadFiles, zipNodes, type UploadEvents, type UploadTarget} from "./fileOps.ts";
import {extensionOf, formatDateTime, formatSize, kindLabel, treeOf} from "./fileTypes.ts";
import FileViewer from "./FileViewer.tsx";
import Glyph from "./Glyph.tsx";
import LinkForm from "./LinkForm.tsx";
import Surface from "./Surface.tsx";
import "./FileExplorer.css";

interface FileExplorerProps {
    /** Senza sezione parte dalla radice, dove ogni bolla è una cartella. */
    section?: string;
}

type SortKey = "name" | "date" | "size" | "kind";
type ViewMode = "grid" | "list";

interface Toast {
    text: string;
    action?: {label: string; run: () => void};
    error?: boolean;
}

interface Asking {
    title: string;
    text: string;
    confirm: string;
    run: () => void;
}

const TRASH = "__cestino__";
const NODE_DRAG = "application/x-hub-nodes";
const VIEW_KEY = "hub-explorer-view";

const SORT_LABELS: Record<SortKey, string> = {name: "Nome", date: "Data di modifica", size: "Dimensione", kind: "Tipo"};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function readView(): ViewMode {
    try {
        return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
    } catch {
        return "grid";
    }
}

function compareNodes(a: VaultNode, b: VaultNode, key: SortKey): number {
    switch (key) {
        case "date": return a.updatedAt.localeCompare(b.updatedAt);
        case "size": return (a.size ?? 0) - (b.size ?? 0);
        case "kind": return kindLabel(a).localeCompare(kindLabel(b), "it");
        default: return 0;
    }
}

function FileExplorer({section: fixedSection}: FileExplorerProps) {

    const {nodes, setNodes, settings, updateSettings, clipboard, setClipboard} = useHub();
    const [browsed, setBrowsed] = useState<string | null>(null);
    const section = fixedSection ?? browsed;
    const [folderId, setFolderId] = useState<string | null>(null);
    const [selected, setSelected] = useState<Set<string>>(() => new Set());
    const [renaming, setRenaming] = useState<string | null>(null);
    const [menu, setMenu] = useState<{x: number; y: number; entries: MenuEntry[]} | null>(null);
    const [openedId, setOpenedId] = useState<string | null>(null);
    const [addingLink, setAddingLink] = useState(false);
    const [view, setView] = useState<ViewMode>(readView);
    const [sort, setSort] = useState<{key: SortKey; descending: boolean}>({key: "name", descending: false});
    const [dropActive, setDropActive] = useState(false);
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const [toast, setToast] = useState<Toast | null>(null);
    const [progress, setProgress] = useState<string | null>(null);
    const [asking, setAsking] = useState<Asking | null>(null);
    const [properties, setProperties] = useState<VaultNode[] | null>(null);
    const [marquee, setMarquee] = useState<{left: number; top: number; width: number; height: number} | null>(null);
    const anchor = useRef<string | null>(null);
    const cursor = useRef<string | null>(null);
    const skipClick = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const folderInput = useRef<HTMLInputElement>(null);
    const grid = useRef<HTMLDivElement>(null);

    const inTrash = section === TRASH;
    const atRoot = !section;
    const writable = !atRoot && !inTrash;
    const asCards = section === CARDS_SECTION && folderId === null && view === "grid";

    const labelOf = useCallback((id: string) => {
        if (id === TRASH) return "Cestino";
        return settings.sections.find(item => item.id === id)?.label
            ?? settings.removedSections.find(item => item.id === id)?.label
            ?? id;
    }, [settings.sections, settings.removedSections]);

    const items = useMemo(() => {
        const list = inTrash
            ? nodes.filter(node => node.trashedAt && !node.attachmentOf)
            : nodes.filter(node => node.section === section && node.parentId === folderId && !node.trashedAt && !node.attachmentOf);
        const direction = sort.descending ? -1 : 1;
        return list.sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder")
            || compareNodes(a, b, sort.key) * direction
            || a.name.localeCompare(b.name, "it", {numeric: true}) * (sort.key === "name" ? direction : 1));
    }, [nodes, section, folderId, inTrash, sort]);

    const path = useMemo(() => {
        const chain: VaultNode[] = [];
        let current = nodes.find(node => node.id === folderId);
        while (current) {
            chain.unshift(current);
            const parent = current.parentId;
            current = nodes.find(node => node.id === parent);
        }
        return chain;
    }, [nodes, folderId]);

    const selection = useMemo(() => items.filter(item => selected.has(item.id)), [items, selected]);
    const cutIds = useMemo(() => new Set(clipboard?.mode === "cut" ? clipboard.ids : []), [clipboard]);

    const focusGrid = () => grid.current?.focus({preventScroll: true});

    // La cartella in cui eri potrebbe non esserci più, per esempio ripristinando o eliminando altrove.
    useEffect(() => {
        if (folderId && !nodes.some(node => node.id === folderId && !node.trashedAt)) setFolderId(null);
    }, [nodes, folderId]);

    useEffect(() => {
        setSelected(new Set());
        anchor.current = null;
        cursor.current = null;
        focusGrid();
    }, [section, folderId]);

    useEffect(() => {
        if (!toast || toast.action) return;
        const timer = window.setTimeout(() => setToast(null), toast.error ? 7000 : 4000);
        return () => window.clearTimeout(timer);
    }, [toast]);

    const report = (err: unknown) => {
        console.error(err);
        setToast({text: err instanceof Error ? err.message : "Operazione non riuscita", error: true});
    };

    const applyBatch = async (batch: BatchRequest, busy?: string): Promise<string[] | null> => {
        if (busy) setProgress(busy);
        try {
            const result = await runBatch(batch);
            setNodes(() => result.nodes);
            return result.ids;
        } catch (err) {
            report(err);
            return null;
        } finally {
            if (busy) setProgress(null);
        }
    };

    const selectOnly = (ids: string[]) => {
        setSelected(new Set(ids));
        anchor.current = ids[0] ?? null;
        cursor.current = ids[ids.length - 1] ?? null;
    };

    const uploadEvents = (): UploadEvents => ({
        onNode: node => setNodes(current => [...current, node]),
        onProgress: (done, total) => setProgress(done < total ? `Caricamento ${done + 1} di ${total}…` : null),
        onError: report,
    });

    const finishUpload = () => setProgress(null);

    const create = async (kind: "folder" | "note") => {
        if (!writable) return;
        try {
            const node = await createNode({kind, name: kind === "folder" ? "Nuova cartella" : "Nuova nota", section, parentId: folderId});
            setNodes(current => [...current, node]);
            selectOnly([node.id]);
            setRenaming(node.id);
        } catch (err) {
            report(err);
        }
    };

    const open = (node: VaultNode) => {
        if (node.kind === "folder") {
            playSound("click");
            if (inTrash) return;
            setFolderId(node.id);
        } else if (node.kind === "link") {
            playSound("open");
            window.open(node.url, "_blank", "noopener,noreferrer");
        } else if (!inTrash) {
            setOpenedId(node.id);
        }
    };

    const goUp = () => {
        if (folderId !== null) setFolderId(path.at(-2)?.id ?? null);
        else if (!fixedSection && section) setBrowsed(null);
    };

    const openSection = (id: string) => {
        playSound("click");
        setBrowsed(id);
        setFolderId(null);
    };

    const rename = async (node: VaultNode, value: string) => {
        setRenaming(null);
        focusGrid();
        const name = value.trim();
        if (!name || name === node.name) return;
        try {
            const updated = await patchNode(node.id, {name});
            setNodes(current => current.map(item => item.id === updated.id ? updated : item));
        } catch (err) {
            report(err);
        }
    };

    const toClipboard = (mode: "copy" | "cut", ids: string[]) => {
        if (ids.length === 0) return;
        setClipboard({mode, ids});
        // Come nel sistema: una copia nuova sostituisce quella precedente, anche se veniva da Esplora file.
        const names = nodes.filter(node => ids.includes(node.id)).map(node => node.name).join("\n");
        void navigator.clipboard?.writeText(names).catch(() => undefined);
        setToast({text: `${plural(ids.length, "elemento", "elementi")} ${mode === "copy" ? (ids.length === 1 ? "copiato" : "copiati") : (ids.length === 1 ? "tagliato" : "tagliati")}: incolla con Ctrl+V.`});
    };

    const paste = async (target: UploadTarget | null = writable ? {section: section!, parentId: folderId} : null) => {
        if (!clipboard || !target) return;
        // Nel frattempo può essere stato eliminato o cestinato.
        const ids = clipboard.ids.filter(id => nodes.some(node => node.id === id && !node.trashedAt));
        if (ids.length === 0) {
            setClipboard(null);
            return;
        }
        const done = await applyBatch(
            {op: clipboard.mode === "cut" ? "move" : "copy", ids, parentId: target.parentId, section: target.section},
            clipboard.mode === "cut" ? "Spostamento in corso…" : "Copia in corso…",
        );
        if (!done) return;
        playSound("confirm");
        if (clipboard.mode === "cut") setClipboard(null);
        if (target.section === section && target.parentId === folderId) selectOnly(done);
    };

    const duplicate = async (ids: string[]) => {
        if (!writable || ids.length === 0) return;
        const done = await applyBatch({op: "copy", ids, parentId: folderId, section: section!}, "Copia in corso…");
        if (done) selectOnly(done);
    };

    const toTrash = async (ids: string[]) => {
        if (ids.length === 0) return;
        const done = await applyBatch({op: "trash", ids});
        if (!done) return;
        playSound("remove");
        setSelected(new Set());
        setToast({
            text: `${plural(ids.length, "elemento spostato", "elementi spostati")} nel Cestino.`,
            action: {
                label: "Annulla",
                run: () => {
                    setToast(null);
                    void applyBatch({op: "restore", ids});
                },
            },
        });
    };

    const restore = async (ids: string[]) => {
        const sections = new Set(nodes.filter(node => ids.includes(node.id)).map(node => node.section));
        const done = await applyBatch({op: "restore", ids});
        if (!done) return;
        playSound("confirm");
        setSelected(new Set());
        // Se la bolla era stata eliminata, torna insieme al suo contenuto.
        updateSettings(current => [...sections].reduce(restoreSection, current));
        setToast({text: `${plural(ids.length, "elemento ripristinato", "elementi ripristinati")}.`});
    };

    const deleteForever = (ids: string[]) => {
        if (ids.length === 0) return;
        const first = nodes.find(node => node.id === ids[0]);
        setAsking({
            title: "Eliminare definitivamente?",
            text: ids.length === 1
                ? `“${first?.name}” sparirà per sempre da questo computer, con tutto ciò che contiene.`
                : `${ids.length} elementi spariranno per sempre da questo computer, con tutto ciò che contengono.`,
            confirm: "Elimina",
            run: () => {
                void applyBatch({op: "delete", ids}).then(done => {
                    if (!done) return;
                    playSound("remove");
                    setSelected(new Set());
                });
            },
        });
    };

    const download = async (targets: VaultNode[]) => {
        if (targets.length === 0) return;
        if (targets.length === 1 && targets[0].kind === "file") {
            downloadNode(targets[0]);
            return;
        }
        const name = targets.length === 1 ? `${targets[0].name}.zip` : "Selezione dall'hub.zip";
        setProgress("Preparo lo zip…");
        try {
            saveBlob(await zipNodes(targets, nodes, (done, total) => setProgress(`Preparo lo zip: ${done} di ${total}…`)), name);
        } catch (err) {
            report(err);
        }
        setProgress(null);
    };

    const openWithApp = async (node: VaultNode) => {
        try {
            await openWithSystem(node.id);
            setToast({text: `“${node.name}” è aperto con l'app del PC: se lo salvi lì, le modifiche tornano qui da sole.`});
        } catch (err) {
            report(err);
        }
    };

    /** Sposta o copia dentro una cartella: dal trascinamento, dagli incolla e dalle briciole. */
    const dropNodes = async (event: DragEvent, target: UploadTarget) => {
        const raw = event.dataTransfer.getData(NODE_DRAG);
        if (!raw) return false;
        const ids = (JSON.parse(raw) as string[]).filter(id => id !== target.parentId);
        if (ids.length === 0) return true;
        const copy = event.ctrlKey;
        const same = ids.every(id => {
            const node = nodes.find(item => item.id === id);
            return node?.parentId === target.parentId && node.section === target.section;
        });
        if (same && !copy) return true;
        const done = await applyBatch(
            {op: copy ? "copy" : "move", ids, parentId: target.parentId, section: target.section},
            copy ? "Copia in corso…" : "Spostamento in corso…",
        );
        if (done) playSound("confirm");
        return true;
    };

    const dropFiles = (event: DragEvent, target: UploadTarget) => {
        const entries = [...event.dataTransfer.items]
            .filter(item => item.kind === "file")
            .map(item => item.webkitGetAsEntry())
            .filter((entry): entry is FileSystemEntry => entry !== null);
        if (entries.length > 0) void uploadEntries(entries, target, uploadEvents()).catch(report).finally(finishUpload);
        // Alcune sorgenti danno i file ma non le voci di cartella.
        else if (event.dataTransfer.files.length > 0) void uploadFiles([...event.dataTransfer.files], target, uploadEvents()).catch(report).finally(finishUpload);
    };

    /** Rilascio su una cartella, una briciola o una bolla: nodi interni o file del computer. */
    const dropHandlers = (key: string, target: UploadTarget | null) => ({
        onDragOver: (event: DragEvent) => {
            if (!target) return;
            event.preventDefault();
            event.stopPropagation();
            const internal = event.dataTransfer.types.includes(NODE_DRAG);
            event.dataTransfer.dropEffect = internal && !event.ctrlKey ? "move" : "copy";
            // Sullo spazio vuoto si illumina tutta la finestra: è lì che finiranno i file.
            setDropActive(key === "here" && !internal);
            setDropTarget(key);
        },
        onDragLeave: () => setDropTarget(current => current === key ? null : current),
        onDrop: (event: DragEvent) => {
            if (!target) return;
            event.preventDefault();
            event.stopPropagation();
            setDropTarget(null);
            setDropActive(false);
            if (event.dataTransfer.types.includes(NODE_DRAG)) void dropNodes(event, target);
            else dropFiles(event, target);
        },
    });

    const onItemClick = (event: ReactMouseEvent, id: string) => {
        event.stopPropagation();
        if (event.shiftKey && anchor.current) {
            const from = items.findIndex(item => item.id === anchor.current);
            const to = items.findIndex(item => item.id === id);
            if (from >= 0 && to >= 0) {
                const [low, high] = from < to ? [from, to] : [to, from];
                setSelected(new Set(items.slice(low, high + 1).map(item => item.id)));
            }
        } else if (event.ctrlKey || event.metaKey) {
            setSelected(current => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
            });
            anchor.current = id;
        } else {
            setSelected(new Set([id]));
            anchor.current = id;
        }
        cursor.current = id;
    };

    const moveCursor = (dx: number, dy: number, extend: boolean) => {
        if (items.length === 0 || !grid.current) return;
        const columns = view === "list" ? 1 : getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
        const current = items.findIndex(item => item.id === cursor.current);
        const index = current < 0 ? 0 : Math.max(0, Math.min(items.length - 1, current + dx + dy * columns));
        const id = items[index].id;
        cursor.current = id;
        if (extend && anchor.current) {
            const from = items.findIndex(item => item.id === anchor.current);
            const [low, high] = from < index ? [from, index] : [index, from];
            setSelected(new Set(items.slice(low, high + 1).map(item => item.id)));
        } else {
            setSelected(new Set([id]));
            anchor.current = id;
        }
        grid.current.querySelector(`[data-item="${id}"]`)?.scrollIntoView({block: "nearest"});
    };

    const onKeyDown = (event: ReactKeyboardEvent) => {
        if ((event.target as HTMLElement).matches("input, textarea, select")) return;
        const key = event.key.toLowerCase();
        const ctrl = event.ctrlKey || event.metaKey;
        const ids = selection.map(item => item.id);
        if (ctrl && key === "a") {
            event.preventDefault();
            setSelected(new Set(items.map(item => item.id)));
            return;
        }
        if (ctrl && key === "c" && !inTrash) toClipboard("copy", ids);
        else if (ctrl && key === "x" && !inTrash) toClipboard("cut", ids);
        else if (ctrl && key === "d") {
            event.preventDefault();
            void duplicate(ids);
        } else if (key === "delete") {
            if (inTrash || event.shiftKey) deleteForever(ids);
            else void toTrash(ids);
        } else if (key === "f2" && selection.length === 1 && !inTrash) {
            setRenaming(selection[0].id);
        } else if (key === "enter" && selection.length > 0) {
            open(selection[0]);
        } else if (key === "backspace") {
            goUp();
        } else if (key === "arrowright") {
            event.preventDefault();
            moveCursor(1, 0, event.shiftKey);
        } else if (key === "arrowleft") {
            event.preventDefault();
            moveCursor(-1, 0, event.shiftKey);
        } else if (key === "arrowdown") {
            event.preventDefault();
            moveCursor(0, 1, event.shiftKey);
        } else if (key === "arrowup") {
            event.preventDefault();
            moveCursor(0, -1, event.shiftKey);
        } else if (key === "escape" && selected.size > 0) {
            // Il primo Esc toglie la selezione, il secondo chiude la finestra.
            event.stopPropagation();
            setSelected(new Set());
        }
    };

    // Incolla: file copiati da Esplora risorse, altrimenti ciò che è stato copiato qui dentro.
    const pasteRef = useRef(paste);
    pasteRef.current = paste;
    const uploadRef = useRef<(files: File[]) => void>(() => undefined);
    uploadRef.current = files => {
        if (!writable) return;
        void uploadFiles(files, {section: section!, parentId: folderId}, uploadEvents()).catch(report).finally(finishUpload);
    };
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (document.querySelector(".surface, .dialog") || target?.matches?.("input, textarea, select") || target?.isContentEditable) return;
            const files = [...(event.clipboardData?.files ?? [])];
            event.preventDefault();
            if (files.length > 0) uploadRef.current(files);
            else void pasteRef.current();
        };
        window.addEventListener("paste", onPaste);
        return () => window.removeEventListener("paste", onPaste);
    }, []);

    const onGridPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        const element = grid.current;
        if (event.button !== 0 || !element || atRoot) return;
        if ((event.target as HTMLElement).closest("[data-item], [data-tile]")) return;
        // Un clic sulla barra di scorrimento non è l'inizio di una selezione.
        if (event.clientX > element.getBoundingClientRect().left + element.clientWidth) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const base = event.ctrlKey ? new Set(selected) : new Set<string>();
        let moved = false;
        const move = (next: PointerEvent) => {
            if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < 5) return;
            moved = true;
            const left = Math.min(startX, next.clientX);
            const top = Math.min(startY, next.clientY);
            const right = Math.max(startX, next.clientX);
            const bottom = Math.max(startY, next.clientY);
            setMarquee({left, top, width: right - left, height: bottom - top});
            const chosen = new Set(base);
            element.querySelectorAll<HTMLElement>("[data-item]").forEach(item => {
                const box = item.getBoundingClientRect();
                if (box.left < right && box.right > left && box.top < bottom && box.bottom > top) chosen.add(item.dataset.item!);
            });
            setSelected(chosen);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", up);
            setMarquee(null);
            if (moved) skipClick.current = true;
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
    };

    const sortEntries = (): MenuEntry[] => (Object.keys(SORT_LABELS) as SortKey[]).map(key => ({
        label: `${sort.key === key ? "✓ " : ""}${SORT_LABELS[key]}`,
        onSelect: () => setSort(current => current.key === key ? {key, descending: !current.descending} : {key, descending: key !== "name"}),
    }));

    const newEntries = (): MenuEntry[] => [
        {label: "Nuova cartella", onSelect: () => void create("folder")},
        {label: "Nuova nota", onSelect: () => void create("note")},
        "separator",
        {label: "File dal computer…", onSelect: () => fileInput.current?.click()},
        {label: "Cartella dal computer…", onSelect: () => folderInput.current?.click()},
        {label: "Collegamento…", onSelect: () => setAddingLink(true)},
    ];

    const itemEntries = (node: VaultNode, targets: VaultNode[]): MenuEntry[] => {
        const ids = targets.map(item => item.id);
        const single = targets.length === 1;
        if (inTrash) {
            return [
                {label: "Ripristina", onSelect: () => void restore(ids)},
                {label: "Proprietà", onSelect: () => setProperties(targets)},
                "separator",
                {label: "Elimina definitivamente", danger: true, hint: "Canc", onSelect: () => deleteForever(ids)},
            ];
        }
        const opening: MenuEntry[] = single ? [{label: "Apri", hint: "Invio", onSelect: () => open(node)}] : [];
        if (single && node.kind === "file") opening.push({label: "Apri con l'app del PC", onSelect: () => void openWithApp(node)});
        return [
            ...opening,
            ...(opening.length ? ["separator" as const] : []),
            {label: "Taglia", hint: "Ctrl+X", onSelect: () => toClipboard("cut", ids)},
            {label: "Copia", hint: "Ctrl+C", onSelect: () => toClipboard("copy", ids)},
            ...(single && node.kind === "folder" && clipboard ? [{label: "Incolla qui dentro", onSelect: () => void paste({section: node.section, parentId: node.id})}] : []),
            {label: "Duplica", hint: "Ctrl+D", onSelect: () => void duplicate(ids)},
            {label: "Rinomina", hint: "F2", disabled: !single, onSelect: () => setRenaming(node.id)},
            "separator",
            {label: single && node.kind === "file" ? "Scarica" : "Scarica come zip", onSelect: () => void download(targets)},
            {label: "Proprietà", onSelect: () => setProperties(targets)},
            "separator",
            {label: "Sposta nel Cestino", danger: true, hint: "Canc", onSelect: () => void toTrash(ids)},
        ];
    };

    const blankEntries = (): MenuEntry[] => {
        if (inTrash) {
            const ids = items.map(item => item.id);
            return [
                {label: "Svuota il Cestino", danger: true, disabled: ids.length === 0, onSelect: () => deleteForever(ids)},
            ];
        }
        return [
            ...newEntries(),
            "separator",
            {label: "Incolla", hint: "Ctrl+V", disabled: !clipboard, onSelect: () => void paste()},
            {label: "Seleziona tutto", hint: "Ctrl+A", disabled: items.length === 0, onSelect: () => setSelected(new Set(items.map(item => item.id)))},
            "separator",
            ...sortEntries(),
        ];
    };

    const openMenu = (event: ReactMouseEvent, node: VaultNode | null) => {
        event.preventDefault();
        event.stopPropagation();
        if (!node) {
            if (!atRoot) setMenu({x: event.clientX, y: event.clientY, entries: blankEntries()});
            return;
        }
        const keep = selected.has(node.id);
        if (!keep) selectOnly([node.id]);
        const targets = keep ? selection : [node];
        setMenu({x: event.clientX, y: event.clientY, entries: itemEntries(node, targets)});
    };

    /** Copertina di una card: la prima immagine che trova tra i file della cartella. */
    const coverOf = (folder: VaultNode) => nodes.find(node => node.parentId === folder.id && !node.trashedAt && node.mime?.startsWith("image/"));

    const canGoUp = folderId !== null || (!fixedSection && !atRoot);
    const openedNode = openedId ? nodes.find(node => node.id === openedId) ?? null : null;
    const originOfOpened = () => openedId ? grid.current?.querySelector(`[data-item="${openedId}"] .explorer__icon`) ?? null : null;
    const parentTarget: UploadTarget | null = writable && folderId !== null ? {section: section!, parentId: path.at(-2)?.id ?? null} : null;
    const selectionSize = selection.reduce((sum, node) => sum + treeOf(node, nodes).reduce((total, item) => total + (item.size ?? 0), 0), 0);

    const rootTiles = settings.sections.filter(item => item.id !== SETTINGS_SECTION);
    const trashCount = nodes.filter(node => node.trashedAt && !node.attachmentOf).length;

    const renderName = (node: VaultNode) => renaming === node.id ? (
        <input
            className="explorer__rename"
            defaultValue={node.name}
            autoFocus
            aria-label="Nome"
            onFocus={event => {
                const extension = node.kind === "file" ? extensionOf(node.name) : "";
                event.target.setSelectionRange(0, extension ? node.name.length - extension.length - 1 : node.name.length);
            }}
            onClick={event => event.stopPropagation()}
            onDoubleClick={event => event.stopPropagation()}
            onBlur={event => void rename(node, event.target.value)}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                    setRenaming(null);
                    focusGrid();
                }
            }}
        />
    ) : <span className="explorer__name" title={node.name}>{node.name}</span>;

    const itemProps = (node: VaultNode) => {
        const isSelected = selected.has(node.id);
        const canDrop = writable && node.kind === "folder";
        return {
            "data-item": node.id,
            role: "option",
            "aria-selected": isSelected,
            draggable: renaming !== node.id && !inTrash,
            onClick: (event: ReactMouseEvent) => onItemClick(event, node.id),
            onDoubleClick: () => {
                if (renaming !== node.id) open(node);
            },
            onContextMenu: (event: ReactMouseEvent) => openMenu(event, node),
            onDragStart: (event: DragEvent) => {
                const ids = isSelected ? selection.map(item => item.id) : [node.id];
                if (!isSelected) selectOnly([node.id]);
                event.dataTransfer.setData(NODE_DRAG, JSON.stringify(ids));
                event.dataTransfer.effectAllowed = "copyMove";
                // Un singolo file si può trascinare anche fuori dal browser, sul desktop.
                if (ids.length === 1 && node.kind === "file") {
                    event.dataTransfer.setData("DownloadURL", `${node.mime ?? "application/octet-stream"}:${node.name.replace(/:/g, "_")}:${window.location.origin}${downloadUrl(node.id)}`);
                }
                if (ids.length > 1) {
                    const ghost = document.createElement("div");
                    ghost.className = "explorer__ghost";
                    ghost.textContent = plural(ids.length, "elemento", "elementi");
                    document.body.appendChild(ghost);
                    event.dataTransfer.setDragImage(ghost, 18, 18);
                    window.setTimeout(() => ghost.remove());
                }
            },
            ...(canDrop ? dropHandlers(node.id, {section: section!, parentId: node.id}) : {}),
        };
    };

    const itemClass = (node: VaultNode, base: string) => [
        base,
        selected.has(node.id) ? "explorer__item--selected" : "",
        dropTarget === node.id ? "explorer__item--target" : "",
        cutIds.has(node.id) ? "explorer__item--cut" : "",
    ].filter(Boolean).join(" ");

    const statusText = () => {
        if (atRoot) return plural(rootTiles.length, "bolla", "bolle");
        if (selection.length > 0) {
            const size = selectionSize > 0 ? ` · ${formatSize(selectionSize)}` : "";
            return `${plural(selection.length, "selezionato", "selezionati")} su ${items.length}${size}`;
        }
        return plural(items.length, "elemento", "elementi");
    };

    const toggleView = (next: ViewMode) => {
        setView(next);
        try {
            localStorage.setItem(VIEW_KEY, next);
        } catch {
            // Senza memoria del browser la scelta vale solo per questa volta.
        }
    };

    return (
        <div
            className={`explorer${dropActive ? " explorer--drop" : ""}`}
            onKeyDown={onKeyDown}
            onDragOver={event => {
                if (!writable || event.dataTransfer.types.includes(NODE_DRAG) || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setDropActive(true);
            }}
            onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropActive(false);
            }}
            onDrop={event => {
                if (!writable || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setDropActive(false);
                dropFiles(event, {section: section!, parentId: folderId});
            }}
        >
            <div className="explorer__toolbar">
                <nav className="explorer__path" aria-label="Percorso">
                    {canGoUp && (
                        <button
                            className={`explorer__tool${dropTarget === "up" ? " explorer__tool--target" : ""}`}
                            aria-label="Cartella superiore"
                            title="Cartella superiore (Backspace)"
                            onClick={goUp}
                            {...dropHandlers("up", parentTarget)}
                        >
                            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </button>
                    )}
                    {/* Alla radice il percorso ripeterebbe solo il titolo della finestra. */}
                    {!fixedSection && !atRoot && (
                        <button className="explorer__crumb" onClick={() => setBrowsed(null)}>Tutti i file</button>
                    )}
                    {section && (!fixedSection || folderId !== null) && (
                        <button
                            className={`explorer__crumb${dropTarget === "root" ? " explorer__crumb--target" : ""}`}
                            onClick={() => setFolderId(null)}
                            {...dropHandlers("root", writable && folderId !== null ? {section: section, parentId: null} : null)}
                        >
                            {labelOf(section)}
                        </button>
                    )}
                    {path.map((folder, index) => (
                        <button
                            key={folder.id}
                            className={`explorer__crumb${dropTarget === `crumb-${folder.id}` ? " explorer__crumb--target" : ""}`}
                            aria-current={index === path.length - 1 ? "page" : undefined}
                            onClick={() => setFolderId(folder.id)}
                            {...dropHandlers(`crumb-${folder.id}`, index < path.length - 1 ? {section: section!, parentId: folder.id} : null)}
                        >
                            {folder.name}
                        </button>
                    ))}
                </nav>

                {inTrash && items.length > 0 && (
                    <button className="gel-button" onClick={() => deleteForever(items.map(item => item.id))}>Svuota il Cestino</button>
                )}
                {!atRoot && (
                    <>
                        {view === "grid" && (
                            <button
                                className="explorer__tool"
                                aria-label="Ordina"
                                title={`Ordina: ${SORT_LABELS[sort.key]}`}
                                onClick={event => {
                                    const box = event.currentTarget.getBoundingClientRect();
                                    setMenu({x: box.left, y: box.bottom + 6, entries: sortEntries()});
                                }}
                            >
                                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M6.5 10h7M9 14h2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"/></svg>
                            </button>
                        )}
                        <div className="segmented segmented--icons" role="group" aria-label="Vista">
                            <button aria-pressed={view === "grid"} aria-label="Icone" title="Icone" onClick={() => toggleView("grid")}><Glyph name="grid"/></button>
                            <button aria-pressed={view === "list"} aria-label="Elenco" title="Elenco" onClick={() => toggleView("list")}>
                                <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5h12M4 10h12M4 14.5h12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
                            </button>
                        </div>
                    </>
                )}
                {writable && (
                    <button
                        className="explorer__plus"
                        aria-label="Aggiungi"
                        aria-haspopup="menu"
                        title="Aggiungi"
                        onClick={event => {
                            const box = event.currentTarget.getBoundingClientRect();
                            setMenu({x: box.right - 212, y: box.bottom + 6, entries: newEntries()});
                        }}
                    >
                        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>
                    </button>
                )}
                <input
                    ref={fileInput}
                    type="file"
                    multiple
                    hidden
                    onChange={event => {
                        uploadRef.current([...(event.target.files ?? [])]);
                        event.target.value = "";
                    }}
                />
                <input
                    ref={folderInput}
                    type="file"
                    multiple
                    hidden
                    {...{webkitdirectory: ""}}
                    onChange={event => {
                        uploadRef.current([...(event.target.files ?? [])]);
                        event.target.value = "";
                    }}
                />
            </div>

            {addingLink && writable && <LinkForm section={section!} parentId={folderId} onDone={() => setAddingLink(false)}/>}

            {view === "list" && !atRoot && items.length > 0 && (
                <div className="explorer__columns" role="row">
                    {(["name", "date", "kind", "size"] as SortKey[]).map(key => (
                        <button
                            key={key}
                            role="columnheader"
                            aria-sort={sort.key === key ? (sort.descending ? "descending" : "ascending") : "none"}
                            onClick={() => setSort(current => current.key === key ? {key, descending: !current.descending} : {key, descending: false})}
                        >
                            {key === "date" ? "Modificato" : SORT_LABELS[key]}
                            {sort.key === key && <i aria-hidden="true">{sort.descending ? "↓" : "↑"}</i>}
                        </button>
                    ))}
                </div>
            )}

            <div
                ref={grid}
                className={`explorer__grid${asCards ? " explorer__grid--cards" : ""}${view === "list" && !atRoot ? " explorer__grid--list" : ""}`}
                tabIndex={0}
                role="listbox"
                aria-label="File"
                aria-multiselectable="true"
                onPointerDown={onGridPointerDown}
                onClick={() => {
                    if (skipClick.current) {
                        skipClick.current = false;
                        return;
                    }
                    setSelected(new Set());
                }}
                onContextMenu={event => openMenu(event, null)}
                {...(writable ? dropHandlers("here", {section: section!, parentId: folderId}) : {})}
                onDragLeave={() => setDropTarget(null)}
            >
                {atRoot && (
                    <>
                        {rootTiles.map(item => (
                            <button
                                key={item.id}
                                data-tile={item.id}
                                className={`explorer__item${dropTarget === `tile-${item.id}` ? " explorer__item--target" : ""}`}
                                onClick={event => {
                                    event.stopPropagation();
                                    openSection(item.id);
                                }}
                                onContextMenu={event => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setMenu({
                                        x: event.clientX,
                                        y: event.clientY,
                                        entries: [
                                            {label: "Apri", onSelect: () => openSection(item.id)},
                                            {label: "Incolla qui dentro", disabled: !clipboard, onSelect: () => void paste({section: item.id, parentId: null})},
                                        ],
                                    });
                                }}
                                {...dropHandlers(`tile-${item.id}`, {section: item.id, parentId: null})}
                            >
                                <span className="explorer__icon"><img src={iconUrl(item.icon)} alt="" draggable={false}/></span>
                                <span className="explorer__name">{item.label}</span>
                            </button>
                        ))}
                        <button
                            data-tile={TRASH}
                            className="explorer__item"
                            onClick={event => {
                                event.stopPropagation();
                                openSection(TRASH);
                            }}
                        >
                            <span className="explorer__icon"><img src={iconUrl("hub-cestino")} alt="" draggable={false}/></span>
                            <span className="explorer__name">Cestino{trashCount > 0 ? ` (${trashCount})` : ""}</span>
                        </button>
                    </>
                )}

                {!atRoot && view === "list" && items.map(node => (
                    <div key={node.id} className={itemClass(node, "explorer__row")} {...itemProps(node)}>
                        <span className="explorer__row-name">
                            <span className="explorer__icon"><FileIcon node={node}/></span>
                            {renderName(node)}
                        </span>
                        <span>{formatDateTime(node.updatedAt)}</span>
                        <span>{inTrash ? labelOf(node.section) : kindLabel(node)}</span>
                        <span>{node.kind === "file" ? formatSize(node.size) : "—"}</span>
                    </div>
                ))}

                {!atRoot && view === "grid" && items.map(node => {
                    const isCard = asCards && node.kind === "folder";
                    const cover = isCard ? coverOf(node) : undefined;
                    return (
                        <div key={node.id} className={itemClass(node, `explorer__item${isCard ? " explorer__item--card" : ""}`)} {...itemProps(node)}>
                            <span className="explorer__icon">
                                {isCard
                                    ? (cover
                                        ? <img className="explorer__cover" src={fileUrl(cover.id)} alt="" draggable={false} loading="lazy"/>
                                        : <span className="explorer__cover explorer__cover--empty"><FolderIcon/></span>)
                                    : <FileIcon node={node}/>}
                            </span>
                            {renderName(node)}
                            {inTrash && <small className="explorer__origin">{labelOf(node.section)}</small>}
                        </div>
                    );
                })}

                {!atRoot && items.length === 0 && (
                    <div className="explorer__empty">
                        <img src={iconUrl(inTrash ? "hub-cestino" : "hub-archivio")} alt="" draggable={false}/>
                        <p>{inTrash ? "Il Cestino è vuoto." : "Ancora vuoto. Trascina qui file o cartelle, oppure premi +."}</p>
                    </div>
                )}
            </div>

            <footer className="explorer__status">
                <span>{statusText()}</span>
                {progress && <span className="explorer__progress" role="status"><i aria-hidden="true"/>{progress}</span>}
            </footer>

            {toast && (
                <div className={`explorer__toast${toast.error ? " explorer__toast--error" : ""}`} role={toast.error ? "alert" : "status"}>
                    <span>{toast.text}</span>
                    {toast.action && <button className="explorer__toast-action" onClick={toast.action.run}>{toast.action.label}</button>}
                    <button className="explorer__toast-close" aria-label="Chiudi messaggio" onClick={() => setToast(null)}>
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                    </button>
                </div>
            )}

            {marquee && createPortal(<div className="explorer__marquee" style={marquee}/>, document.body)}

            {menu && <ContextMenu x={menu.x} y={menu.y} entries={menu.entries} onClose={() => setMenu(null)}/>}

            {asking && (
                <ConfirmDialog danger title={asking.title} confirm={asking.confirm} onConfirm={asking.run} onClose={() => setAsking(null)}>
                    <p>{asking.text}</p>
                </ConfirmDialog>
            )}

            {properties && (
                <Dialog title={properties.length === 1 ? properties[0].name : plural(properties.length, "elemento", "elementi")} onClose={() => setProperties(null)}>
                    <PropertiesTable targets={properties} labelOf={labelOf}/>
                </Dialog>
            )}

            {openedNode && (
                <Surface
                    origin={originOfOpened}
                    onClosed={() => {
                        setOpenedId(null);
                        focusGrid();
                    }}
                    actions={openedNode.kind === "file" && (
                        <>
                            <button className="gel-button" onClick={() => void openWithApp(openedNode)}>
                                <Glyph name="document"/><span>Apri con l'app del PC</span>
                            </button>
                            <a className="gel-button" href={downloadUrl(openedNode.id)} download={openedNode.name}>
                                <Glyph name="archive"/><span>Scarica</span>
                            </a>
                        </>
                    )}
                    title={openedNode.kind === "note" ? (
                        <input
                            key={openedNode.id}
                            className="surface-title-input"
                            defaultValue={openedNode.name}
                            aria-label="Titolo della nota"
                            onBlur={event => void rename(openedNode, event.target.value)}
                            onKeyDown={event => {
                                if (event.key === "Enter") event.currentTarget.blur();
                                event.stopPropagation();
                            }}
                        />
                    ) : openedNode.name}
                >
                    {openedNode.kind === "note" ? <NoteEditor node={openedNode}/> : <FileViewer key={`${openedNode.id}-${openedNode.updatedAt}`} node={openedNode}/>}
                </Surface>
            )}
        </div>
    );
}

function PropertiesTable({targets, labelOf}: {targets: VaultNode[]; labelOf: (id: string) => string}) {

    const {nodes} = useHub();
    const tree = targets.flatMap(node => treeOf(node, nodes));
    const size = tree.reduce((sum, item) => sum + (item.size ?? 0), 0);
    const files = tree.filter(item => item.kind !== "folder").length;
    const single = targets.length === 1 ? targets[0] : null;

    const location = (node: VaultNode) => {
        const chain = [labelOf(node.section)];
        const ancestors: string[] = [];
        let parent = nodes.find(item => item.id === node.parentId);
        while (parent) {
            ancestors.unshift(parent.name);
            const next = parent.parentId;
            parent = nodes.find(item => item.id === next);
        }
        return [...chain, ...ancestors].join(" / ");
    };

    return (
        <dl className="properties">
            <dt>Tipo</dt>
            <dd>{single ? kindLabel(single) : "Selezione"}</dd>
            {single && (
                <>
                    <dt>Posizione</dt>
                    <dd>{location(single)}</dd>
                </>
            )}
            <dt>Dimensione</dt>
            <dd>{formatSize(size)}</dd>
            {tree.length > targets.length && (
                <>
                    <dt>Contiene</dt>
                    <dd>{plural(files, "file", "file")}, {plural(tree.length - files - targets.filter(item => item.kind === "folder").length, "cartella", "cartelle")}</dd>
                </>
            )}
            {single?.url && (
                <>
                    <dt>Indirizzo</dt>
                    <dd>{single.url}</dd>
                </>
            )}
            {single && (
                <>
                    <dt>Creato</dt>
                    <dd>{formatDateTime(single.createdAt)}</dd>
                    <dt>Modificato</dt>
                    <dd>{formatDateTime(single.updatedAt)}</dd>
                </>
            )}
        </dl>
    );
}

export default FileExplorer;
