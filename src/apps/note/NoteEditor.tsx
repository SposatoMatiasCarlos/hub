import {useCallback, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode} from "react";
import {fileUrl, getNote, putNote, uploadFile} from "../../api/vault.ts";
import {useHub} from "../../HubContext.ts";
import type {VaultNode} from "../../model/model.ts";
import {arrowEnds, FILLS, hasLabel, isBox, smoothPath, STROKES, type ElementType, type NoteDocument, type NoteElement, type ShapeType, type Viewport} from "./model.ts";
import RichText from "./RichText.tsx";
import "./NoteEditor.css";

type Tool = "select" | "hand" | "text" | ShapeType | "arrow" | "pen";

const TOOLS: {tool: Tool; label: string; key: string; icon: ReactNode}[] = [
    {tool: "select", label: "Seleziona", key: "V", icon: <path d="M5 3l11 7-5 1.5L8.5 17z" fill="currentColor"/>},
    {tool: "hand", label: "Sposta la vista", key: "H", icon: <path d="M7 10V5a1.3 1.3 0 0 1 2.6 0v4m0-5a1.3 1.3 0 0 1 2.6 0v5m0-4a1.3 1.3 0 0 1 2.6 0v7c0 3-2 5-4.8 5-2.4 0-3.6-1.2-5-4L3.5 11c-.8-1.3 1-2.4 2-1.3L7 11.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>},
    {tool: "text", label: "Testo", key: "T", icon: <path d="M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>},
    {tool: "rect", label: "Rettangolo", key: "R", icon: <rect x="3" y="5" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8"/>},
    {tool: "ellipse", label: "Ellisse", key: "O", icon: <ellipse cx="10" cy="10" rx="7.5" ry="5.5" fill="none" stroke="currentColor" strokeWidth="1.8"/>},
    {tool: "diamond", label: "Rombo", key: "D", icon: <path d="M10 2.5L17.5 10 10 17.5 2.5 10z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>},
    {tool: "arrow", label: "Freccia", key: "A", icon: <path d="M3.5 16.5L16 4M9 4h7v7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>},
    {tool: "pen", label: "Disegno a mano", key: "P", icon: <path d="M3 17c1-4 2-5 3-5s1 2 2 2 2-6 4-8 4-3 5-2-1 3-3 5-6 3-6 4 2 1 3 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>},
];

type Drag =
    | {mode: "pan"; x: number; y: number; origin: Viewport}
    | {mode: "move"; startX: number; startY: number; snapshot: NoteElement[]; moved: boolean}
    | {mode: "resize"; id: string; corner: string; snapshot: NoteElement[]; startX: number; startY: number; moved: boolean}
    | {mode: "create"; id: string; startX: number; startY: number; snapshot: NoteElement[]}
    | {mode: "pen"; id: string; snapshot: NoteElement[]}
    | {mode: "arrow"; id: string; end: 0 | 1; snapshot: NoteElement[]}
    | {mode: "marquee"; startX: number; startY: number; x: number; y: number};

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
/** Segna negli appunti del sistema che l'ultima cosa copiata sono elementi di una nota. */
const CLIPBOARD_TYPE = "application/x-hub-note";
const MAX_RETRIES = 6;

function ArrowShape({element, elements}: {element: NoteElement; elements: NoteElement[]}) {
    const [a, b] = arrowEnds(element, elements);
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const size = 9 + element.strokeWidth * 2;
    const head = [angle - 0.45, angle + 0.45]
        .map(side => `${b[0] - Math.cos(side) * size} ${b[1] - Math.sin(side) * size}`);
    return (
        <svg className="note-el__svg" width="1" height="1">
            <path className="note-el__hit" d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`}/>
            <path d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}M${head[0]}L${b[0]} ${b[1]}L${head[1]}`} fill="none" stroke={element.stroke} strokeWidth={element.strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
    );
}

function BoxShape({element}: {element: NoteElement}) {
    const {w, h, stroke, fill, strokeWidth, type} = element;
    const props = {fill, stroke, strokeWidth, className: fill === "transparent" ? "note-el__outline" : "note-el__solid"};
    return (
        <svg className="note-el__svg" width={Math.max(w, 1)} height={Math.max(h, 1)}>
            {type === "rect" && <rect x={strokeWidth / 2} y={strokeWidth / 2} width={Math.max(w - strokeWidth, 0)} height={Math.max(h - strokeWidth, 0)} rx={10} {...props}/>}
            {type === "ellipse" && <ellipse cx={w / 2} cy={h / 2} rx={Math.max(w / 2 - strokeWidth / 2, 0)} ry={Math.max(h / 2 - strokeWidth / 2, 0)} {...props}/>}
            {type === "diamond" && <path d={`M${w / 2} ${strokeWidth}L${w - strokeWidth} ${h / 2}L${w / 2} ${h - strokeWidth}L${strokeWidth} ${h / 2}Z`} strokeLinejoin="round" {...props}/>}
        </svg>
    );
}

function NoteEditor({node}: {node: VaultNode}) {

    const {setNodes} = useHub();
    const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
    const [attempt, setAttempt] = useState(0);
    const [elements, setElementsState] = useState<NoteElement[]>([]);
    const [viewport, setViewportState] = useState<Viewport>({x: 80, y: 60, z: 1});
    const [selection, setSelection] = useState<string[]>([]);
    const [tool, setTool] = useState<Tool>("select");
    const [editing, setEditing] = useState<string | null>(null);
    const [marquee, setMarquee] = useState<{x: number; y: number; w: number; h: number} | null>(null);
    const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
    const [spaceHeld, setSpaceHeld] = useState(false);
    const [style, setStyle] = useState({stroke: STROKES[0], fill: "transparent", strokeWidth: 2});

    const root = useRef<HTMLDivElement>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const elementsRef = useRef(elements);
    const viewportRef = useRef(viewport);
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const past = useRef<NoteElement[][]>([]);
    const future = useRef<NoteElement[][]>([]);
    const drag = useRef<Drag | null>(null);
    const saveTimer = useRef(0);
    const dirty = useRef(false);
    /** Finché la nota non è arrivata non si modifica e non si salva: si scriverebbe una pagina vuota sopra quella vera. */
    const ready = useRef(false);
    const sending = useRef(false);
    const failures = useRef(0);
    const clipboard = useRef<NoteElement[]>([]);
    const editingSnapshot = useRef<NoteElement[] | null>(null);

    // Un salvataggio alla volta: due richieste insieme potrebbero arrivare in ordine inverso e lasciare la versione vecchia.
    const flush = useCallback((closing = false) => {
        window.clearTimeout(saveTimer.current);
        if (!dirty.current || (sending.current && !closing)) return;
        dirty.current = false;
        sending.current = true;
        setSaveState("saving");
        const document: NoteDocument = {version: 1, elements: elementsRef.current, viewport: viewportRef.current};
        putNote(node.id, document, closing)
            .then(() => {
                failures.current = 0;
                if (!dirty.current) setSaveState("saved");
            })
            .catch(err => {
                console.error(err);
                failures.current++;
                dirty.current = true;
                setSaveState("error");
            })
            .finally(() => {
                sending.current = false;
                if (!dirty.current || failures.current > MAX_RETRIES) return;
                window.clearTimeout(saveTimer.current);
                saveTimer.current = window.setTimeout(() => flush(), failures.current > 0 ? 1000 * 2 ** failures.current : 300);
            });
    }, [node.id]);

    const scheduleSave = useCallback(() => {
        if (!ready.current) return;
        dirty.current = true;
        failures.current = 0;
        setSaveState("saving");
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => flush(), 500);
    }, [flush]);

    useEffect(() => {
        let valid = true;
        ready.current = false;
        setLoad("loading");
        getNote<NoteDocument>(node.id)
            .then(document => {
                if (!valid) return;
                if (document) {
                    elementsRef.current = document.elements;
                    viewportRef.current = document.viewport;
                    setElementsState(document.elements);
                    setViewportState(document.viewport);
                }
                ready.current = true;
                setLoad("ready");
                // Le scorciatoie devono funzionare subito, senza dover prima cliccare sulla tela.
                root.current?.focus({preventScroll: true});
            })
            .catch(err => {
                console.error(err);
                if (valid) setLoad("failed");
            });
        return () => { valid = false; };
    }, [node.id, attempt]);

    useEffect(() => {
        const onLeave = () => flush(true);
        window.addEventListener("beforeunload", onLeave);
        return () => {
            window.removeEventListener("beforeunload", onLeave);
            flush(true);
        };
    }, [flush]);

    const setLive = useCallback((next: NoteElement[]) => {
        elementsRef.current = next;
        setElementsState(next);
        scheduleSave();
    }, [scheduleSave]);

    const pushHistory = useCallback((snapshot: NoteElement[]) => {
        past.current.push(snapshot);
        if (past.current.length > 200) past.current.shift();
        future.current = [];
    }, []);

    const commit = useCallback((next: NoteElement[]) => {
        pushHistory(elementsRef.current);
        setLive(next);
    }, [pushHistory, setLive]);

    const undo = () => {
        const previous = past.current.pop();
        if (!previous) return;
        future.current.push(elementsRef.current);
        setSelection([]);
        setLive(previous);
    };

    const redo = () => {
        const next = future.current.pop();
        if (!next) return;
        past.current.push(elementsRef.current);
        setSelection([]);
        setLive(next);
    };

    const setViewport = useCallback((next: Viewport) => {
        if (!ready.current) return;
        viewportRef.current = next;
        setViewportState(next);
        scheduleSave();
    }, [scheduleSave]);

    const toWorld = (clientX: number, clientY: number): [number, number] => {
        const rect = root.current!.getBoundingClientRect();
        const {x, y, z} = viewportRef.current;
        return [(clientX - rect.left - x) / z, (clientY - rect.top - y) / z];
    };

    const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
        const rect = root.current!.getBoundingClientRect();
        const {x, y, z} = viewportRef.current;
        const next = Math.min(Math.max(z * factor, MIN_ZOOM), MAX_ZOOM);
        const px = clientX - rect.left;
        const py = clientY - rect.top;
        setViewport({x: px - (px - x) / z * next, y: py - (py - y) / z * next, z: next});
    }, [setViewport]);

    useEffect(() => {
        const element = root.current!;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            if (event.ctrlKey || event.metaKey) {
                zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0022));
            } else {
                const {x, y, z} = viewportRef.current;
                setViewport({x: x - (event.shiftKey ? event.deltaY : event.deltaX), y: y - (event.shiftKey ? 0 : event.deltaY), z});
            }
        };
        element.addEventListener("wheel", onWheel, {passive: false});
        return () => element.removeEventListener("wheel", onWheel);
    }, [zoomAt, setViewport]);

    const newElement = (type: ElementType, x: number, y: number, extra: Partial<NoteElement> = {}): NoteElement => ({
        id: crypto.randomUUID(),
        type,
        x,
        y,
        w: 0,
        h: 0,
        stroke: style.stroke,
        fill: type === "arrow" || type === "pen" || type === "text" ? "transparent" : style.fill,
        strokeWidth: style.strokeWidth,
        ...extra,
    });

    const addText = (x: number, y: number) => {
        const element = newElement("text", x, y, {w: 340, h: 34, html: ""});
        editingSnapshot.current = elementsRef.current;
        setLive([...elementsRef.current, element]);
        setSelection([element.id]);
        setEditing(element.id);
        setTool("select");
    };

    const startEditing = (id: string) => {
        editingSnapshot.current = elementsRef.current;
        setSelection([id]);
        setEditing(id);
    };

    const finishEditing = useCallback((id: string, html: string, height: number) => {
        setEditing(current => current === id ? null : current);
        if (document.activeElement === document.body) root.current?.focus({preventScroll: true});
        const current = elementsRef.current.find(element => element.id === id);
        const snapshot = editingSnapshot.current;
        editingSnapshot.current = null;
        if (!current) return;
        const empty = html.replace(/<br\s*\/?>|&nbsp;|\s/g, "") === "" || html === "<div></div>";
        if (current.type === "text" && empty) {
            setSelection(selected => selected.filter(item => item !== id));
            setLive(elementsRef.current.filter(element => element.id !== id));
            return;
        }
        if (current.html === html && (current.type !== "text" || current.h === height)) return;
        if (snapshot) pushHistory(snapshot);
        setLive(elementsRef.current.map(element => element.id === id
            ? {...element, html, h: element.type === "text" ? height : element.h}
            : element));
    }, [pushHistory, setLive]);

    const resizeText = useCallback((id: string, height: number) => {
        const current = elementsRef.current.find(element => element.id === id);
        if (current?.type !== "text" || current.h === height) return;
        elementsRef.current = elementsRef.current.map(element => element.id === id ? {...element, h: height} : element);
        setElementsState(elementsRef.current);
    }, []);

    const addImages = useCallback(async (files: File[], at?: [number, number]) => {
        const images = files.filter(file => file.type.startsWith("image/"));
        if (images.length === 0 || !ready.current) return;
        const rect = root.current!.getBoundingClientRect();
        const {x, y, z} = viewportRef.current;
        let [px, py] = at ?? [(rect.width / 2 - x) / z - 180, (rect.height / 2 - y) / z - 120];
        for (const file of images) {
            try {
                const uploaded = await uploadFile(file, node.section, null, node.id);
                setNodes(current => [...current, uploaded]);
                const size = await new Promise<{width: number; height: number}>((resolve, reject) => {
                    const image = new Image();
                    image.onload = () => resolve({width: image.naturalWidth, height: image.naturalHeight});
                    image.onerror = () => reject(new Error("Immagine non leggibile"));
                    image.src = fileUrl(uploaded.id);
                });
                const scale = Math.min(460 / size.width, 1);
                const element: NoteElement = {
                    id: crypto.randomUUID(),
                    type: "image",
                    x: px,
                    y: py,
                    w: size.width * scale,
                    h: size.height * scale,
                    stroke: "transparent",
                    fill: "transparent",
                    strokeWidth: 0,
                    fileId: uploaded.id,
                };
                commit([...elementsRef.current, element]);
                setSelection([element.id]);
                px += 30;
                py += 30;
            } catch (err) {
                console.error(err);
                setSaveState("error");
            }
        }
    }, [commit, node.id, node.section, setNodes]);

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        if (!ready.current || target.closest(".note-toolbar, .note-props, .note-zoom, .note-slash")) return;
        if (target.closest("[contenteditable='true']")) return;
        (document.activeElement as HTMLElement | null)?.blur?.();
        const [wx, wy] = toWorld(event.clientX, event.clientY);
        const capture = () => root.current!.setPointerCapture(event.pointerId);

        if (event.button === 1 || tool === "hand" || spaceHeld) {
            event.preventDefault();
            drag.current = {mode: "pan", x: event.clientX, y: event.clientY, origin: viewportRef.current};
            capture();
            return;
        }
        if (event.button !== 0) return;

        if (tool === "text") {
            event.preventDefault();
            addText(wx, wy);
            return;
        }
        if (tool === "rect" || tool === "ellipse" || tool === "diamond") {
            const element = newElement(tool, wx, wy, {html: ""});
            const snapshot = elementsRef.current;
            setLive([...snapshot, element]);
            setSelection([element.id]);
            drag.current = {mode: "create", id: element.id, startX: wx, startY: wy, snapshot};
            capture();
            return;
        }
        if (tool === "pen") {
            const element = newElement("pen", wx, wy, {w: 1, h: 1, baseW: 1, baseH: 1, points: [[0, 0]]});
            const snapshot = elementsRef.current;
            setLive([...snapshot, element]);
            drag.current = {mode: "pen", id: element.id, snapshot};
            capture();
            return;
        }
        if (tool === "arrow") {
            const hit = target.closest<HTMLElement>("[data-el]")?.dataset.el;
            const box = elementsRef.current.find(element => element.id === hit && isBox(element));
            const element = newElement("arrow", 0, 0, {points: [[wx, wy], [wx, wy]], from: box?.id ?? null, to: null});
            const snapshot = elementsRef.current;
            setLive([...snapshot, element]);
            setSelection([element.id]);
            drag.current = {mode: "arrow", id: element.id, end: 1, snapshot};
            capture();
            return;
        }

        const handle = target.closest<HTMLElement>("[data-handle]");
        if (handle) {
            const id = handle.dataset.id!;
            const value = handle.dataset.handle!;
            if (value === "a" || value === "b") {
                drag.current = {mode: "arrow", id, end: value === "a" ? 0 : 1, snapshot: elementsRef.current};
            } else {
                drag.current = {mode: "resize", id, corner: value, snapshot: elementsRef.current, startX: wx, startY: wy, moved: false};
            }
            capture();
            return;
        }

        // Spunta di una lista: la casella è il margine sinistro della riga.
        const checkItem = target.closest<HTMLElement>(".checklist > li");
        if (checkItem && event.clientX - checkItem.getBoundingClientRect().left < 24 * viewportRef.current.z) {
            const id = target.closest<HTMLElement>("[data-el]")?.dataset.el;
            const editor = target.closest<HTMLElement>(".note-rich");
            if (id && editor) {
                if (checkItem.dataset.checked) delete checkItem.dataset.checked;
                else checkItem.dataset.checked = "true";
                commit(elementsRef.current.map(element => element.id === id ? {...element, html: editor.innerHTML} : element));
                return;
            }
        }

        const hit = target.closest<HTMLElement>("[data-el]")?.dataset.el;
        if (hit) {
            const next = event.shiftKey
                ? (selectionRef.current.includes(hit) ? selectionRef.current.filter(id => id !== hit) : [...selectionRef.current, hit])
                : (selectionRef.current.includes(hit) ? selectionRef.current : [hit]);
            setSelection(next);
            selectionRef.current = next;
            drag.current = {mode: "move", startX: wx, startY: wy, snapshot: elementsRef.current, moved: false};
            capture();
            return;
        }

        if (!event.shiftKey) setSelection([]);
        drag.current = {mode: "marquee", startX: wx, startY: wy, x: wx, y: wy};
        capture();
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current) return;
        const [wx, wy] = toWorld(event.clientX, event.clientY);

        switch (current.mode) {
            case "pan":
                setViewport({...current.origin, x: current.origin.x + event.clientX - current.x, y: current.origin.y + event.clientY - current.y});
                break;
            case "move": {
                const dx = wx - current.startX;
                const dy = wy - current.startY;
                if (!current.moved && Math.hypot(dx, dy) * viewportRef.current.z < 3) break;
                current.moved = true;
                const selected = new Set(selectionRef.current);
                setLive(current.snapshot.map(element => {
                    if (!selected.has(element.id)) return element;
                    if (element.type === "arrow") {
                        return {...element, points: element.points!.map(([x, y]) => [x + dx, y + dy]) as [number, number][]};
                    }
                    return {...element, x: element.x + dx, y: element.y + dy};
                }));
                break;
            }
            case "resize": {
                const origin = current.snapshot.find(element => element.id === current.id)!;
                const dx = wx - current.startX;
                let dy = wy - current.startY;
                const left = current.corner.includes("w");
                const top = current.corner.includes("n");
                let w = Math.max(origin.w + (left ? -dx : dx), 16);
                let h = Math.max(origin.h + (top ? -dy : dy), 16);
                if (origin.type === "image" && origin.w > 0) {
                    h = w * origin.h / origin.w;
                    dy = top ? origin.h - h : h - origin.h;
                }
                if (origin.type === "text") h = origin.h;
                current.moved = true;
                setLive(current.snapshot.map(element => element.id === current.id ? {
                    ...element,
                    w,
                    h,
                    x: left ? origin.x + origin.w - w : origin.x,
                    y: top ? origin.y + origin.h - h : origin.y,
                } : element));
                break;
            }
            case "create":
                setLive(elementsRef.current.map(element => element.id === current.id ? {
                    ...element,
                    x: Math.min(current.startX, wx),
                    y: Math.min(current.startY, wy),
                    w: Math.abs(wx - current.startX),
                    h: Math.abs(wy - current.startY),
                } : element));
                break;
            case "pen":
                setLive(elementsRef.current.map(element => element.id === current.id
                    ? {...element, points: [...element.points!, [wx - element.x, wy - element.y]]}
                    : element));
                break;
            case "arrow":
                setLive(elementsRef.current.map(element => {
                    if (element.id !== current.id) return element;
                    const points = [...element.points!] as [number, number][];
                    points[current.end] = [wx, wy];
                    return {...element, points, ...(current.end === 0 ? {from: null} : {to: null})};
                }));
                break;
            case "marquee":
                current.x = wx;
                current.y = wy;
                setMarquee({
                    x: Math.min(current.startX, wx),
                    y: Math.min(current.startY, wy),
                    w: Math.abs(wx - current.startX),
                    h: Math.abs(wy - current.startY),
                });
                break;
        }
    };

    const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        drag.current = null;
        if (!current) return;
        const [wx, wy] = toWorld(event.clientX, event.clientY);

        switch (current.mode) {
            case "move":
                if (current.moved) pushHistory(current.snapshot);
                break;
            case "resize":
                if (current.moved) pushHistory(current.snapshot);
                break;
            case "create": {
                const created = elementsRef.current.find(element => element.id === current.id)!;
                pushHistory(current.snapshot);
                // Un semplice clic con lo strumento crea una forma di misura comoda.
                if (created.w < 8 && created.h < 8) {
                    setLive(elementsRef.current.map(element => element.id === current.id
                        ? {...element, x: wx - 90, y: wy - 55, w: 180, h: 110}
                        : element));
                }
                setTool("select");
                break;
            }
            case "pen": {
                const stroke = elementsRef.current.find(element => element.id === current.id)!;
                const points = stroke.points!;
                const xs = points.map(point => point[0]);
                const ys = points.map(point => point[1]);
                const minX = Math.min(...xs);
                const minY = Math.min(...ys);
                const w = Math.max(Math.max(...xs) - minX, 1);
                const h = Math.max(Math.max(...ys) - minY, 1);
                pushHistory(current.snapshot);
                setLive(elementsRef.current.map(element => element.id === current.id ? {
                    ...element,
                    x: element.x + minX,
                    y: element.y + minY,
                    w,
                    h,
                    baseW: w,
                    baseH: h,
                    points: points.map(([x, y]) => [x - minX, y - minY]),
                } : element));
                break;
            }
            case "arrow": {
                // Aggancio: se la punta cade su una forma, la freccia la segue da quel momento.
                root.current!.classList.add("note--probing");
                const under = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
                root.current!.classList.remove("note--probing");
                const hit = under?.closest<HTMLElement>("[data-el]")?.dataset.el;
                const box = elementsRef.current.find(element => element.id === hit && isBox(element) && element.id !== current.id);
                pushHistory(current.snapshot);
                const finished = elementsRef.current.map(element => element.id === current.id
                    ? {...element, ...(current.end === 0 ? {from: box?.id ?? null} : {to: box?.id ?? null})}
                    : element);
                const arrow = finished.find(element => element.id === current.id)!;
                const [a, b] = arrow.points!;
                const tiny = Math.hypot(a[0] - b[0], a[1] - b[1]) < 6 && !arrow.to;
                setLive(tiny ? finished.filter(element => element.id !== current.id) : finished);
                if (tiny) setSelection([]);
                setTool("select");
                break;
            }
            case "marquee": {
                setMarquee(null);
                const x1 = Math.min(current.startX, current.x);
                const y1 = Math.min(current.startY, current.y);
                const x2 = Math.max(current.startX, current.x);
                const y2 = Math.max(current.startY, current.y);
                if (x2 - x1 < 3 && y2 - y1 < 3) break;
                const inside = elementsRef.current.filter(element => {
                    if (element.type === "arrow") {
                        return element.points!.every(([x, y]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
                    }
                    return element.x < x2 && element.x + element.w > x1 && element.y < y2 && element.y + element.h > y1;
                }).map(element => element.id);
                setSelection(selected => event.shiftKey ? [...new Set([...selected, ...inside])] : inside);
                break;
            }
            case "pan":
                break;
        }
    };

    const removeSelected = () => {
        const selected = new Set(selectionRef.current);
        if (selected.size === 0) return;
        commit(elementsRef.current
            .filter(element => !selected.has(element.id))
            .map(element => {
                if (element.type !== "arrow") return element;
                // La freccia resta dov'era, senza più l'aggancio alla forma cancellata.
                const [a, b] = arrowEnds(element, elementsRef.current);
                const freeFrom = element.from && selected.has(element.from);
                const freeTo = element.to && selected.has(element.to);
                if (!freeFrom && !freeTo) return element;
                return {
                    ...element,
                    points: [a, b] as [number, number][],
                    from: freeFrom ? null : element.from,
                    to: freeTo ? null : element.to,
                };
            }));
        setSelection([]);
    };

    const duplicate = (items: NoteElement[]): NoteElement[] => {
        const map = new Map(items.map(element => [element.id, crypto.randomUUID()]));
        const copies = items.map(element => ({
            ...element,
            id: map.get(element.id)!,
            x: element.x + 24,
            y: element.y + 24,
            from: element.from ? map.get(element.from) ?? null : element.from,
            to: element.to ? map.get(element.to) ?? null : element.to,
            points: element.type === "arrow"
                ? element.points!.map(([x, y]) => [x + 24, y + 24] as [number, number])
                : element.points,
        }));
        commit([...elementsRef.current, ...copies]);
        setSelection(copies.map(element => element.id));
        return copies;
    };

    const onCopy = (event: ReactClipboardEvent<HTMLDivElement>, cut: boolean) => {
        const items = elementsRef.current.filter(element => selectionRef.current.includes(element.id));
        if (editing || items.length === 0) return;
        event.preventDefault();
        event.clipboardData.setData(CLIPBOARD_TYPE, node.id);
        clipboard.current = items;
        if (cut) removeSelected();
    };

    const onPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
        if (!editing && clipboard.current.length > 0 && event.clipboardData.types.includes(CLIPBOARD_TYPE)) {
            event.preventDefault();
            // Le copie diventano il nuovo modello: incollando ancora si va a scalare, non una sopra l'altra.
            clipboard.current = duplicate(clipboard.current);
            return;
        }
        const files = [...event.clipboardData.files];
        if (files.length > 0) void addImages(files);
    };

    const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        if (!ready.current || target.matches("input, textarea")) return;
        if (editing) {
            if (event.key === "Escape") {
                event.stopPropagation();
                target.blur();
            }
            return;
        }
        const command = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();
        if (command && key === "z") {
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
        } else if (command && key === "y") {
            event.preventDefault();
            redo();
        } else if (command && key === "a") {
            event.preventDefault();
            setSelection(elementsRef.current.map(element => element.id));
        } else if (command && key === "d") {
            event.preventDefault();
            duplicate(elementsRef.current.filter(element => selection.includes(element.id)));
        } else if (key === "delete" || key === "backspace") {
            event.preventDefault();
            removeSelected();
        } else if (key === "escape" && (selection.length > 0 || tool !== "select")) {
            event.stopPropagation();
            setSelection([]);
            setTool("select");
        } else if (key === " ") {
            event.preventDefault();
            setSpaceHeld(true);
        } else if (key === "enter" && selection.length === 1) {
            const element = elementsRef.current.find(item => item.id === selection[0]);
            if (element && hasLabel(element)) {
                event.preventDefault();
                startEditing(element.id);
            }
        } else if (!command) {
            const match = TOOLS.find(item => item.key.toLowerCase() === key);
            if (match) setTool(match.tool);
        }
    };

    const applyStyle = (change: Partial<NoteElement>) => {
        setStyle(current => ({
            stroke: change.stroke ?? current.stroke,
            fill: change.fill ?? current.fill,
            strokeWidth: change.strokeWidth ?? current.strokeWidth,
        }));
        if (selection.length === 0) return;
        commit(elementsRef.current.map(element => {
            if (!selection.includes(element.id)) return element;
            if (change.fill && (element.type === "arrow" || element.type === "pen" || element.type === "image")) return element;
            return {...element, ...change};
        }));
    };

    const reorder = (toFront: boolean) => {
        const selected = elementsRef.current.filter(element => selection.includes(element.id));
        const others = elementsRef.current.filter(element => !selection.includes(element.id));
        commit(toFront ? [...others, ...selected] : [...selected, ...others]);
    };

    const fitView = () => {
        const list = elementsRef.current;
        if (list.length === 0) {
            setViewport({x: 80, y: 60, z: 1});
            return;
        }
        const rect = root.current!.getBoundingClientRect();
        const bounds = list.map(element => {
            if (element.type === "arrow") {
                const [a, b] = arrowEnds(element, list);
                return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
            }
            return [element.x, element.y, element.x + element.w, element.y + element.h];
        });
        const x1 = Math.min(...bounds.map(item => item[0]));
        const y1 = Math.min(...bounds.map(item => item[1]));
        const x2 = Math.max(...bounds.map(item => item[2]));
        const y2 = Math.max(...bounds.map(item => item[3]));
        const z = Math.min(Math.max(Math.min((rect.width - 160) / Math.max(x2 - x1, 1), (rect.height - 180) / Math.max(y2 - y1, 1)), MIN_ZOOM), 1.4);
        setViewport({x: (rect.width - (x2 - x1) * z) / 2 - x1 * z, y: (rect.height - (y2 - y1) * z) / 2 - y1 * z, z});
    };

    const selectedElement = selection.length === 1 ? elements.find(element => element.id === selection[0]) : undefined;
    const showHandles = selectedElement && !editing && !drag.current;
    const panning = tool === "hand" || spaceHeld;
    const gridSize = 26 * viewport.z;

    return (
        <div
            ref={root}
            className={`note note--${panning ? "pan" : tool}`}
            tabIndex={0}
            aria-label="Tela della nota"
            style={{backgroundSize: `${gridSize}px ${gridSize}px`, backgroundPosition: `${viewport.x}px ${viewport.y}px`}}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            onKeyUp={event => {
                if (event.key === " ") setSpaceHeld(false);
            }}
            onBlur={() => setSpaceHeld(false)}
            onDoubleClick={event => {
                // Il puntatore è catturato dalla tela: il bersaglio vero va cercato sotto il cursore.
                const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
                if (!ready.current || !target || tool !== "select" || target.closest(".note-toolbar, .note-props, .note-zoom, [contenteditable='true']")) return;
                const hit = target.closest<HTMLElement>("[data-el]")?.dataset.el;
                const element = elementsRef.current.find(item => item.id === hit);
                if (element) {
                    if (hasLabel(element)) startEditing(element.id);
                    return;
                }
                const [wx, wy] = toWorld(event.clientX, event.clientY);
                addText(wx, wy - 14);
            }}
            onDragOver={event => {
                event.preventDefault();
                event.stopPropagation();
            }}
            onDrop={event => {
                event.preventDefault();
                event.stopPropagation();
                void addImages([...event.dataTransfer.files], toWorld(event.clientX, event.clientY));
            }}
            onCopy={event => onCopy(event, false)}
            onCut={event => onCopy(event, true)}
            onPaste={onPaste}
        >
            <div className="note-world" style={{transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.z})`}}>
                {elements.map(element => {
                    if (element.type === "arrow") {
                        return (
                            <div key={element.id} data-el={element.id} className="note-el note-el--line">
                                <ArrowShape element={element} elements={elements}/>
                            </div>
                        );
                    }
                    if (element.type === "pen") {
                        return (
                            <div key={element.id} data-el={element.id} className="note-el note-el--line" style={{left: element.x, top: element.y, width: element.w, height: element.h}}>
                                <svg className="note-el__svg" width={element.w} height={element.h} viewBox={`0 0 ${element.baseW} ${element.baseH}`} preserveAspectRatio="none">
                                    <path className="note-el__hit" d={smoothPath(element.points!)} vectorEffect="non-scaling-stroke"/>
                                    <path d={smoothPath(element.points!)} fill="none" stroke={element.stroke} strokeWidth={element.strokeWidth} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
                                </svg>
                            </div>
                        );
                    }
                    if (element.type === "image") {
                        return (
                            <div key={element.id} data-el={element.id} className="note-el note-el--image" style={{left: element.x, top: element.y, width: element.w, height: element.h}}>
                                <img src={fileUrl(element.fileId!)} alt="" draggable={false}/>
                            </div>
                        );
                    }
                    const isText = element.type === "text";
                    return (
                        <div
                            key={element.id}
                            data-el={element.id}
                            className={`note-el note-el--${isText ? "text" : "shape"}`}
                            style={{left: element.x, top: element.y, width: element.w, height: isText ? undefined : element.h, color: element.stroke}}
                        >
                            {!isText && <BoxShape element={element}/>}
                            <div className={isText ? "note-el__body" : "note-el__label"}>
                                <RichText
                                    html={element.html ?? ""}
                                    editing={editing === element.id}
                                    placeholder={isText ? "Scrivi, oppure / per i comandi" : ""}
                                    onDone={(html, height) => finishEditing(element.id, html, height)}
                                    onResize={height => resizeText(element.id, height)}
                                />
                            </div>
                        </div>
                    );
                })}

                {elements.filter(element => selection.includes(element.id) && element.type !== "arrow" && editing !== element.id).map(element => (
                    <div
                        key={element.id}
                        className="note-outline"
                        style={{left: element.x - 4 / viewport.z, top: element.y - 4 / viewport.z, width: element.w + 8 / viewport.z, height: element.h + 8 / viewport.z, borderWidth: 1.5 / viewport.z}}
                    />
                ))}

                {showHandles && selectedElement.type !== "arrow" && ["nw", "ne", "sw", "se"].map(corner => {
                    const size = 11 / viewport.z;
                    const pad = 4 / viewport.z;
                    return (
                        <div
                            key={corner}
                            data-handle={corner}
                            data-id={selectedElement.id}
                            className={`note-handle note-handle--${corner}`}
                            style={{
                                left: (corner.includes("w") ? selectedElement.x - pad : selectedElement.x + selectedElement.w + pad) - size / 2,
                                top: (corner.includes("n") ? selectedElement.y - pad : selectedElement.y + selectedElement.h + pad) - size / 2,
                                width: size,
                                height: size,
                                borderWidth: 1.5 / viewport.z,
                            }}
                        />
                    );
                })}

                {showHandles && selectedElement.type === "arrow" && arrowEnds(selectedElement, elements).map((point, i) => {
                    const size = 12 / viewport.z;
                    return (
                        <div
                            key={i}
                            data-handle={i === 0 ? "a" : "b"}
                            data-id={selectedElement.id}
                            className="note-handle note-handle--point"
                            style={{left: point[0] - size / 2, top: point[1] - size / 2, width: size, height: size, borderWidth: 1.5 / viewport.z}}
                        />
                    );
                })}

                {marquee && <div className="note-marquee" style={{left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, borderWidth: 1 / viewport.z}}/>}
            </div>

            {load === "ready" && elements.length === 0 && !editing && (
                <p className="note-empty">Doppio clic per scrivere. Poi forme, frecce e immagini dalla barra in alto.</p>
            )}
            {load === "failed" && (
                <div className="note-empty note-empty--error" role="alert">
                    <p>Non riesco ad aprire questa nota. Il contenuto salvato non è stato toccato.</p>
                    <button className="gel-button gel-button--primary" onClick={() => setAttempt(count => count + 1)}>Riprova</button>
                </div>
            )}

            <div className="note-toolbar" role="toolbar" aria-label="Strumenti">
                {TOOLS.map(item => (
                    <button
                        key={item.tool}
                        aria-pressed={tool === item.tool}
                        aria-label={item.label}
                        title={`${item.label} (${item.key})`}
                        onClick={() => setTool(item.tool)}
                    >
                        <svg viewBox="0 0 20 20" aria-hidden="true">{item.icon}</svg>
                    </button>
                ))}
                <span/>
                <button aria-label="Aggiungi immagine" title="Aggiungi immagine (oppure incollala o trascinala)" onClick={() => imageInput.current?.click()}>
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                        <rect x="2.5" y="4" width="15" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7"/>
                        <circle cx="7" cy="8.5" r="1.5" fill="currentColor"/>
                        <path d="M3 14.5l4.5-3.5 3 2.5 3-2.5 3.5 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
                    </svg>
                </button>
                <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={event => {
                    void addImages([...(event.target.files ?? [])]);
                    event.target.value = "";
                }}/>
            </div>

            {(selection.length > 0 || tool !== "select") && !editing && (
                <div className="note-props" role="toolbar" aria-label="Aspetto">
                    <div className="note-props__row" aria-label="Colore">
                        {STROKES.map(color => (
                            <button
                                key={color}
                                className="note-swatch"
                                style={{background: color}}
                                aria-label={`Colore ${color}`}
                                aria-pressed={(selectedElement?.stroke ?? style.stroke) === color}
                                onClick={() => applyStyle({stroke: color})}
                            />
                        ))}
                    </div>
                    <div className="note-props__row" aria-label="Riempimento">
                        {FILLS.map(color => (
                            <button
                                key={color}
                                className={`note-swatch${color === "transparent" ? " note-swatch--none" : ""}`}
                                style={{background: color === "transparent" ? undefined : color}}
                                aria-label={color === "transparent" ? "Nessun riempimento" : `Riempimento ${color}`}
                                aria-pressed={(selectedElement?.fill ?? style.fill) === color}
                                onClick={() => applyStyle({fill: color})}
                            />
                        ))}
                    </div>
                    <div className="note-props__row">
                        {[1.5, 2.5, 4].map(width => (
                            <button
                                key={width}
                                className="note-width"
                                aria-label={`Spessore ${width}`}
                                aria-pressed={(selectedElement?.strokeWidth ?? style.strokeWidth) === width}
                                onClick={() => applyStyle({strokeWidth: width})}
                            >
                                <i style={{height: width}}/>
                            </button>
                        ))}
                    </div>
                    {selection.length > 0 && (
                        <div className="note-props__row note-props__row--actions">
                            <button onClick={() => reorder(true)}>Davanti</button>
                            <button onClick={() => reorder(false)}>Dietro</button>
                            <button onClick={removeSelected}>Elimina</button>
                        </div>
                    )}
                </div>
            )}

            <div className="note-zoom" role="group" aria-label="Zoom">
                <span className="note-save" role="status">
                    {load === "loading" ? "Apertura…" : load === "failed" ? "Non aperta" : saveState === "saved" ? "Salvato" : saveState === "saving" ? "Salvataggio…" : "Non salvato"}
                </span>
                {saveState === "error" && load === "ready" && <button onClick={() => flush()}>Riprova</button>}
                <button aria-label="Annulla" title="Annulla (Ctrl+Z)" onClick={undo}>↶</button>
                <button aria-label="Ripeti" title="Ripeti (Ctrl+Y)" onClick={redo}>↷</button>
                <i/>
                <button aria-label="Riduci zoom" onClick={() => {
                    const rect = root.current!.getBoundingClientRect();
                    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / 1.25);
                }}>−</button>
                <button className="note-zoom__value" title="Adatta alla finestra" onClick={fitView}>{Math.round(viewport.z * 100)}%</button>
                <button aria-label="Aumenta zoom" onClick={() => {
                    const rect = root.current!.getBoundingClientRect();
                    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.25);
                }}>+</button>
            </div>
        </div>
    );
}

export default NoteEditor;
