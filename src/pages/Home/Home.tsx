import {useEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from "react";
import {playSound} from "../../audio.ts";
import BubbleEditor from "../../components/OS/BubbleEditor.tsx";
import {useDeleteBubble} from "../../components/OS/DeleteBubble.tsx";
import {swapSections} from "../../data/sectionEdits.ts";
import {MAX_BUBBLES} from "../../data/sections.ts";
import {useHub} from "../../HubContext.ts";
import type {Page, Section} from "../../model/model.ts";
import RecentActivity from "./RecentActivity.tsx";
import "./Home.css";

interface HomeProps {
    setPage: (page: Page) => void;
}

const LONG_PRESS_MS = 550;
const DRAG_THRESHOLD = 6;

interface Gesture {
    startX: number;
    startY: number;
    bubble: string | null;
    active: boolean;
    timer: number;
}

function Home({setPage}: HomeProps) {

    const {world, settings, updateSettings} = useHub();
    const [editing, setEditing] = useState(false);
    /** La bolla in modifica; null è una bolla nuova, undefined nessuna. */
    const [editor, setEditor] = useState<Section | null | undefined>(undefined);
    const deleter = useDeleteBubble();
    const gesture = useRef<Gesture | null>(null);
    const main = useRef<HTMLElement>(null);
    // Un clic dopo un trascinamento o una pressione lunga non deve aprire niente.
    const ignoreClick = useRef(false);
    const full = settings.sections.length >= MAX_BUBBLES;

    useEffect(() => {
        world?.setEditing(editing);
    }, [world, editing]);

    useEffect(() => () => {
        world?.setHover(null);
        world?.setEditing(false);
    }, [world]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setEditing(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
        const target = event.target as HTMLElement;
        if (event.button !== 0 || target.closest(".home__edit-bar, .bubble__remove, .activity")) return;
        ignoreClick.current = false;
        const bubble = target.closest<HTMLElement>("[data-bubble]")?.dataset.bubble ?? null;
        const timer = bubble && !editing
            ? window.setTimeout(() => {
                ignoreClick.current = true;
                playSound("click");
                setEditing(true);
            }, LONG_PRESS_MS)
            : 0;
        gesture.current = {startX: event.clientX, startY: event.clientY, bubble, active: false, timer};
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
        const current = gesture.current;
        if (!current) return;
        if (!current.active) {
            if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD) return;
            window.clearTimeout(current.timer);
            current.active = true;
            ignoreClick.current = true;
            main.current?.setPointerCapture(event.pointerId);
            main.current?.classList.add("home--dragging");
            if (current.bubble) world?.grabBubble(current.bubble, event.clientX, event.clientY);
            else world?.startSpin(current.startX, current.startY);
        }
        if (current.bubble) world?.moveGrab(event.clientX, event.clientY);
        else world?.moveSpin(event.clientX, event.clientY);
    };

    const onPointerEnd = () => {
        const current = gesture.current;
        if (!current) return;
        window.clearTimeout(current.timer);
        gesture.current = null;
        if (!current.active) return;
        main.current?.classList.remove("home--dragging");
        if (!current.bubble) {
            world?.endSpin();
            return;
        }
        const under = world?.releaseGrab() ?? null;
        // In modifica, lasciare una bolla su un'altra le scambia di posto; altrimenti torna da sola al suo.
        if (editing && under) {
            playSound("confirm");
            updateSettings(state => swapSections(state, current.bubble!, under));
        }
    };

    return (
        <main
            ref={main}
            className={`home${editing ? " home--editing" : ""}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onClick={event => {
                if (ignoreClick.current || !editing) return;
                if (!(event.target as HTMLElement).closest(".bubble, .home__edit-bar, .activity")) setEditing(false);
            }}
        >
            <h1 className="home__title">Hub</h1>
            <nav aria-label="Sezioni">
                {settings.sections.map(section => (
                    <div
                        key={section.id}
                        ref={element => world?.setAnchor(section.id, element)}
                        className="bubble"
                        data-bubble={section.id}
                    >
                        <button
                            className="bubble__hit"
                            onClick={() => {
                                if (ignoreClick.current) return;
                                if (!editing) {
                                    setPage(section.id);
                                    return;
                                }
                                playSound("open");
                                setEditor(section);
                            }}
                            onContextMenu={event => {
                                event.preventDefault();
                                window.clearTimeout(gesture.current?.timer);
                                gesture.current = null;
                                setEditor(section);
                            }}
                            onPointerEnter={() => world?.setHover(section.id)}
                            onPointerLeave={() => world?.setHover(null)}
                            onFocus={() => world?.setHover(section.id)}
                            onBlur={() => world?.setHover(null)}
                        >
                            <span className="bubble__label">{section.label}</span>
                        </button>
                        {editing && (
                            <button
                                className="bubble__remove"
                                aria-label={`Elimina ${section.label}`}
                                title="Elimina la bolla"
                                onClick={() => deleter.request(section)}
                            >
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                    <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                                </svg>
                            </button>
                        )}
                    </div>
                ))}
            </nav>

            {!editing && <RecentActivity setPage={setPage}/>}

            {editing && (
                <div className="home__edit-bar">
                    <span>Clicca una bolla per cambiarle nome e icona, trascinala su un'altra per scambiarle.</span>
                    <button className="gel-button" disabled={full} title={full ? "Ci sono già troppe bolle: eliminane una" : undefined} onClick={() => setEditor(null)}>Nuova bolla</button>
                    <button className="gel-button gel-button--primary" onClick={() => setEditing(false)}>Fine</button>
                </div>
            )}

            {deleter.error && <p className="app-error" role="alert">{deleter.error}</p>}
            {deleter.dialog}
            {editor !== undefined && (
                <BubbleEditor
                    section={editor}
                    onClose={() => setEditor(undefined)}
                    onDelete={editor ? () => {
                        setEditor(undefined);
                        deleter.request(editor);
                    } : undefined}
                />
            )}
        </main>
    );
}

export default Home;
